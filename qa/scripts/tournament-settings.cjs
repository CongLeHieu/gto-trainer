// B-1 browser check: settings drawer, validation messages, localStorage persistence, other tabs still load.
// Usage: node qa/scripts/tournament-settings.cjs [baseUrl]  (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
let failed = 0;
const rec = (name, pass, detail = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const btn = page.locator('button.settings-btn');
  rec('header button shows default GG · 8-max · PKO', /GGPoker · 8-max · PKO · 1,000/.test(await btn.textContent()), await btn.textContent());

  await btn.click();
  const drawer = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  rec('drawer opens', await drawer.isVisible());
  const preview = await drawer.locator('.payout-preview').textContent();
  rec('payout preview 150 places, min-cash 1.80x', /150 giải/.test(preview) && /1\.80× buy-in/.test(preview), preview);

  // Validation: negative bounty -> Vietnamese error, Save disabled
  const bounty = drawer.getByLabel('Bounty (% buy-in)');
  await bounty.fill('-10');
  rec('negative bounty shows Vietnamese error', await drawer.getByText('Tỉ lệ bounty phải ≥ 0').isVisible());
  rec('save disabled while invalid', await drawer.getByRole('button', { name: 'Lưu' }).isDisabled());
  await bounty.fill('50');

  // Stacks vs table size
  await drawer.getByLabel('Số ghế mỗi bàn').selectOption('6');
  await drawer.getByLabel(/Stack từng ghế/).fill('10, 20, 30, 40, 50, 60, 70');
  rec('too many stacks for 6-max is rejected', await drawer.getByText('Số stack (7) nhiều hơn số ghế của bàn (6)').isVisible());
  await drawer.getByLabel(/Stack từng ghế/).fill('10, 20, 30');

  // Site preset + satellite + custom paste
  await drawer.getByLabel('Site preset').selectOption('stars');
  rec('PokerStars preset applies 9-max', (await drawer.getByLabel('Số ghế mỗi bàn').inputValue()) === '9');
  await drawer.getByLabel('Loại giải').selectOption('satellite');
  rec('satellite switches payouts to seats', (await drawer.getByLabel('Trả thưởng').inputValue()) === 'satellite' && (await drawer.getByLabel('Số ghế (seat)').inputValue()) === '100');
  await drawer.getByLabel('Loại giải').selectOption('freezeout');
  await drawer.getByLabel('Trả thưởng').selectOption('custom');
  await drawer.getByLabel(/Dán bảng trả thưởng/).fill('1. 50%\n2. 30%\n3. 20%');
  rec('custom paste parsed', await drawer.getByText('Đọc như phần trăm — 3 giải').isVisible());
  await drawer.getByRole('button', { name: 'Lưu' }).click();
  rec('drawer closes on save', !(await drawer.isVisible()));
  rec('header updated', /PokerStars · 9-max · Freezeout/.test(await btn.textContent()), await btn.textContent());

  await page.reload();
  rec('settings persist after reload', /PokerStars · 9-max · Freezeout/.test(await btn.textContent()), await btn.textContent());
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('gto.tournamentSettings:anon')));
  rec('localStorage holds custom payouts', JSON.stringify(stored.settings.payouts) === '[0.5,0.3,0.2]', JSON.stringify(stored.settings.payouts));

  // Corrupt storage falls back to defaults
  await page.evaluate(() => localStorage.setItem('gto.tournamentSettings:anon', '{"v":1,"settings":{"payouts":[2]}}'));
  await page.reload();
  rec('invalid stored settings fall back to default', /GGPoker · 8-max · PKO/.test(await btn.textContent()));

  // Escape closes, other tabs still load
  await btn.click();
  await page.keyboard.press('Escape');
  rec('Escape closes drawer', !(await drawer.isVisible()));
  for (const t of ['Trainer', 'Ranges', 'Equity', 'Push/Fold 8–9 người']) {
    await page.locator('nav button', { hasText: t }).first().click();
    rec(`tab ${t} renders`, (await page.locator('main').innerText()).trim().length > 0);
  }
  rec('no console errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
