// QA P3-1b: a grid stack requested while an on-demand "Giải {S}bb" solve of a slow opener (9-max UTG) runs.
// Usage: node qa/scripts/p3b-tester-queue.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field', { hasText: 'Số ghế mỗi bàn' }).locator('select').selectOption('9');
  await d.getByRole('button', { name: 'Lưu' }).click();
  await d.waitFor({ state: 'detached' });
  await page.getByLabel('Vị trí hero').selectOption({ label: 'UTG' });
  await page.waitForFunction(() => /^UTG open/.test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]'), null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.getByLabel('Stack khác (bb)').fill('57');
  await page.locator('.pf-other button').click();
  await page.waitForTimeout(300);
  const t0 = Date.now();
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '50', exact: true }).click();
  const samples = [];
  while (Date.now() - t0 < 30000) {
    const st = await page.evaluate(() => document.querySelector('.pfs-spot [role=status]')?.textContent || '');
    const huy = await page.getByRole('button', { name: 'Huỷ' }).count();
    samples.push(`${Date.now() - t0}ms "${st}" huy=${huy}`);
    if (/— 50bb/.test(await page.locator('h3.pf-title').textContent()) && !st) break;
    await page.waitForTimeout(250);
  }
  console.log(samples.join('\n'));
  console.log('title', await page.locator('h3.pf-title').textContent());
  await b.close();
})();
