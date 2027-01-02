// Waits between the hands of the push/fold drill (B-139): node qa/scripts/drill-wait.cjs [base] [hands] [ms of reading] [lo bb] [hi bb] [model: ICM|chipEV] [pko 0/1]
const { chromium } = require('playwright');
const [base = 'http://localhost:4173', hands = '12', read = '0', lo = '2', hi = '5', model = 'ICM', pko = '0'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base); await page.getByRole('button', { name: 'Luyện tập', exact: true }).first().click(); await page.waitForTimeout(1500);
  const lv = page.locator('select').filter({ has: page.locator('option', { hasText: 'Tự chọn (theo cấu hình)' }) }).first();
  if (await lv.count()) await lv.selectOption({ label: 'Tự chọn (theo cấu hình)' }); else await page.getByText('Tự chọn (theo cấu hình)').first().click();
  const c = page.locator('.dr-config'); await c.evaluate((d) => { d.open = true; }); await page.waitForTimeout(400);
  const sel = c.locator('select'), num = c.locator('input[type=number]');
  const m = (await sel.nth(2).locator('option').allInnerTexts()).find((x) => x.startsWith(model)); await sel.nth(2).selectOption({ label: m });
  if (pko === '1') await c.locator('label', { hasText: 'PKO' }).first().locator('input').setChecked(true);
  await num.nth(0).fill(lo); await num.nth(1).fill(hi); await num.nth(1).blur();
  let t = Date.now(); const w = [], start = page.getByRole('button', { name: /^(Bắt đầu drill|Áp dụng|Chia lại)/ });
  await (await start.count() ? start : page.getByRole('button', { name: /^Tiếp/ })).first().click();
  for (let k = 0; k < +hands; k++) {
    await page.waitForFunction(() => !document.querySelector('.dr-feedback') && document.querySelector('.dr-spot:not([aria-busy=true]) .dr-actions button:not([disabled])'), null, { timeout: 120000, polling: 50 });
    w.push(Date.now() - t); await page.waitForTimeout(+read); await page.keyboard.press('f'); await page.waitForSelector('.dr-feedback'); t = Date.now(); await page.keyboard.press('Space');
  }
  const [first, ...rest] = w;
  console.log({ first, mean: Math.round(rest.reduce((a, x) => a + x, 0) / rest.length), max: Math.max(...rest), waits: rest.join(' '), errors }); await b.close();
})().catch((e) => { console.error(e.message.slice(0, 600)); process.exit(1); });
