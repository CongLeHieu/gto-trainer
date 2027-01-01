// Google sign-in button, sign-in errors, privacy and terms pages (docs/SIGN-IN.md). Supabase is faked by page.route.
//   VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy npx vite build --outDir /tmp/dist-auth
//   npx vite preview --bypass-lock --port 4174 --outDir /tmp/dist-auth
// Usage: node qa/scripts/sign-in.cjs [baseUrl] [screenshot dir]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4174/';
const SHOTS = process.argv[3];
const SB = 'https://example.supabase.co';
let bad = 0;
const rec = (name, pass, detail = '') => { if (!pass) bad++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

async function open(browser, google, width, hash = '') {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await ctx.newPage();
  const calls = [], errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(`${SB}/**`, (route) => {
    const u = new URL(route.request().url());
    calls.push(u);
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (u.pathname === '/auth/v1/settings') return route.fulfill({ json: { external: { google, email: true } }, headers });
    if (u.pathname === '/auth/v1/authorize') return route.fulfill({ contentType: 'text/html', body: 'google' });
    if (u.pathname === '/auth/v1/otp') return route.fulfill({ status: 400, json: { code: 'email_address_not_authorized', message: 'Email address not authorized' }, headers });
    return route.fulfill({ status: 404, json: {}, headers });
  });
  await page.goto(BASE + hash);
  await page.waitForSelector('nav button');
  return { page, calls, errors, ctx };
}
const signIn = (page) => page.locator('.hdr-auth > button');

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1280]) {
      const { page, calls, errors, ctx } = await open(browser, true, width);
      rec(`${width}: no Supabase call before the form opens`, calls.length === 0);
      await signIn(page).click();
      const g = page.locator('.google-btn');
      await g.waitFor();
      const box = await page.locator('#auth-popover').boundingBox();
      rec(`${width}: the form fits the screen`, box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/sign-in-${width}.png` });
      await page.fill('#auth-email', 'x@example.com');
      await page.click('#auth-popover form button');
      await page.waitForFunction(() => /chưa gửi được email/.test(document.querySelector('#auth-popover [role=status]')?.textContent ?? ''));
      rec(`${width}: a refused address is said in Vietnamese`, true);
      await g.click();
      await page.waitForURL(/authorize/);
      const u = calls.find((c) => c.pathname === '/auth/v1/authorize');
      rec(`${width}: goes to Google and comes back to the app`, u.searchParams.get('provider') === 'google' && u.searchParams.get('redirect_to') === `${new URL(BASE).origin}/`, u.search);
      rec(`${width}: no page errors`, errors.length === 0, errors.join());
      await ctx.close();
    }
    {
      const { page, calls, ctx } = await open(browser, false, 390);
      await signIn(page).click();
      await page.waitForTimeout(600);
      rec('Google off in Supabase: no button', calls.some((c) => c.pathname.endsWith('/settings')) && (await page.locator('.google-btn').count()) === 0);
      await ctx.close();
    }
    {
      const { page, ctx } = await open(browser, true, 390, '#error=access_denied&error_description=The+user+denied');
      await page.waitForSelector('#auth-popover [role=alert]');
      const t = await page.textContent('#auth-popover [role=alert]');
      rec('cancelled at Google: says so, URL cleaned', /Không đăng nhập được/.test(t) && !page.url().includes('error'), t);
      await ctx.close();
    }
    {
      const { page, ctx } = await open(browser, true, 390);
      for (const [name, file] of [['Quyền riêng tư', 'quyen-rieng-tu'], ['Điều khoản', 'dieu-khoan']]) {
        await page.goto(BASE);
        await page.locator('.app-footer a', { hasText: name }).click();
        await page.waitForURL(new RegExp(file));
        rec(`page ${file}`, (await page.textContent('h1')).includes(name) && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
  process.exitCode = bad ? 1 : 0;
})();
