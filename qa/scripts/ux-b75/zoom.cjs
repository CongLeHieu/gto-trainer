const { chromium } = require('playwright');
const OUT = '/home/user/wt-brand/qa/reports/B-75/ux/';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 3 });
  const p = await ctx.newPage();
  await p.goto('http://localhost:4175/'); await p.waitForSelector('nav button'); await p.waitForTimeout(600);
  await p.screenshot({ path: OUT + 'z-brand.png', clip: { x: 40, y: 0, width: 420, height: 75 } });
  const r = await p.locator('button.dr-start').boundingBox();
  await p.screenshot({ path: OUT + 'z-primary.png', clip: { x: r.x - 6, y: r.y - 6, width: r.width + 12, height: r.height + 12 } });
  await b.close();
})();
