// DRILL-1 Part 2 AC 9 (smoke level): with navigator.hardwareConcurrency forced to 2, the drill (Cấp 1, mid ICM) and the
// Study ICM comparison still work and no ICM helper worker is created (only the interactive worker). With the real
// core count (4 on the QA container) the drill creates its helpers.
// Usage: node qa/scripts/drill1-cores.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
let failed = 0;
const rec = (name, pass, detail = '') => {
  if (!pass) failed++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
};

(async () => {
  const browser = await chromium.launch();
  for (const cores of [2, null]) {
    const ctx = await browser.newContext();
    if (cores) await ctx.addInitScript((c) => Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => c }), cores);
    const page = await ctx.newPage();
    const workers = [];
    page.on('worker', (w) => workers.push(w.url()));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(BASE);
    await page.waitForSelector('nav button');
    const label = cores ? `${cores} cores` : 'real core count';
    await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
    await page.waitForSelector('.dr-spot', { timeout: 120000 });
    const summary = await page.locator('.dr-summary').textContent();
    rec(`${label}: Cấp 1 drill hand (mid, ICM)`, /Giữa giải \(mid\).*ICM \(gần chipEV\)/.test(summary), summary.trim().slice(0, 100));
    const helpers = () => workers.filter((u) => /icmWorker/.test(u)).length;
    if (cores) rec(`${label}: no ICM helper worker`, helpers() === 0, workers.join(', '));
    else rec(`${label}: ICM helper workers created for the mid ICM solve`, helpers() >= 1, workers.join(', '));
    if (cores) {
      // Study: the chipEV ↔ ICM comparison (an ICM solve) still renders.
      await page.locator('nav button', { hasText: 'Study' }).click();
      await page.waitForSelector('.st-grid', { timeout: 120000 });
      await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
      await page.waitForSelector('.st-diff', { timeout: 120000 });
      rec(`${label}: Study ICM comparison renders, still no helper`, helpers() === 0);
    }
    rec(`${label}: no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
