// FIX-2 tester probe: Study title with per-seat stacks after a drawer change; ICM tab status / results at 2-3 left.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const fld = (root, label) => root.locator(`xpath=.//label[contains(@class,"field")][normalize-space(text()[1])="${label}"]`).locator('select,input,textarea').first();
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('nav button');
  const drawer = async (fn) => {
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await fn(d);
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  };
  await drawer(async (d) => {
    await d.getByLabel('Site preset').selectOption('gg');
    await d.getByLabel(/Stack từng ghế/).fill('6, 30, 30, 30, 30, 30, 30, 30');
    await fld(d, 'Ghế button').fill('1');
    await fld(d, 'Ghế của bạn (hero)').fill('4');
  });
  await page.locator('nav button', { hasText: 'Study' }).click();
  await page.waitForSelector('.study-spot');
  await page.getByRole('radio', { name: /Stack từng ghế \(thiết lập giải\)/ }).check();
  await page.getByRole('radio', { name: /Facing shove/ }).check();
  await page.getByLabel('Vị trí hero').selectOption('settings');
  await page.waitForTimeout(3000);
  console.log('title call:', await page.locator('h3.st-title').textContent(), '| radio per-seat checked', await page.getByRole('radio', { name: /Stack từng ghế/ }).isChecked());
  // BTN 6bb opens; hero = BTN seat 1
  await drawer(async (d) => { await fld(d, 'Ghế của bạn (hero)').fill('1'); });
  await page.getByRole('radio', { name: /Open shove/ }).check();
  await page.waitForTimeout(3000);
  console.log('title open BTN 6bb:', await page.locator('h3.st-title').textContent(), '|', await page.getByLabel('Vị trí hero').locator('option[value=settings]').textContent());
  // hero = SB (seat 2, 30bb), BB seat 3 30bb, opener BTN 6bb: call node
  await drawer(async (d) => { await fld(d, 'Ghế của bạn (hero)').fill('3'); });
  await page.getByRole('radio', { name: /Facing shove/ }).check();
  await page.waitForTimeout(3000);
  console.log('title call BB vs opener:', await page.locator('h3.st-title').textContent(), '|', await page.getByLabel('Vị trí hero').locator('option[value=settings]').textContent());
  const openers = await page.getByLabel(/Người shove|Opener|shove/).first().locator('option').allTextContents().catch(() => []);
  console.log('opener options:', openers.join(' | '));

  // ICM tab, satellite, 3 / 2 left
  await drawer(async (d) => {
    await d.getByLabel(/Stack từng ghế/).fill('');
    await fld(d, 'Loại giải').selectOption('satellite');
    await fld(d, 'Số người chơi').selectOption('100');
    await d.getByLabel('Số ghế (seat)').fill('10');
  });
  await page.locator('nav button', { hasText: 'ICM' }).click();
  await page.waitForSelector('.icm-status');
  for (const n of ['11', '10', '3', '2']) {
    await page.getByLabel('Số người còn lại').fill(n);
    await page.waitForTimeout(2500);
    const st = await page.locator('.icm-status').textContent();
    const rows = await page.locator('.icm-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim()).join(' / ')).slice(0, 4));
    console.log(`ICM ${n} left: status="${st}"\n   rows: ${rows.join(' || ')}\n   errors: ${await page.locator('.error, .settings-errors').allTextContents()}`);
  }
  console.log('console errors:', errs);
  await b.close();
})();
