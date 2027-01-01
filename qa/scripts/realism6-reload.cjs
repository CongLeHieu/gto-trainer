// Reloads the page opened by table.cjs and goes back to the run. argv[2]: button to click first, then reload after argv[3] ms.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.TABLE_PORT ?? '9342'}`), page = b.contexts()[0].pages().filter((p) => p.url().startsWith('http')).pop();
  await page.setViewportSize({ width: 1280, height: 800 });
  if (process.argv[2]) { await page.locator('main button:visible', { hasText: process.argv[2] }).first().click(); await page.waitForTimeout(+(process.argv[3] ?? 500)); }
  console.log('kept:', await page.evaluate(() => localStorage.getItem('gto.tourneyRunHand')), '| log on screen:', (await page.locator('.rt-log').allInnerTexts()).join(' ').replace(/\n/g, ' ; '));
  await page.reload(); await page.waitForTimeout(800);
  if (!(await page.locator('.rt-table, .tr-finish').count())) for (const t of ['Chơi', 'Chơi cả giải']) { const x = page.getByRole('button', { name: t, exact: true }).first(); if (await x.count()) { await x.click(); await page.waitForTimeout(500); } }
  process.exit(0);
})();
