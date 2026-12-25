// B-66c / B-81a browser checks. Needs a build with (dummy) Supabase env, see qa/scripts/b66a-tester.cjs:
//   node qa/scripts/b66c-b81a.cjs [baseUrl]   (default http://localhost:4177/)
// B-66c: hands answered while a stored session is still being restored are saved to the account, not left on the device.
// B-81a: an import that finishes with the Ranges tab closed, after the settings changed, does not land on the grid.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4177/';
const SB = 'https://example.supabase.co';
const USER = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'b66c@example.com', user_metadata: {}, app_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
const SESSION = { access_token: 'fake.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER };
let fails = 0;
const rec = (n, p, d = '') => { if (!p) fails++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  -- ' + d : ''}`); };

/** A page whose supabase-js chunk waits for `release()`; `rows`: the decisions inserted, by table; `failSave`: inserts fail. */
async function open(browser, { session = SESSION, failSave = false } = {}) {
  const page = await (await browser.newContext()).newPage();
  const rows = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route(/\/assets\/supabaseClient-/, async (r) => { await gate; await r.continue(); });
  await page.route(`${SB}/**`, (route) => {
    const req = route.request(), u = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (u.pathname === '/auth/v1/user') return json(USER);
    const table = u.pathname.replace('/rest/v1/', '');
    if (/_decisions$/.test(table)) {
      if (req.method() !== 'POST') return json(rows.filter((x) => x.table === table).map((x) => x.row).reverse());
      if (failSave) return json({ message: 'boom' }, 500);
      const row = { ...req.postDataJSON(), id: rows.length + 1, created_at: new Date().toISOString() };
      rows.push({ table, row });
      return json({ id: row.id, created_at: row.created_at }, 201);
    }
    return json(req.method() === 'GET' ? [] : null);
  });
  await page.addInitScript((s) => { localStorage.setItem('sb-example-auth-token', s); }, JSON.stringify(session));
  await page.goto(BASE);
  await page.getByText('Đang khôi phục phiên…').waitFor();
  return { page, rows, release };
}
const answer = async (page, n) => {
  await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
  for (let i = 0; i < n; i++) {
    await page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: 60000 });
    await page.keyboard.press('f');
    await page.locator('.dr-feedback').waitFor();
    if (i < n - 1) await page.keyboard.press('Space');
  }
};
const localRows = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').length, key);

async function drill(browser, name, tab, table, key) {
  const s = await open(browser);
  if (tab) await s.page.getByRole('button', { name: tab }).click();
  await answer(s.page, 2);
  await s.page.waitForTimeout(1200); // the debounced local write
  rec(`${name}: while restoring, 2 hands kept on the device, none sent`, (await localRows(s.page, key)) === 2 && !s.rows.length);
  s.release();
  await s.page.locator('.hdr-user').waitFor();
  await s.page.waitForTimeout(1800);
  const sent = s.rows.filter((x) => x.table === table).map((x) => x.row);
  rec(`${name}: after the restore both are saved to the account, once`, sent.length === 2 && sent.every((r) => r.user_id === USER.id), `${sent.length} rows`);
  rec(`${name}: and removed from the device`, (await localRows(s.page, key)) === 0);
  const h = await s.page.locator('.dr-history').textContent().catch(() => s.page.locator('main').textContent());
  rec(`${name}: account history shown`, /\(tài khoản\)/.test(h) && !/Chưa có quyết định/.test(h), h.slice(0, 120));
  await s.page.context().close();
}

(async () => {
  const b = await chromium.launch();
  const failedSave = async () => {
    const s = await open(b, { failSave: true });
    await answer(s.page, 1);
    s.release();
    await s.page.locator('.hdr-user').waitFor();
    await s.page.waitForTimeout(1800);
    rec('save fails: the hand stays on the device and the reason is shown', (await localRows(s.page, 'gto.drillHistory:anon')) === 1 && /Không lưu được kết quả/.test(await s.page.locator('main').textContent()));
    await s.page.context().close();
  };
  const imports = async () => {
    const page = await (await b.newContext()).newPage();
    const tab = (n) => page.locator('nav button', { hasText: n }).first().click();
    const start = async (openBb) => {
      await page.locator('button.settings-btn').click();
      await page.getByLabel('Open size (bb)').fill(openBb);
      await page.getByRole('button', { name: 'Lưu', exact: true }).click();
      await page.waitForTimeout(300);
      if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
    };
    await page.goto(BASE);
    await tab('Ranges');
    await start('2.35'); // off the shipped grid: a live solve
    await page.getByRole('button', { name: 'Nạp từ Preflop 15–60bb' }).click();
    await page.getByRole('button', { name: 'Nạp vào lưới' }).click();
    await page.getByRole('status').filter({ hasText: /Đang/ }).first().waitFor();
    await tab('Equity');
    await start('2.6');
    await page.waitForTimeout(15000); // the solve ends meanwhile
    await tab('Ranges');
    const t = await page.locator('main').textContent();
    rec('B-81a: result for old settings dropped with a note, grid still empty', /Thiết lập giải đã đổi/.test(t) && /(^|\D)0\.0% combos/.test(t), (t.match(/Thiết lập giải đã đổi[^.]*|Đã nạp[^.]*/) || [''])[0]);
    await page.context().close();
  };
  await Promise.all([
    drill(b, 'push/fold drill', null, 'drill_decisions', 'gto.drillHistory:anon'),
    drill(b, 'preflop drill', 'Preflop 15–60bb', 'preflop_decisions', 'gto.pfDrillHistory:anon'),
  ]);
  await Promise.all([failedSave(), imports()]);
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
