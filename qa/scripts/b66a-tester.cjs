// B-66a browser checks (docs/specs/B-66a.md): supabase-js is a lazy chunk, loaded at startup only for a stored session
// or an auth callback URL, otherwise on demand (sign-in UI). Needs a build WITH (dummy) Supabase env:
//   VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy npx vite build --outDir <dir>
//   npx vite preview --port 4177 --outDir <dir>
// Usage: node qa/scripts/b66a-tester.cjs [baseUrl]   (default http://localhost:4177/)
// Every request to example.supabase.co is answered by page.route fakes (no network).
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4177/';
const SB = 'https://example.supabase.co';
const STORAGE_KEY = 'sb-example-auth-token'; // auth-js default: sb-<first label of the host>-auth-token
const results = [];
const rec = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};
const USER = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'b66a@example.com', user_metadata: {}, app_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
const isChunk = (u) => /\/assets\/supabaseClient-[^/]+\.js$/.test(u);

/** A fresh page that records supabaseClient chunk requests, console errors and Supabase API calls. */
async function open(browser, { storage = {}, hash = '', abortChunk = false } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const s = { chunk: [], errors: [], api: [], page, ctx };
  page.on('request', (r) => { if (isChunk(r.url())) s.chunk.push(r.url()); });
  page.on('pageerror', (e) => s.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') s.errors.push('console: ' + m.text()); });
  await ctx.route(`${SB}/**`, (route) => {
    const req = route.request();
    const u = new URL(req.url());
    s.api.push(`${req.method()} ${u.pathname}`);
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname === '/auth/v1/user') return json(200, USER);
    if (u.pathname === '/auth/v1/otp') return json(200, {});
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    if (u.pathname.startsWith('/rest/v1/')) return json(200, req.method() === 'GET' ? [] : null);
    return json(404, { message: 'not faked' });
  });
  if (abortChunk) await ctx.route((u) => isChunk(u.href), (r) => r.abort());
  await ctx.addInitScript((st) => { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); }, storage);
  await page.goto(BASE + hash);
  await page.waitForSelector('nav button');
  return s;
}
const settle = (page, ms = 1500) => page.waitForTimeout(ms);
const header = (page) => page.textContent('header');

