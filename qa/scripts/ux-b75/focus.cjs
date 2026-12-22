const { chromium } = require('playwright');
const OUT = '/home/user/wt-brand/qa/reports/B-75/ux/';
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 3 })).newPage();
  await p.goto('http://localhost:4175/'); await p.waitForSelector('nav button'); await p.waitForTimeout(500);
  await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
  console.log(await p.evaluate(() => document.activeElement.textContent));
  await p.screenshot({ path: OUT + 'z-focus-active-tab.png', clip: { x: 220, y: 0, width: 260, height: 60 } });
  await p.keyboard.press('Tab');
  await p.screenshot({ path: OUT + 'z-focus-inactive-tab.png', clip: { x: 220, y: 0, width: 260, height: 60 } });
  // disabled primary? find disabled buttons
  console.log(await p.evaluate(() => [...document.querySelectorAll('button:disabled')].map(x => x.className + ':' + x.textContent).slice(0, 5)));
  await b.close();
})();
