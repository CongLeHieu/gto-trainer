// DRILL-2 perf: the U-9 1 s cadence (app.drill.next.<case>.1s) on two builds, interleaved.
// Usage: node qa/scripts/drill2-perf-cadence-ab.cjs <urlA> <urlB> <pairs> <field|icm|mid>
const { chromium } = require('playwright');
const os = require('os');
const [A, B, N = '3', which = 'field'] = process.argv.slice(2);
const STACKS = { field: 'Stack thực tế', icm: 'Stack ngẫu nhiên từng ghế', mid: null };
async function once(browser, base) {
  const c = await browser.newContext();
  const p = await c.newPage();
  await p.goto(base);
  await p.locator('nav button', { hasText: 'Trainer' }).first().waitFor();
  const stacks = STACKS[which];
  if (stacks) {
    await p.getByLabel('Độ khó').selectOption('custom');
    if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
    await p.getByLabel('Giai đoạn').selectOption('bubble');
    await p.getByLabel('Mô hình EV').selectOption('icm');
    await p.getByLabel('Số ghế').selectOption('8');
    await p.locator('.dr-config label', { hasText: stacks }).locator('input').check();
    await p.getByLabel('Stack nhỏ nhất').fill('5');
    await p.getByLabel('Stack lớn nhất').fill('20');
    for (const n of ['Open shove', 'Gặp shove']) {
      const box = p.locator('.dr-config label', { hasText: n }).locator('input');
      if (!(await box.isChecked())) await box.check();
    }
  }
  const shown = () => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
  const now = () => p.evaluate(() => performance.now());
  const t0 = await now();
  await p.locator('.dr-start').click();
  await shown();
  const first = (await now()) - t0;
  const waits = [];
  for (let i = 0; i < 24; i++) {
    await p.waitForTimeout(1000);
    await p.locator('body').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('KeyF');
    await p.waitForSelector('.dr-feedback');
    const ti = await now();
    await p.keyboard.press('Space');
    await shown();
    waits.push(Math.round((await now()) - ti));
  }
  await c.close();
  const s = [...waits].sort((a, b) => a - b);
  return { first: Math.round(first), p90: s[21], max: s[23], over500: s.filter((w) => w > 500).length };
}
(async () => {
  const browser = await chromium.launch();
  for (let i = 0; i < +N; i++) {
    for (const [tag, u] of [['A', A], ['B', B]]) {
      const l = os.loadavg()[0].toFixed(2);
      console.log(tag, which, JSON.stringify(await once(browser, u)), 'load', l);
    }
  }
  await browser.close();
})();
