// B-44b: model state across an off-grid stack and a settings change that disables ICM. Usage: node qa/scripts/b44b-icm-stale.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 30000 });
  const snap = async (label) => {
    const s = await page.evaluate(() => ({
      title: document.querySelector('h3.pf-title')?.textContent?.trim(),
      status: document.querySelector('.pfs-spot [role=status]')?.textContent?.trim() || '',
      stale: !!document.querySelector('.pfs-results > .warn'),
      giai: [...document.querySelectorAll('.pfs-spot button')].some((b) => b.textContent.trim() === 'Giải'),
      icmChecked: [...document.querySelectorAll('input[name=pfs-model]')][1]?.checked,
      icmDisabled: [...document.querySelectorAll('input[name=pfs-model]')][1]?.disabled,
      off: document.querySelector('.pf-model-off')?.textContent || '',
    }));
    console.log(label.padEnd(44), JSON.stringify(s));
  };
  const icm = page.getByRole('radio', { name: /^ICM/ });
  await page.getByLabel('Vị trí hero').selectOption({ label: 'BTN' });
  await icm.check();
  await page.waitForFunction(() => /— ICM/.test(document.querySelector('h3.pf-title')?.textContent || '') && !document.querySelector('.pfs-spot [role=status]'), null, { timeout: 120000 });
  await snap('ICM 25bb');
  await page.getByLabel('Stack khác (bb)').fill('27');
  await page.getByRole('button', { name: 'Giải 27bb' }).click();
  for (const t of [300, 3000, 8000]) { await page.waitForTimeout(t); await snap(`27bb +${t}`); }
  // user clicks chipEV (already checked visually)
  await page.getByRole('radio', { name: 'chipEV', exact: true }).check();
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '25', exact: true }).click();
  for (const t of [100, 2000, 6000]) { await page.waitForTimeout(t); await snap(`back to 25 +${t}`); }
  // satellite all-seated
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field', { hasText: 'Loại giải' }).locator('select').selectOption({ label: 'Satellite' });
  await d.locator('label.field', { hasText: 'Số ghế (seat)' }).locator('input').fill('20');
  await d.locator('label.field', { hasText: 'Số người còn lại' }).locator('input').fill('15');
  await d.getByRole('button', { name: 'Lưu' }).click();
  for (const t of [100, 2000, 6000]) { await page.waitForTimeout(t); await snap(`satellite seated +${t}`); }
  // switch hero while ICM disabled
  await page.getByLabel('Vị trí hero').selectOption({ label: 'CO' });
  await page.waitForTimeout(2000); await snap('satellite seated CO');
  console.log('errors:', errors);
  await browser.close();
})();
