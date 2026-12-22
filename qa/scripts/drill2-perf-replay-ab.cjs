// DRILL-2 perf F-1: "Drill lại" first replay hand on two builds, interleaved. U-9 config (Tự chọn, bubble, ICM, 8-max,
// 1,000 runners, Stack thực tế, 5–20bb, open + call); answer play (S / C: shove / call) to 12 hands at a 1 s cadence, open
// "Báo cáo phiên", press "Drill lại N lỗi này" → first replay hand shown; then the next replay hands at 1 s (waits).
// Usage: node qa/scripts/drill2-perf-replay-ab.cjs <urlA> <urlB> <pairs>
const { chromium } = require('playwright');
const os = require('os');
const [A, B, N = '3'] = process.argv.slice(2);
async function once(browser, base) {
  const c = await browser.newContext();
  const p = await c.newPage();
  p.on('pageerror', (e) => console.warn('pageerror', e.message));
  await p.goto(base);
  await p.locator('nav button', { hasText: 'Trainer' }).first().waitFor();
  await p.getByLabel('Độ khó').selectOption('custom');
  if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
  await p.getByLabel('Giai đoạn').selectOption('bubble');
  await p.getByLabel('Mô hình EV').selectOption('icm');
  await p.getByLabel('Số ghế').selectOption('8');
  await p.locator('.dr-config label', { hasText: 'Stack thực tế' }).locator('input').check();
  await p.getByLabel('Stack nhỏ nhất').fill('5');
  await p.getByLabel('Stack lớn nhất').fill('20');
  for (const n of ['Open shove', 'Gặp shove']) {
    const box = p.locator('.dr-config label', { hasText: n }).locator('input');
    if (!(await box.isChecked())) await box.check();
  }
  const shown = () => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
  const now = () => p.evaluate(() => performance.now());
  await p.locator('.dr-start').click();
  await shown();
  const answer = async () => {
    await p.waitForTimeout(1000);
    await p.locator('body').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('KeyS');
    if (!(await p.locator('.dr-feedback').count())) await p.keyboard.press('KeyC');
    await p.waitForSelector('.dr-feedback');
  };
  for (let i = 0; i < 12; i++) {
    await answer();
    if (i < 11) { await p.keyboard.press('Space'); await shown(); }
  }
  await p.getByRole('button', { name: 'Báo cáo phiên' }).click();
  const btn = p.getByRole('button', { name: /^Drill lại \d+ lỗi này$/ });
  await btn.waitFor({ timeout: 30000 });
  const label = await btn.textContent();
  if (await btn.isDisabled()) { await c.close(); return { label, skipped: true }; }
  const t0 = await now();
  await btn.click();
  await shown();
  const first = Math.round((await now()) - t0);
  const waits = [];
  for (let i = 0; i < 4; i++) {
    await answer();
    const ti = await now();
    await p.keyboard.press('Space');
    try { await p.waitForFunction(() => (document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]')) || /Drill lại (xong|dừng)/.test(document.body.textContent), null, { timeout: 120000 }); } catch { break; }
    if (await p.evaluate(() => /Drill lại (xong|dừng)/.test(document.body.textContent))) break;
    waits.push(Math.round((await now()) - ti));
  }
  await c.close();
  return { label, first, waits };
}
(async () => {
  const browser = await chromium.launch();
  for (let i = 0; i < +N; i++) {
    for (const [tag, u] of [['A', A], ['B', B]]) {
      const l = os.loadavg()[0].toFixed(2);
      console.log(tag, JSON.stringify(await once(browser, u)), 'load', l);
    }
  }
  await browser.close();
})();
