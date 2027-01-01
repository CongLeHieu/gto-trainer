// Screenshots of every view at phone and desktop width, one sheet per width, for a look check:
//   node qa/scripts/look-tour.cjs http://localhost:4173 <out dir>
const { chromium } = require('playwright');
const [BASE, OUT] = process.argv.slice(2);
const VIEWS = [['Hôm nay'], ['Luyện tập', 'Push/fold ≤ 20bb'], ['Luyện tập', 'Preflop 15–60bb'], ['Luyện tập', 'Gặp shove và call'], ['Chơi', 'Đấu bot'], ['Chơi', 'Giải tay đôi'], ['Chơi', 'Chơi cả giải'], ['Tra cứu', 'Lời giải'], ['Tra cứu', 'Sau flop'], ['Tra cứu', 'Bảng push/fold'], ['Tra cứu', 'Range'], ['Tra cứu', 'Equity'], ['Tra cứu', 'ICM'], ['Soi hand']];
(async () => {
  const b = await chromium.launch();
  for (const [name, width, height] of [['phone', 390, 844], ['desk', 1280, 900]]) {
    const p = await b.newPage({ viewport: { width, height } });
    p.on('pageerror', (e) => console.log('ERR', e.message));
    p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
    await p.goto(BASE);
    for (const [i, [section, view]] of VIEWS.entries()) {
      await p.locator('.main-nav button', { hasText: section }).click();
      if (view) await p.locator('.section-nav').getByRole('button', { name: view, exact: true }).click();
      await p.waitForTimeout(900);
      await p.waitForFunction(() => !document.querySelector('[aria-busy=true]'), null, { timeout: 8000 }).catch(() => {});
      await p.screenshot({ path: `${OUT}/${name}-${String(i).padStart(2, '0')}.png` });
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) console.log(`${name} ${view ?? section}: ${over}px too wide`);
    }
    await p.close();
  }
  await b.close();
})();
