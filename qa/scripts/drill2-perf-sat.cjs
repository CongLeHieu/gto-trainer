// DRILL-2 perf: satellite bubble drill (100 players, custom ICM) first hand + 6 next hands at 3 s, on two builds
// interleaved. Usage: node qa/scripts/drill2-perf-sat.cjs <urlA> <urlB> <pairs>. Prints per-run times and, on a stall,
// the status text and the worker count.
const { chromium } = require('playwright');
const [A, B, N = '3'] = process.argv.slice(2);
async function once(browser, base) {
  const c = await browser.newContext();
  await c.addInitScript(() => { const W = window.Worker; window.__workers = 0; window.Worker = class extends W { constructor(...a) { super(...a); window.__workers++; } }; });
  const sp = await c.newPage();
  const errs = [];
  sp.on('pageerror', (e) => errs.push(e.message));
  sp.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await sp.goto(base);
  await sp.locator('button.settings-btn').click();
  const d = sp.getByRole('dialog', { name: 'Thiết lập giải đấu' });
  const fld = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
  await d.getByRole('button', { name: 'Lưu', exact: true }).waitFor();
  await fld('Loại giải').selectOption('satellite');
  await fld('Số người chơi').selectOption('100');
  await fld('Giai đoạn').selectOption('bubble');
  await d.getByRole('button', { name: 'Lưu', exact: true }).click();
  await d.waitFor({ state: 'detached' });
  await sp.locator('nav button', { hasText: 'Trainer' }).click();
  await sp.getByLabel('Độ khó').selectOption('custom');
  if (!(await sp.locator('.dr-config').evaluate((el) => el.open))) await sp.locator('.dr-config summary').click();
  await sp.getByLabel('Mô hình EV').selectOption('icm');
  const ready = () => sp.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 60000 });
  const now = () => sp.evaluate(() => performance.now());
  const out = { first: NaN, next: [], stall: null };
  try {
    const t0 = await now();
    await sp.locator('.dr-start').click();
    await ready();
    out.first = (await now()) - t0;
    for (let i = 0; i < 6; i++) {
      await sp.locator('body').click({ position: { x: 5, y: 5 } });
      await sp.keyboard.press('KeyF');
      await sp.waitForSelector('.dr-feedback');
      await sp.waitForTimeout(3000);
      const ti = await now();
      await sp.keyboard.press('Space');
      await ready();
      out.next.push(Math.round((await now()) - ti));
    }
  } catch (e) {
    out.stall = await sp.evaluate(() => ({ status: [...document.querySelectorAll('[role=status]')].map((s) => s.textContent.trim()).join(' | '), spot: !!document.querySelector('.dr-spot'), fb: !!document.querySelector('.dr-feedback'), workers: window.__workers }));
  }
  out.errs = errs;
  await c.close();
  return out;
}
(async () => {
  const browser = await chromium.launch();
  for (let i = 0; i < +N; i++) {
    for (const [tag, u] of [['A', A], ['B', B]]) {
      const r = await once(browser, u);
      console.log(tag, JSON.stringify({ first: Math.round(r.first), next: r.next, stall: r.stall, errs: r.errs.slice(0, 3) }), require('os').loadavg()[0].toFixed(2));
    }
  }
  await browser.close();
})();