(async () => {
  const browser = await chromium.launch();
  try {
    // 1. Anonymous first load: no chunk; the header shows the sign-in button (not "Local mode": env is set).
    {
      const s = await open(browser);
      await settle(s.page);
      rec('anonymous first load: supabaseClient chunk not requested', s.chunk.length === 0, s.chunk.join(', '));
      rec('anonymous first load: no Supabase API call', s.api.length === 0, s.api.join(', '));
      rec('anonymous first load: no modulepreload of the chunk (fixer perf F-1)', (await s.page.locator('link[rel=modulepreload][href*="supabaseClient-"]').count()) === 0);
      // The chunk is not just "not requested": supabase-js is not inside the entry chunk either (it was before B-66a).
      const entry = await s.page.evaluate(async () => {
        const src = document.querySelector('script[type="module"][src]').src;
        return { src, text: await (await fetch(src)).text() };
      });
      rec('entry chunk holds no supabase-js code', !entry.text.includes('supabase-js'), `${entry.src.split('/').pop()} ${(entry.text.length / 1024).toFixed(1)} KB`);
      const h = await header(s.page);
      rec('anonymous: header shows "Đăng nhập" (accounts configured)', /Đăng nhập/.test(h) && !/Local mode/.test(h), h.slice(0, 80));
      // Visiting every tab still does not load it (data functions are called only when signed in).
      for (const t of ['Trainer', 'Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM']) await s.page.locator('nav button', { hasText: t }).first().click();
      await settle(s.page, 800);
      rec('anonymous: every tab visited, chunk still not requested', s.chunk.length === 0, s.chunk.join(', '));
      // 2. Click "Đăng nhập": the chunk loads, the form opens and works (fake OTP endpoint).
      const btn = s.page.locator('.hdr-auth > button', { hasText: 'Đăng nhập' });
      await btn.click();
      await s.page.waitForFunction(() => document.getElementById('auth-email') && !document.getElementById('auth-popover').hidden);
      await settle(s.page, 800);
      rec('click "Đăng nhập": supabaseClient chunk requested once', s.chunk.length === 1, `${s.chunk.length} request(s)`);
      await s.page.fill('#auth-email', 'b66a@example.com');
      await s.page.locator('#auth-popover button', { hasText: 'Đăng nhập' }).click();
      await s.page.waitForSelector('#auth-popover [role="status"]:has-text("Đã gửi link")', { timeout: 5000 }).catch(() => {});
      const st = await s.page.textContent('#auth-popover').catch(() => '');
      rec('sign-in form sends the magic link through the lazy client', /Đã gửi link đăng nhập/.test(st) && s.api.includes('POST /auth/v1/otp'), `${st.trim().slice(0, 80)} | ${s.api.join(', ')}`);
      rec('anonymous + sign-in: no console errors', s.errors.length === 0, s.errors.join(' | '));
      await s.ctx.close();
    }
    // 3. Hover prefetch: pointer over the button loads the chunk before the click.
    {
      const s = await open(browser);
      await s.page.locator('.hdr-auth > button', { hasText: 'Đăng nhập' }).hover();
      await settle(s.page, 800);
      rec('hover on "Đăng nhập" prefetches the chunk', s.chunk.length === 1, `${s.chunk.length} request(s)`);
      await s.ctx.close();
    }
    // 4. A stored session key (any sb-*-auth-token, here a foreign/fake one): chunk loaded at startup, no errors.
    {
      const s = await open(browser, { storage: { 'sb-x-auth-token': '{}' } });
      await settle(s.page);
      rec('fake sb-x-auth-token stored: chunk requested at startup', s.chunk.length === 1, `${s.chunk.length} request(s)`);
      rec('fake key: header still "Đăng nhập", no console errors', /Đăng nhập/.test(await header(s.page)) && s.errors.length === 0, s.errors.join(' | '));
      await s.ctx.close();
    }
    // 5. A real stored session (this project's key): restored at startup, signed-in header, sign-out works.
    {
      const now = Math.floor(Date.now() / 1000);
      const session = { access_token: 'fake.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: USER };
      const s = await open(browser, { storage: { [STORAGE_KEY]: JSON.stringify(session) } });
      await s.page.waitForSelector('.hdr-user', { timeout: 8000 }).catch(() => {});
      rec('stored session: restored at startup (email in the header)', (await header(s.page)).includes(USER.email) && s.chunk.length === 1, `${(await header(s.page)).slice(0, 80)} | chunk ${s.chunk.length}`);
      // fixer perf F-1: index.html's inline script preloads the chunk (fetched by the <link>, in parallel with index.js)
      // and the request starts before index.js has even arrived (without it: only after index.js ran).
      const pre = await s.page.evaluate(() => {
        const res = performance.getEntriesByType('resource');
        const chunk = res.filter((e) => /supabaseClient-/.test(e.name));
        const entry = res.find((e) => /\/assets\/index-[^/]+\.js$/.test(e.name));
        return { links: document.querySelectorAll('link[rel=modulepreload][href*="supabaseClient-"]').length, fetches: chunk.length, chunkStart: chunk[0] && Math.round(chunk[0].startTime), indexEnd: entry && Math.round(entry.responseEnd) };
      });
      rec('stored session: chunk preloaded by index.html (one <link rel=modulepreload>, one fetch, started before index.js arrived)', pre.links === 1 && pre.fetches === 1 && pre.chunkStart <= pre.indexEnd, JSON.stringify(pre));
      // Sign out at once, while the sign-in beginner-prefs write (debounced 1 s, PUT /auth/v1/user) is pending: the
      // sign-out waits for it (QA B-66a R-1; before the fix the user stayed signed in).
      await s.page.locator('.hdr-user button', { hasText: 'Đăng xuất' }).click();
      await s.page.waitForSelector('.hdr-auth > button', { timeout: 5000 }).catch(() => {});
      await settle(s.page, 1500); // a late PUT answer would restore the session here
      const gone = await s.page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY);
      rec('sign-out: header back to "Đăng nhập", stored session removed', /Đăng nhập/.test(await header(s.page)) && gone === null, `stored=${gone && gone.slice(0, 20)}`);
      rec('stored session: no console errors', s.errors.length === 0, s.errors.join(' | '));
      await s.ctx.close();
    }
    // 6. Magic-link redirect (implicit flow, tokens in the hash): chunk at startup, session read from the URL, hash cleared.
    {
      const s = await open(browser, { hash: '#access_token=fake.jwt.token&expires_at=' + (Math.floor(Date.now() / 1000) + 3600) + '&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink' });
      await s.page.waitForSelector('.hdr-user', { timeout: 8000 }).catch(() => {});
      const h = await header(s.page);
      const hash = await s.page.evaluate(() => location.hash);
      rec('magic-link redirect: signed in from the URL hash', h.includes(USER.email) && s.chunk.length === 1, `${h.slice(0, 80)} | chunk ${s.chunk.length}`);
      rec('magic-link redirect: tokens removed from the URL', !/access_token/.test(hash), hash);
      const stored = await s.page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY);
      rec('magic-link redirect: session stored', !!stored && stored.includes('fake.jwt.token'));
      rec('magic-link redirect: no console errors', s.errors.length === 0, s.errors.join(' | '));
      await s.ctx.close();
    }
    // 6b. Expired / used link (B-66e): message in the open popover, URL cleaned; the next request replaces it. With a
    // stored session the user stays signed in and sees no error.
    {
      const EXPIRED = '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';
      const s = await open(browser, { hash: EXPIRED });
      const alert = s.page.locator('#auth-popover [role="alert"]');
      await alert.waitFor({ timeout: 5000 }).catch(() => {});
      const t = (await alert.textContent().catch(() => '')) || '';
      rec('expired link: Vietnamese message in the open popover', (await alert.isVisible()) && /hết hạn hoặc đã được dùng/.test(t), t);
      rec('expired link: error removed from the URL', (await s.page.evaluate(() => location.hash)) === '');
      await s.page.fill('#auth-email', 'b66a@example.com');
      await s.page.locator('#auth-popover button', { hasText: 'Đăng nhập' }).click();
      await s.page.waitForSelector('#auth-popover [role="status"]:has-text("Đã gửi link")', { timeout: 5000 }).catch(() => {});
      rec('expired link: a new link can be requested, the error goes away', (await alert.count()) === 0 && s.api.includes('POST /auth/v1/otp'));
      rec('expired link: no console errors', s.errors.length === 0, s.errors.join(' | '));
      await s.ctx.close();
      const session = { access_token: 'fake.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
      const s2 = await open(browser, { hash: EXPIRED, storage: { [STORAGE_KEY]: JSON.stringify(session) } });
      await s2.page.waitForSelector('.hdr-user', { timeout: 8000 }).catch(() => {});
      rec('expired link with a stored session: still signed in, URL cleaned', (await header(s2.page)).includes(USER.email) && (await s2.page.evaluate(() => location.hash)) === '');
      await s2.page.locator('.hdr-user button', { hasText: 'Đăng xuất' }).click();
      await s2.page.waitForSelector('.hdr-auth > button', { timeout: 5000 }).catch(() => {});
      rec('expired link with a stored session: no old error after sign-out', (await s2.page.locator('.hdr-auth').count()) === 1 && (await s2.page.locator('#auth-popover [role="alert"]').count()) === 0);
      await s2.ctx.close();
    }
    // 7. The chunk cannot be loaded (offline): the sign-in popover shows an error with "Thử lại", which recovers.
    {
      const s = await open(browser, { abortChunk: true });
      await s.page.locator('.hdr-auth > button', { hasText: 'Đăng nhập' }).click();
      const alert = s.page.locator('#auth-popover [role="alert"]');
      await alert.waitFor({ timeout: 5000 }).catch(() => {});
      const t = (await alert.textContent().catch(() => '')) || '';
      rec('chunk load failure: error with "Thử lại" in the popover', /Không tải được module tài khoản/.test(t) && /Thử lại/.test(t), t);
      await s.ctx.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
      await s.ctx.route(`${SB}/**`, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
      await alert.locator('button', { hasText: 'Thử lại' }).click();
      await s.page.waitForFunction(() => !document.querySelector('#auth-popover [role="alert"]'), null, { timeout: 5000 }).catch(() => {});
      rec('"Thử lại" loads the chunk and clears the error', (await alert.count()) === 0, `${s.chunk.length} request(s)`);
      const other = s.errors.filter((e) => !/Failed to load resource|Failed to fetch dynamically imported module|supabaseClient/.test(e));
      rec('chunk load failure: no other console errors', other.length === 0, other.join(' | '));
      await s.ctx.close();
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
