// Copies the plan history out of the hand-driven browser and opens the app the next day, to see tomorrow's plan and the review queue.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT}`);
  const page = b.contexts()[0].pages().find((p) => p.url().startsWith('http'));
  const data = await page.evaluate(() => Object.entries(localStorage));
  const url = new URL(page.url()).origin;
  const nb = await chromium.launch();
  const ctx = await nb.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  await p.addInitScript((d) => { if (!localStorage.length) d.forEach(([k, v]) => localStorage.setItem(k, v)); }, data);
  await p.clock.install({ time: new Date(Date.now() + 26 * 3600e3) });
  await p.goto(url); await p.waitForTimeout(2500);
  const show = async () => console.log((await p.locator('main').innerText()).replace(/\n{2,}/g, '\n').slice(0, 1900), '\n=====');
  await show(); await p.screenshot({ path: process.argv[2] + '/tomorrow-phone.png' });
  await p.locator('main button', { hasText: 'Bắt đầu' }).first().click(); await p.waitForTimeout(3000); await show();
  await p.screenshot({ path: process.argv[2] + '/tomorrow-review-phone.png' });
  await nb.close(); process.exit(0);
})();
