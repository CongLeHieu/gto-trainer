// QA B-44a verify: dump Preflop Study DOM state after picking a node at a stack. Usage: node b44a-verify-debug.cjs base table stack kind
const { chromium } = require('playwright');
const [BASE = 'http://localhost:4173/', T = '8', S = '15', KIND = 'Gặp 3-bet'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 1000 } });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.goto(BASE); await page.waitForSelector('nav button');
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.locator('label.field', { hasText: 'Số ghế mỗi bàn' }).locator('select').selectOption(T);
  await d.getByRole('button', { name: 'Lưu' }).click();
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
  await page.waitForSelector('.pf-grid, .pf-missing', { timeout: 60000 });
  await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: S, exact: true }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('radio', { name: KIND, exact: true }).check();
  await page.waitForTimeout(2500);
  console.log(await page.evaluate(() => ({
    status: document.querySelector('.pfs-spot [role=status]')?.textContent, results: !!document.querySelector('.pfs-results'),
    warn: document.querySelector('.pfs-results .warn')?.textContent, missing: document.querySelector('.pf-missing')?.textContent,
    title: document.querySelector('h3.pf-title')?.textContent, spot: document.querySelector('.pfs-spot')?.innerText.slice(0, 1500),
  })));
  console.log('errors', errs); await b.close();
})();
