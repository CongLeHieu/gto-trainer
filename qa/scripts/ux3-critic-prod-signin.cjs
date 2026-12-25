// The sign-in popover needs Supabase, which the local build lacks: opened (never submitted) on production, phone + desktop.
const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
 for (const [w, h] of [[390, 844], [1280, 800]]) { const p = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, isMobile: w < 500, ignoreHTTPSErrors: false })).newPage(); p.setDefaultTimeout(15000);
  await p.goto('https://gto-trainer-hazel.vercel.app'); await p.locator('.hdr-auth > button').click(); await p.waitForTimeout(600);
  console.log(w, await p.evaluate(() => { const r = document.querySelector('.hdr-popover').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, document.querySelector('.hdr-popover').innerText, document.activeElement.id]; }));
  await p.screenshot({ path: __dirname + `/../reports/UX-3/ux/signin-prod-${w}.png` }); await p.keyboard.press('Escape'); console.log('esc ->', await p.evaluate(() => document.activeElement.innerText.slice(0, 20))); }
 await b.close(); })();
