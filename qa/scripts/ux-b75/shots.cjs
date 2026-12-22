const { chromium } = require('playwright');
const OUT = '/home/user/wt-brand/qa/reports/B-75/ux/';
const BASE = 'http://localhost:4175/';
(async () => {
  const browser = await chromium.launch();
  for (const [tag, vp, mob] of [['d', { width: 1280, height: 800 }, false], ['m', { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, isMobile: mob, hasTouch: mob });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(BASE); await p.waitForSelector('nav button'); await p.waitForTimeout(800);
    await p.screenshot({ path: OUT + tag + '-01-trainer.png', fullPage: true });
    for (const [i, t] of ['Study', 'Ranges', 'Equity', 'Push/Fold', 'ICM'].entries()) {
      await p.locator('nav button', { hasText: t }).first().click();
      await p.waitForTimeout(2500);
      await p.screenshot({ path: OUT + tag + '-0' + (i + 2) + '-' + t.replace('/', '') + '.png', fullPage: true });
    }
    console.log(tag, 'sw', await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]), errs);
    await ctx.close();
  }
  await browser.close();
})();
