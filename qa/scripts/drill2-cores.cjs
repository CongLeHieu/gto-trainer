// DRILL-2 Part A AC 5: with navigator.hardwareConcurrency = 2, Huỷ during the first Cấp 1 solve constructs no new Worker,
// and Thử lại / Tiếp then shows a hand (no ICM helper: icmPoolSize(2) = 0, unit-tested). Usage:
// node qa/scripts/drill2-cores.cjs [baseUrl]   (expects `npx vite preview --port 4173`)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
(async () => {
  const browser = await chromium.launch();
  const c = await browser.newContext();
  await c.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 });
    const W = window.Worker;
    window.__workers = 0;
    window.Worker = class extends W { constructor(...a) { super(...a); window.__workers++; } };
  });
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE);
  await p.locator('.dr-start').waitFor();
  await p.locator('.dr-start').click();
  await p.getByRole('button', { name: 'Huỷ', exact: true }).click({ timeout: 10000 });
  const w0 = await p.evaluate(() => window.__workers);
  await p.getByRole('button', { name: 'Thử lại' }).click();
  await p.waitForFunction(() => document.querySelector('.dr-spot .hand .card') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
  const w1 = await p.evaluate(() => window.__workers);
  const cores = await p.evaluate(() => navigator.hardwareConcurrency);
  const ok = cores === 2 && w1 === w0 && errors.length === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  2 cores: Huỷ during the first Cấp 1 solve, Thử lại shows a hand, Workers ${w0} → ${w1}${errors.length ? `; errors: ${errors.join(' | ')}` : ''}`);
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
