// DRILL-1 perf review probe (performance-engineer): helper-pool effect per forced navigator.hardwareConcurrency
// (2 = no helper, 4 = 2 helpers, 8 = 3 helpers; this container has 4 vCPU, so '8' measures oversubscription, not an
// 8-core device). Per core count, interleaved rounds of fresh contexts: Study chipEV <-> ICM comparison (full ICM solve,
// pool), Bắt đầu drill -> first hand with the U-9 bubble config, and the satellite case at the 1 s cadence (12 hands).
// Usage: node qa/scripts/drill1-perf-cores.cjs [baseUrl] [rounds]   (expects a preview of the build, e.g. port 4176)
const { chromium } = require('playwright');
const { loadavg } = require('node:os');
const BASE = process.argv[2] || 'http://localhost:4176/';
const ROUNDS = +(process.argv[3] || 2);
const CORES = [2, 4, 8];
const spotShown = (p) => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 180000 });
const now = (p) => p.evaluate(() => performance.now());

(async () => {
  const browser = await chromium.launch();
  const res = Object.fromEntries(CORES.map((c) => [c, { study: [], first: [], satP90: [], satMax: [], helpers: [] }]));
  const ctxFor = async (cores) => {
    const ctx = await browser.newContext();
    await ctx.addInitScript((c) => Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => c }), cores);
    const p = await ctx.newPage();
    const workers = [];
    p.on('worker', (w) => workers.push(w.url()));
    p.on('pageerror', (e) => console.warn('page error', e.message));
    await p.goto(BASE);
    await p.locator('nav button', { hasText: 'Trainer' }).first().waitFor();
    return { ctx, p, workers };
  };
  for (let r = 0; r < ROUNDS; r++) {
    for (const cores of CORES) {
      const R = res[cores];
      { // Study comparison
        const { ctx, p, workers } = await ctxFor(cores);
        await p.locator('nav button', { hasText: 'Study' }).click();
        await p.waitForSelector('.st-grid', { timeout: 120000 });
        const t = await now(p);
        await p.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
        await p.waitForSelector('.st-diff', { timeout: 120000 });
        await p.waitForFunction(() => !document.querySelector('.study-spot [role=status]'));
        R.study.push((await now(p)) - t);
        R.helpers.push(workers.filter((u) => /icmWorker/.test(u)).length);
        await ctx.close();
      }
      { // U-9 first hand
        const { ctx, p } = await ctxFor(cores);
        await p.getByLabel('Độ khó').selectOption('custom');
        if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
        await p.getByLabel('Giai đoạn').selectOption('bubble');
        await p.getByLabel('Mô hình EV').selectOption('icm');
        await p.getByLabel('Số ghế').selectOption('8');
        await p.locator('.dr-config label', { hasText: 'Stack ngẫu nhiên từng ghế' }).locator('input').check();
        await p.getByLabel('Stack nhỏ nhất').fill('5');
        await p.getByLabel('Stack lớn nhất').fill('20');
        for (const n of ['Open shove', 'Gặp shove']) {
          const box = p.locator('.dr-config label', { hasText: n }).locator('input');
          if (!(await box.isChecked())) await box.check();
        }
        const t = await now(p);
        await p.locator('.dr-start').click();
        await spotShown(p);
        R.first.push((await now(p)) - t);
        await ctx.close();
      }
      { // satellite at 1 s cadence
        const { ctx, p } = await ctxFor(cores);
        await p.locator('button.settings-btn').click();
        const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
        const fld = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
        await fld('Loại giải').selectOption('satellite');
        await fld('Số người chơi').selectOption('100');
        await fld('Giai đoạn').selectOption('bubble');
        await d.getByRole('button', { name: 'Lưu', exact: true }).click();
        await d.waitFor({ state: 'detached' });
        await p.getByLabel('Độ khó').selectOption('custom');
        if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
        await p.getByLabel('Mô hình EV').selectOption('icm');
        await p.locator('.dr-start').click();
        await spotShown(p);
        const waits = [];
        for (let i = 0; i < 12; i++) {
          await p.waitForTimeout(1000);
          await p.locator('body').click({ position: { x: 5, y: 5 } });
          await p.keyboard.press('KeyF');
          await p.waitForSelector('.dr-feedback');
          const ti = await now(p);
          await p.keyboard.press('Space');
          await spotShown(p);
          waits.push((await now(p)) - ti);
        }
        waits.sort((a, b) => a - b);
        R.satP90.push(waits[Math.ceil(0.9 * waits.length) - 1]);
        R.satMax.push(waits[waits.length - 1]);
        await ctx.close();
      }
      console.log(`round ${r} cores ${cores}: study ${R.study.at(-1).toFixed(0)} ms (helpers ${R.helpers.at(-1)}), U-9 first ${R.first.at(-1).toFixed(0)} ms, satellite p90 ${R.satP90.at(-1).toFixed(0)} / max ${R.satMax.at(-1).toFixed(0)} ms, load ${loadavg()[0].toFixed(2)}`);
    }
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  for (const c of CORES) {
    const R = res[c];
    console.log(`cores ${c}: study median ${med(R.study).toFixed(0)} ms, U-9 first median ${med(R.first).toFixed(0)} ms, satellite p90 median ${med(R.satP90).toFixed(0)} ms (max ${Math.max(...R.satMax).toFixed(0)})`);
  }
  await browser.close();
})();
