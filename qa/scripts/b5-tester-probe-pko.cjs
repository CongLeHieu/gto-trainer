// B-5 tester probe (T-1): per-seat stacks removed in settings while "Stack từng ghế" is selected in Study.
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const b = await chromium.launch();
  const page = await (await b.newContext()).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(BASE);
  const settings = async (fn) => {
    await page.locator('button.settings-btn').click();
    const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await d.locator('label.field').first().waitFor();
    await fn(d);
    await d.getByRole('button', { name: 'Lưu' }).click();
    await d.waitFor({ state: 'detached' });
  };
  const field = (d, l) => d.locator('label.field', { hasText: l }).locator('input, select').first();
  const idle = () => page.waitForFunction(() => !document.querySelector('.study-spot [role=status]') && !document.querySelector('.study-results .warn') && !!document.querySelector('.st-grid'), null, { timeout: 120000 });
  const state = async (tag) => console.log(tag, JSON.stringify({
    event: await page.locator('.study-spot p.muted').first().textContent().then((t) => t.match(/PKO|KO|Freezeout|Re-entry/i)?.[0]),
    uniformRadio: await page.getByRole('radio', { name: /Mọi người cùng stack/ }).isChecked(),
    seatRadio: await page.getByRole('radio', { name: /Stack từng ghế/ }).isChecked(),
    pkoBox: await page.getByRole('checkbox', { name: /Tính bounty/ }).isChecked(),
    title: (await page.locator('h3.st-title').textContent()).trim(),
  }));
  await page.locator('nav button', { hasText: 'Study' }).click();
  await idle();
  await state('fresh (PKO default):');
  await settings(async (d) => { await field(d, 'Stack từng ghế').fill('8, 30, 12, 6, 15, 10'); });
  await page.getByRole('radio', { name: /Stack từng ghế/ }).check();
  await idle();
  await state('per-seat selected:');
  await settings(async (d) => { await field(d, 'Stack từng ghế').fill(''); });
  await idle();
  await state('stacks cleared:');
  await page.getByRole('checkbox', { name: /Tính bounty/ }).uncheck();
  await idle();
  await state('after uncheck:');
  await page.getByRole('checkbox', { name: /Tính bounty/ }).check();
  await idle();
  await state('after re-check:');
  console.log('pageerrors', errs);
  await b.close();
})();
