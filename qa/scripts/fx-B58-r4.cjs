// fixer B-58 (R-4): the "Bàn của tôi" chunk fails to load (route aborted), the error shows in the panel's LazySlot (in
// Cấu hình) with "Thử lại"; after the network is back, Thử lại loads it and table mode works (summary, start enabled,
// a table spot). (B-58 simplify: the hand-rolled loader and its error line near Bắt đầu were replaced by the LazySlot.)
// Usage: node qa/scripts/fx-B58-r4.cjs [baseUrl]
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4177/';
const results = [];
const rec = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + String(detail).slice(0, 300) : ''}`); };
const field = (d, label) => d.locator('label.field', { hasText: label }).locator('input, select, textarea').first();
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let block = true;
  await page.route(/\/assets\/DrillTable-[\w-]+\.js$/, (r) => (block ? r.abort() : r.continue()));
  await page.goto(BASE);
  await page.waitForSelector('.dr-start');
  // Per-seat stacks: the drill defaults to "Bàn của tôi" and loads the (blocked) chunk.
  await page.locator('button.settings-btn').click();
  const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  await d.getByRole('button', { name: /^Mặc định/ }).click();
  await field(d, 'Giai đoạn').selectOption('finalTable');
  await field(d, 'Stack từng ghế').fill('45, 12, 28, 8, 60, 19, 33, 15');
  await field(d, 'Ghế của bạn').fill('4');
  await field(d, 'Ghế button').fill('2');
  await d.getByRole('button', { name: 'Lưu' }).click();
  await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
  await page.locator('.dr-config summary').click();
  const errLine = page.locator('.dr-config [role=alert]', { hasText: 'Không tải được phần này' });
  await errLine.waitFor({ timeout: 15000 }).catch(() => {});
  rec('load failure: error shown in Cấu hình with Thử lại', await errLine.count() === 1 && await errLine.getByRole('button', { name: 'Thử lại' }).count() === 1, await errLine.textContent().catch(() => 'none'));
  rec('load failure: start disabled', await page.locator('.dr-start').isDisabled());
  block = false;
  await errLine.getByRole('button', { name: 'Thử lại' }).click();
  await page.waitForFunction(() => /tình huống/.test(document.querySelector('.dr-config summary')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
  const sum = await page.locator('.dr-config summary').textContent();
  rec('after Thử lại: plan summary, error gone, start enabled', /Bàn của tôi · .* tình huống/.test(sum) && await errLine.count() === 0 && !(await page.locator('.dr-start').isDisabled()), sum);
  await page.locator('.dr-start').click();
  await page.waitForSelector('.dr-spot .dr-seatno', { timeout: 60000 }).catch(() => {});
  rec('table spot dealt (ghế N labels)', await page.locator('.dr-spot .dr-seatno').count() === 8);
  rec('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
  process.exit(results.every(Boolean) ? 0 : 1);
})();
