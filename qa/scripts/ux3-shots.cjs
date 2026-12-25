// Screenshots of every view, desktop and phone, for a look at the whole app. Usage: node qa/scripts/ux3-shots.cjs <outDir> [baseUrl]
const { chromium } = require('playwright');
const out = process.argv[2], BASE = process.argv[3] || 'http://localhost:4175/';
const VIEWS = [['Hôm nay'], ['Luyện tập', 'Push/fold ≤ 20bb'], ['Luyện tập', 'Preflop 15–60bb'], ['Chơi', 'Đấu bot'], ['Chơi', 'Giải tay đôi'], ['Chơi', 'Chơi cả giải'],
  ['Tra cứu', 'Lời giải'], ['Tra cứu', 'Bảng push/fold'], ['Tra cứu', 'Range'], ['Tra cứu', 'Equity'], ['Tra cứu', 'ICM'], ['Soi hand']];
(async () => {
  const b = await chromium.launch();
  await Promise.all([['d', { viewport: { width: 1280, height: 800 } }], ['m', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]].map(async ([n, o]) => {
    const p = await (await b.newContext(o)).newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    await p.goto(BASE);
    for (const [i, [s, v]] of VIEWS.entries()) {
      await p.locator('.main-nav button', { hasText: s }).click();
      if (v) await p.locator('.section-nav button', { hasText: v }).click();
      await p.waitForTimeout(900);
      const [h, w] = await p.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth]);
      console.log(n, s, v || '', h, w);
      await p.screenshot({ path: `${out}/${n}-${String(i).padStart(2, '0')}.png` });
    }
  }));
  await b.close();
})();
