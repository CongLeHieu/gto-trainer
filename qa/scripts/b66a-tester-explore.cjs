// QA B-66a tester exploration (not CI): lazy supabase-js chunk on a dummy-env build, every db-touching feature,
// session restore, auth callback URLs, chunk abort / slow chunk, sign-out race.
// Build: VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy npx vite build --outDir <dir>
// Serve: npx vite preview --port 4173 --outDir <dir>
// Usage: node qa/scripts/b66a-tester-explore.cjs [baseUrl] [only-scenario-prefix]
// All example.supabase.co requests are answered by page.route fakes. Works on origin/main builds too (no chunk there:
// chunk assertions are then reported as n/a).
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const ONLY = process.argv[3] || '';
const SB = 'https://example.supabase.co';
const KEY = 'sb-example-auth-token';
const USER = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'qa-b66a@example.com', user_metadata: {}, app_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
const isChunk = (u) => /\/assets\/supabaseClient-[^/]+\.js$/.test(u);
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const info = (name, detail) => console.log(`INFO  ${name}  -- ${detail}`);
const session = () => {
  const now = Math.floor(Date.now() / 1000);
  return JSON.stringify({ access_token: 'fake.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: USER });
};
const RANGE = Array.from({ length: 169 }, (_, i) => (i < 20 ? 1 : 0));

async function open(browser, o = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const s = { chunk: [], errors: [], api: [], page, ctx, ranges: [{ id: 'r1', name: 'QA saved range', data: RANGE, created_at: '2026-12-20T00:00:00Z' }] };
  page.on('request', (r) => { if (isChunk(r.url())) s.chunk.push(Date.now()); });
  page.on('pageerror', (e) => s.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') s.errors.push('console: ' + m.text()); });
  await ctx.route(`${SB}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const id = `${req.method()} ${u.pathname}`;
    if (req.method() !== 'OPTIONS') s.api.push(id);
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const d = (o.delays || {})[id];
    if (d) await new Promise((r) => setTimeout(r, d));
    if (id === 'GET /auth/v1/user') return json(200, USER);
    if (id === 'PUT /auth/v1/user') return json(200, { ...USER, user_metadata: JSON.parse(req.postData() || '{}').data || {} });
    if (id === 'POST /auth/v1/otp') return json(200, {});
    if (id === 'POST /auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
    if (u.pathname === '/rest/v1/ranges') {
      if (req.method() === 'GET') return json(200, s.ranges);
      if (req.method() === 'POST') { const b = JSON.parse(req.postData()); s.ranges.unshift({ id: 'r' + (s.ranges.length + 9), created_at: new Date().toISOString(), ...b }); return route.fulfill({ status: 201, headers: cors }); }
      if (req.method() === 'DELETE') { const m = /eq\.(.+)$/.exec(u.searchParams.get('id') || ''); s.ranges = s.ranges.filter((r) => r.id !== (m && m[1])); return route.fulfill({ status: 204, headers: cors }); }
    }
    if (u.pathname === '/rest/v1/tournament_settings') return req.method() === 'GET' ? json(200, []) : route.fulfill({ status: 201, headers: cors });
    if (u.pathname === '/rest/v1/drill_decisions') {
      if (req.method() === 'GET') return json(200, []);
      return json(201, { id: 1, created_at: new Date().toISOString() });
    }
    return json(404, { message: 'not faked: ' + id });
  });
  if (o.abortChunk) await ctx.route((u) => isChunk(u.href), (r) => r.abort());
  if (o.slowChunk) await ctx.route((u) => isChunk(u.href), async (r) => { await new Promise((x) => setTimeout(x, o.slowChunk)); await r.continue(); });
  await ctx.addInitScript((st) => {
    // seed once per tab (a reload must not re-seed a session that was signed out)
    if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); }
    window.__rej = [];
    addEventListener('unhandledrejection', (e) => window.__rej.push(String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));
  }, o.storage || {});
  s.t0 = Date.now();
  await page.goto(BASE + (o.suffix || ''));
  await page.waitForSelector('nav button');
  return s;
}
const wait = (page, ms) => page.waitForTimeout(ms);
const header = (page) => page.textContent('header');
const tab = (page, t) => page.locator('nav button', { hasText: t }).first().click();
const rej = (page) => page.evaluate(() => window.__rej);
const signedIn = async (page, ms = 8000) => page.waitForSelector('.hdr-user', { timeout: ms }).then(() => true, () => false);
const hasChunkBuild = async (page) => page.evaluate(async () => {
  const src = document.querySelector('script[type="module"][src]').src;
  return !(await (await fetch(src)).text()).includes('supabase-js');
});

/** Starts a drill and answers one spot (Fold). Returns false when no spot appears. */
async function answerOne(page) {
  await tab(page, 'Trainer');
  const start = page.getByRole('button', { name: /Bắt đầu drill|Chia lại/ }).first();
  if (await start.count()) await start.click();
  const ok = await page.waitForSelector('.dr-spot button:not([disabled])', { timeout: 60000 }).then(() => true, () => false);
  if (!ok) return false;
  await page.locator('.dr-spot button', { hasText: 'Fold (F)' }).click();
  await wait(page, 300);
  return true;
}

async function settingsSave(page) {
  await page.locator('header .settings-btn').click();
  const dlg = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await dlg.waitFor();
  // change something so the save writes: toggle the first checkbox if any, else just save
  const save = dlg.getByRole('button', { name: 'Lưu' });
  const cb = dlg.locator('input[type=checkbox]').first();
  if (await cb.count()) await cb.click();
  if (await save.isDisabled()) await cb.click();
  await save.click();
  await wait(page, 300);
}

async function beginnerToggle(page) {
  const dlg = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Thuật ngữ và chế độ người mới' }).click();
  await dlg.first().waitFor();
  const box = dlg.first().getByRole('checkbox').first();
  await box.click();
  await wait(page, 200);
  await box.click();
  await page.keyboard.press('Escape');
  await wait(page, 200);
}

const scenarios = {
  // 1. Anonymous: every tab and every db-adjacent feature; the chunk and the API are never touched.
  async anon(browser) {
    const s = await open(browser);
    const lazy = await hasChunkBuild(s.page);
    info('build', lazy ? 'entry chunk without supabase-js (lazy build)' : 'supabase-js inside the entry chunk (eager build)');
    for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM']) { await tab(s.page, t); await wait(s.page, 300); }
    await tab(s.page, 'Ranges');
    const rangesText = await s.page.textContent('main');
    rec('anon Ranges: "Đăng nhập để lưu range" shown, no save form', /Đăng nhập để lưu range/.test(rangesText) && (await s.page.locator('input[placeholder="Tên range"]').count()) === 0);
    await s.page.locator('.grid button, .grid td, [role=gridcell]').first().click().catch(() => {});
    await settingsSave(s.page);
    await beginnerToggle(s.page);
    const answered = await answerOne(s.page);
    if (answered) {
      await s.page.getByRole('button', { name: 'Báo cáo phiên' }).click();
      await wait(s.page, 800);
      await s.page.getByRole('button', { name: 'Phiên mới' }).click().catch(() => {});
      await wait(s.page, 300);
      const rep = s.page.locator('.dr-history button', { hasText: 'Báo cáo' }).first();
      if (await rep.count()) { await rep.click(); await wait(s.page, 800); }
    }
    rec('anon: drill answered + session report + history report opened', answered);
    await s.page.reload(); await s.page.waitForSelector('nav button'); await wait(s.page, 1000);
    rec('anon (all tabs, Ranges, settings save, beginner toggle, drill/report, reload): chunk never requested', !lazy || s.chunk.length === 0, `${s.chunk.length}`);
    rec('anon: no Supabase API request', s.api.length === 0, s.api.join(', '));
    rec('anon: no console/page errors, no unhandled rejection', s.errors.length === 0 && (await rej(s.page)).length === 0, s.errors.concat(await rej(s.page)).join(' | '));
    // Focus by keyboard reaches "Đăng nhập" -> prefetch.
    for (let i = 0; i < 40 && !(await s.page.evaluate(() => document.activeElement?.getAttribute('aria-controls') === 'auth-popover')); i++) await s.page.keyboard.press('Tab');
    await wait(s.page, 800);
    rec('keyboard focus on "Đăng nhập" prefetches the chunk', !lazy || s.chunk.length === 1, `${s.chunk.length}`);
    await s.ctx.close();
  },

  // 2. Signed-in session restore: data paths through the lazy client.
  async restore(browser) {
    const s = await open(browser, { storage: { [KEY]: session() } });
    const ok = await signedIn(s.page);
    info('restore: time to signed-in header', `${Date.now() - s.t0} ms`);
    rec('restore: header shows the account', ok && (await header(s.page)).includes(USER.email), (await header(s.page)).slice(0, 100));
    await tab(s.page, 'Ranges');
    await s.page.waitForSelector('text=QA saved range', { timeout: 5000 }).catch(() => {});
    rec('restore: Ranges lists the account ranges', (await s.page.locator('text=QA saved range').count()) === 1, s.api.join(', '));
    await s.page.fill('input[placeholder="Tên range"]', 'QA new');
    await s.page.locator('main button', { hasText: /^Lưu$/ }).click();
    await s.page.waitForSelector('text=QA new', { timeout: 5000 }).catch(() => {});
    rec('restore: Ranges save -> POST and list refresh', s.api.includes('POST /rest/v1/ranges') && (await s.page.locator('text=QA new').count()) === 1);
    await s.page.locator('li', { hasText: 'QA saved range' }).locator('button', { hasText: 'xoá' }).click();
    await wait(s.page, 800);
    rec('restore: Ranges delete -> DELETE and gone from list', s.api.includes('DELETE /rest/v1/ranges') && (await s.page.locator('text=QA saved range').count()) === 0);
    rec('restore: tournament settings loaded from the account', s.api.includes('GET /rest/v1/tournament_settings'));
    await settingsSave(s.page);
    await wait(s.page, 500);
    rec('restore: tournament settings save -> upsert', s.api.filter((x) => x === 'POST /rest/v1/tournament_settings').length >= 1, s.api.join(', '));
    const nPut = s.api.filter((x) => x === 'PUT /auth/v1/user').length;
    await beginnerToggle(s.page);
    await wait(s.page, 1800);
    rec('restore: beginner toggle -> account write (PUT /auth/v1/user)', s.api.filter((x) => x === 'PUT /auth/v1/user').length > nPut, s.api.join(', '));
    const answered = await answerOne(s.page);
    await wait(s.page, 800);
    rec('restore: drill decision saved to account (POST drill_decisions)', answered && s.api.includes('POST /rest/v1/drill_decisions'));
    rec('restore: drill history loaded from account (GET drill_decisions)', s.api.includes('GET /rest/v1/drill_decisions'));
    rec('restore: chunk requested exactly once', s.chunk.length <= 1, `${s.chunk.length}`);
    const e = s.errors.concat(await rej(s.page));
    rec('restore: no console errors / unhandled rejections', e.length === 0, e.join(' | '));
    await s.ctx.close();
  },

  // 3. Auth callback URLs.
  async callback(browser) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    for (const [name, suffix] of [
      ['magic-link hash', `#access_token=fake.jwt.token&expires_at=${exp}&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink`],
      ['expired-link error hash', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'],
      ['PKCE ?code= without verifier', '?code=abc123'],
      ['magic-link hash on #ranges-like path', `ranges#access_token=fake.jwt.token&expires_at=${exp}&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink`],
    ]) {
      const s = await open(browser, { suffix });
      const ok = name.startsWith('magic') ? await signedIn(s.page) : (await wait(s.page, 2000), false);
      const h = (await header(s.page)).replace(/\s+/g, ' ').slice(0, 90);
      const href = await s.page.evaluate(() => location.href);
      const e = s.errors.concat(await rej(s.page));
      info(`callback ${name}`, `signedIn=${ok} chunk=${s.chunk.length} url=${href} header="${h}" errors=${e.join(' | ') || 'none'}`);
      if (name.startsWith('magic')) rec(`callback ${name}: signed in`, ok);
      rec(`callback ${name}: no unhandled rejection / pageerror`, !e.some((x) => /pageerror|Uncaught/.test(x)) && (await rej(s.page)).length === 0, e.join(' | '));
      await s.ctx.close();
    }
  },

  // 4. Chunk aborted (offline).
  async abort(browser) {
    // 4a. anonymous: submit the sign-in form while the chunk cannot load.
    {
      const s = await open(browser, { abortChunk: true });
      await s.page.locator('.hdr-auth > button').click();
      await s.page.fill('#auth-email', 'x@example.com');
      await s.page.locator('#auth-popover button', { hasText: 'Đăng nhập' }).click();
      await wait(s.page, 1500);
      const pop = (await s.page.textContent('#auth-popover')).replace(/\s+/g, ' ');
      rec('abort/anon submit: popover shows the load error + Thử lại (no hang, no "Lỗi đăng nhập")', /Không tải được module tài khoản/.test(pop) && /Thử lại/.test(pop) && !/Lỗi đăng nhập/.test(pop), pop);
      rec('abort/anon: single error alert (not duplicated)', (await s.page.locator('#auth-popover [role=alert]').count()) === 1);
      // Thử lại while still offline: error stays, a new request is made.
      const n = s.chunk.length;
      await s.page.locator('#auth-popover [role=alert] button', { hasText: 'Thử lại' }).click();
      await wait(s.page, 800);
      rec('abort/anon: Thử lại while offline retries the chunk and keeps the error', s.chunk.length > n && (await s.page.locator('#auth-popover [role=alert]').count()) === 1, `${n} -> ${s.chunk.length}`);
      rec('abort/anon: after repeated failures "Tải lại trang" is offered (fixer R-4)', (await s.page.locator('#auth-popover [role=alert] button', { hasText: 'Tải lại trang' }).count()) === 1);
      // Back online: submit the form directly (no Thử lại): it should send the OTP and clear the error.
      await s.ctx.unroute((u) => isChunk(u.href)).catch(() => {});
      await s.ctx.unrouteAll({ behavior: 'ignoreErrors' });
      await s.ctx.route(`${SB}/**`, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{}' }));
      await s.page.locator('#auth-popover button', { hasText: 'Đăng nhập' }).click();
      await wait(s.page, 1500);
      const pop2 = (await s.page.textContent('#auth-popover')).replace(/\s+/g, ' ');
      rec('abort/anon: back online, submit sends the link and clears the error', /Đã gửi link/.test(pop2) && !/Không tải được/.test(pop2), pop2);
      const e = s.errors.filter((x) => !/Failed to load resource|Failed to fetch dynamically imported module|supabaseClient/.test(x)).concat(await rej(s.page));
      rec('abort/anon: no other errors / unhandled rejections', e.length === 0, e.join(' | '));
      await s.ctx.close();
    }
    // 4b. stored session but the chunk fails at startup.
    {
      const s = await open(browser, { abortChunk: true, storage: { [KEY]: session() } });
      await wait(s.page, 1500);
      const h = (await header(s.page)).replace(/\s+/g, ' ');
      // fixer R-3 / T-4: the failed restore is shown in the header (error chip + Thử lại), not a plain "Đăng nhập"
      rec('abort/stored session: header shows the failed restore with "Thử lại" (no crash)', /Lỗi tải phiên/.test(h) && /Thử lại/.test(h) && (await s.page.locator('header [role=alert]').count()) === 1, h.slice(0, 120));
      await tab(s.page, 'Ranges');
      rec('abort/stored: Ranges shows the signed-out hint (no save form that could hang)', /Đăng nhập để lưu range/.test(await s.page.textContent('main')));
      const answered = await answerOne(s.page);
      const local = await s.page.evaluate(() => Object.keys(localStorage).filter((k) => /drill/i.test(k)).map((k) => k + ':' + (localStorage.getItem(k) || '').length));
      info('abort/stored: drill decision stored locally', `${answered} ${local.join(', ')}`);
      await settingsSave(s.page);
      await beginnerToggle(s.page);
      let e = s.errors.filter((x) => !/Failed to load resource|Failed to fetch dynamically imported module|supabaseClient/.test(x)).concat(await rej(s.page));
      rec('abort/stored: tabs + drill + settings + beginner: no errors / unhandled rejections', e.length === 0, e.join(' | '));
      const chip = s.page.locator('header .hdr-load-error');
      await chip.locator('button', { hasText: 'Thử lại' }).click(); // still offline
      await wait(s.page, 800);
      rec('abort/stored: header Thử lại while offline keeps the error and then offers "Tải lại trang" (fixer R-4)', (await chip.count()) === 1 && (await chip.locator('button', { hasText: 'Tải lại trang' }).count()) === 1, (await header(s.page)).replace(/\s+/g, ' ').slice(0, 120));
      await s.ctx.unrouteAll({ behavior: 'ignoreErrors' });
      // re-install the API fakes (session restore needs nothing but storage; data calls need fakes)
      await s.ctx.route(`${SB}/**`, (r) => {
        const req = r.request();
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
        if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        s.api.push(`${req.method()} ${new URL(req.url()).pathname}`);
        return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: req.method() === 'GET' ? '[]' : '{}' });
      });
      await chip.locator('button', { hasText: 'Thử lại' }).click();
      const ok = await signedIn(s.page, 5000);
      rec('abort/stored: Thử lại loads the chunk and restores the stored session (header shows account)', ok, (await header(s.page)).replace(/\s+/g, ' ').slice(0, 90));
      await wait(s.page, 1000);
      e = s.errors.filter((x) => !/Failed to load resource|Failed to fetch dynamically imported module|supabaseClient/.test(x)).concat(await rej(s.page));
      rec('abort/stored after recovery: no errors', e.length === 0, e.join(' | '));
      await s.ctx.close();
    }
  },

  // 5. Slow chunk (3 s).
  async slow(browser) {
    // 5a. anonymous: open, type and submit during the wait; reopen; double submit.
    {
      const s = await open(browser, { slowChunk: 3000 });
      const btn = s.page.locator('.hdr-auth > button');
      await btn.click();
      const t = Date.now();
      await s.page.fill('#auth-email', 'x@example.com');
      const submit = s.page.locator('#auth-popover form button');
      await submit.click();
      await submit.click({ timeout: 500 }).catch(() => {}); // disabled while sending (fixer T-3)
      await s.page.focus('#auth-email'); await s.page.keyboard.press('Enter'); // Enter in the email field: no second request either
      const pending = (await s.page.textContent('#auth-popover')).replace(/\s+/g, ' ');
      rec('slow/anon: busy while the chunk loads (status "Đang gửi link…", submit disabled + aria-busy)', /Đang gửi link/.test(pending) && (await submit.isDisabled()) && (await submit.getAttribute('aria-busy')) === 'true', pending);
      await s.page.waitForSelector('#auth-popover [role=status]:has-text("Đã gửi link")', { timeout: 8000 }).catch(() => {});
      const otp = s.api.filter((x) => x === 'POST /auth/v1/otp').length;
      info('slow/anon: submit -> status shown after', `${Date.now() - t} ms; OTP requests=${otp}; chunk requests=${s.chunk.length}`);
      rec('slow/anon: one link request for the double submit (fixer T-3)', otp === 1, `${otp}`);
      rec('slow/anon: submit enabled again after the answer', !(await submit.isDisabled()));
      rec('slow/anon: submit during the load completes ("Đã gửi link")', /Đã gửi link/.test(await s.page.textContent('#auth-popover')));
      rec('slow/anon: chunk requested once despite click + repeated submits', s.chunk.length === 1, `${s.chunk.length}`);
      const e = s.errors.concat(await rej(s.page));
      rec('slow/anon: no errors', e.length === 0, e.join(' | '));
      await s.ctx.close();
    }
    // 5b. stored session, slow chunk: the user acts during the 3 s window.
    {
      const s = await open(browser, { slowChunk: 3000, storage: { [KEY]: session() } });
      const h0 = (await header(s.page)).replace(/\s+/g, ' ');
      rec('slow/stored: header during the wait says "Đang khôi phục phiên…" (fixer T-2), no sign-in button', /Đang khôi phục phiên/.test(h0) && (await s.page.locator('.hdr-auth > button').count()) === 0, h0.slice(0, 100));
      await tab(s.page, 'Ranges');
      const r0 = /Đăng nhập để lưu range/.test(await s.page.textContent('main'));
      const ok = await signedIn(s.page, 10000);
      info('slow/stored: time to signed-in header', `${Date.now() - s.t0} ms (Ranges showed signed-out hint meanwhile: ${r0})`);
      await s.page.waitForSelector('text=QA saved range', { timeout: 5000 }).catch(() => {});
      rec('slow/stored: after the wait, signed in and Ranges list appears without a reload', ok && (await s.page.locator('text=QA saved range').count()) === 1);
      rec('slow/stored: no popover after sign-in', (await s.page.locator('#auth-popover:not([hidden])').count()) === 0);
      const e = s.errors.concat(await rej(s.page));
      rec('slow/stored: no errors', e.length === 0, e.join(' | '));
      await s.ctx.close();
    }
    // 5c. stored session, slow chunk: a drill decision made during the wait — account or local?
    {
      const s = await open(browser, { slowChunk: 4000, storage: { [KEY]: session() } });
      const answered = await answerOne(s.page);
      const before = Date.now() - s.t0;
      await signedIn(s.page, 10000);
      await wait(s.page, 1500);
      const localHist = await s.page.evaluate(() => Object.entries(localStorage).filter(([k]) => /drill/i.test(k)).map(([k, v]) => `${k}=${v.length}B`));
      info('slow/stored: decision answered before the session restored?', `answered=${answered} at ${before} ms; POST drill_decisions=${s.api.includes('POST /rest/v1/drill_decisions')}; local keys: ${localHist.join(', ')}`);
      await s.ctx.close();
    }
  },

  // 6b. Repeated sign-out timing sweep: how often does the user stay signed in?
  async signoutsweep(browser) {
    for (const gap of [0, 100, 300, 600, 900, 1200]) {
      let stuck = 0;
      for (let i = 0; i < 4; i++) {
        const s = await open(browser, { storage: { [KEY]: session() } });
        await signedIn(s.page);
        await wait(s.page, gap);
        await s.page.locator('.hdr-user button', { hasText: 'Đăng xuất' }).click();
        await wait(s.page, 2000);
        if (await s.page.evaluate((k) => localStorage.getItem(k), KEY)) stuck++;
        await s.ctx.close();
      }
      rec(`signout sweep gap=${gap} ms: still signed in ${stuck}/4 (fixer R-1: 0)`, stuck === 0);
    }
  },

  // 6. Sign-out soon after sign-in (developer's note).
  async signout(browser) {
    for (const [label, delays, gap] of [
      ['immediate (<100 ms after header)', {}, 50],
      ['~500 ms after header', {}, 500],
      ['~500 ms, PUT /user slow 300 ms', { 'PUT /auth/v1/user': 300 }, 500],
      ['~900 ms, PUT /user slow 300 ms', { 'PUT /auth/v1/user': 300 }, 900],
      ['~1.5 s, PUT /user slow 300 ms', { 'PUT /auth/v1/user': 300 }, 1500],
      ['~3 s (after the write)', {}, 3000],
    ]) {
      const s = await open(browser, { storage: { [KEY]: session() }, delays });
      await signedIn(s.page);
      await wait(s.page, gap);
      const putBefore = s.api.filter((x) => x === 'PUT /auth/v1/user').length;
      await s.page.locator('.hdr-user button', { hasText: 'Đăng xuất' }).click();
      await wait(s.page, 2500);
      const h = (await header(s.page)).replace(/\s+/g, ' ');
      const stored = await s.page.evaluate((k) => localStorage.getItem(k), KEY);
      const out = /Đăng nhập/.test(h) && !h.includes(USER.email) && stored === null;
      await s.page.reload(); await s.page.waitForSelector('nav button');
      const after = await signedIn(s.page, 3000);
      info(`signout ${label}`, `signedOutUI=${/Đăng nhập/.test(h) && !h.includes(USER.email)} storedSession=${stored !== null} signedInAfterReload=${after} PUT-before-click=${putBefore} api=${s.api.join(',')}`);
      rec(`signout ${label}: user ends signed out (UI, storage, after reload)`, out && !after);
      await s.ctx.close();
    }
  },
};

(async () => {
  const browser = await chromium.launch();
  try {
    for (const [k, f] of Object.entries(scenarios)) if (!ONLY || k.startsWith(ONLY)) {
      console.log(`--- ${k}`);
      try { await f(browser); } catch (e) { rec(`${k}: scenario crashed`, false, e.message.split('\n')[0]); }
    }
  } finally { await browser.close(); }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
