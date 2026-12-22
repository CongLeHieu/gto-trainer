const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:4173/'); await p.waitForSelector('.dr-start');
  await p.locator('.dr-config summary').click();
  await p.getByLabel('Độ khó').selectOption('custom');
  await p.locator('.dr-config label', { hasText: 'Mọi người cùng stack' }).locator('input').check();
  await p.getByLabel('Giai đoạn').selectOption('bubble');
  await p.getByRole('button', { name: 'Bắt đầu drill' }).click();
  await p.waitForSelector('.dr-spot');
  console.log(await p.locator('.dr-seat').allTextContents());
  console.log(await p.locator('.dr-summary').textContent());
  await b.close();
})();
