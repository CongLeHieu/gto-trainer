// QA B-5 final verify: try to show "∞" / "> 100" bubble factors in the Study ICM explain (satellite, chip leader).
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch(); const page = await b.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.goto(BASE);
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const f = (l) => d.locator('label.field', { hasText: l }).locator('input, select').first();
  await f('Loại giải').selectOption('satellite');
  console.log('fields:', (await d.locator('label.field').allTextContents()).map((t) => t.slice(0, 30)).join(' / '));
  await f('Số người còn lại').fill('8').catch(() => {});
  const cfg = process.env.CFG === 'leader' ? '60, 2, 2, 2, 2, 2, 2, 20' : '40, 40, 10, 3, 3, 3, 3, 3';
  if (process.env.CFG !== 'leader') await f('Số ghế (seat)').fill('3');
  await f('Stack từng ghế').fill(cfg);
  console.log('seats', await f('Số ghế (seat)').inputValue(), 'left', await f('Số người còn lại').inputValue());
  await d.getByRole('button', { name: 'Lưu' }).click();
  await page.locator('nav button', { hasText: 'Study' }).first().click();
  const idle = () => page.waitForFunction(() => !document.querySelector('.study-spot [role=status]') && !!document.querySelector('.st-title'), null, { timeout: 180000 });
  await idle();
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  await page.getByRole('radio', { name: /Facing shove/ }).check();
  for (const [hero, opener] of (process.env.CFG === 'leader' ? [['BTN', 'CO']] : [['BB', 'SB'], ['SB', 'BTN'], ['BB', 'BTN']])) {
    await page.getByLabel('Vị trí hero').selectOption({ label: hero }).catch(() => {});
    await page.getByLabel('Người shove').selectOption({ label: opener }).catch(() => {});
    await page.getByRole('group', { name: 'So sánh' }).getByRole('button', { name: /ICM/ }).click();
    await idle();
    const errTxt = await page.locator('.study-spot .error').allTextContents();
    const bf = await page.locator('.st-explain table tbody tr').allTextContents();
    const be = (await page.locator('.st-explain').textContent().catch(() => '')).match(/chipEV [\d.]+% → ICM [\d.]+%[^)]*\)/);
    console.log(hero, 'vs', opener, '|', (await page.locator('h3.st-title').textContent()).trim(), '|', errTxt.join(';'), '|', bf.join(' ; '), '|', be ? be[0] : '-');
    console.log('  summaries:', (await page.locator('.st-summary').allTextContents()).join(' || ').slice(0, 600));
  }
  console.log('errors', errs);
  await b.close();
})();
