// CLR-1 tester: dumps the ICM tab lines holding vi-VN style numbers ("1.000", "3,53"). Usage: node qa/scripts/clr1-icm-text.cjs [baseUrl]
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto(process.argv[2] || 'http://localhost:4173/');
  await p.locator('.main-nav button', { hasText: 'Tra cứu' }).click();
  await p.locator('.section-nav').getByRole('button', { name: 'ICM', exact: true }).click();
  await p.waitForTimeout(3000);
  const t = await p.locator('main').innerText();
  for (const l of t.split('\n')) if (/\b\d+,\d{1,2}\b|\b\d{1,3}\.\d{3}\b/.test(l)) console.log(l.slice(0, 200));
  await b.close();
})();
