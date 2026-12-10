const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:4173/'); await p.waitForSelector('.dr-start');
  await p.locator('button.settings-btn').click();
  const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const f = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
  await d.getByRole('button', { name: /^Mặc định/ }).click();
  await f('Giai đoạn').selectOption('finalTable');
  await f('Stack từng ghế').fill('45, 22, 28, 30, 60, 21, 33, 25');
  await f('Ghế của bạn').fill('4'); await f('Ghế button').fill('2');
  await d.getByRole('button', { name: 'Lưu' }).click();
  await p.waitForTimeout(800);
  await p.locator('.dr-config summary').click(); await p.waitForTimeout(500);
  console.log(JSON.stringify(await p.locator('.dr-table-panel > p').allTextContents()));
  await b.close();
})();
