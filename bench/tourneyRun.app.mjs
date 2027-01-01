// T-7 tournament run mode in the browser (production build, headless Chromium): view switch with the TourneyRun chunk
// cold, start → first interactive hand, and per user step (answer / Ván tiếp) the wait until the next interactive state,
// the worker 'run' requests in between (prefetch check) and main-thread long tasks (TBT).
// Needs a build in bench/results/dist (npm run bench builds it). Run: node bench/tourneyRun.app.mjs
// Output: bench/results/tourneyRunApp.json (read by bench/check.mjs). Port 4176 (perf agent).
// RUN_APP_CASES=ft.chipEV,nearBubble.auto runs only those cases. RUN_APP_STEPS=<n> user steps per case (default 12), RUN_APP_THINK / RUN_APP_READ = ms before answering / Space (1500 / 3000).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRecorder, median } from './common.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4176;
const BASE = `http://localhost:${PORT}/`;
const STEPS = Number(process.env.RUN_APP_STEPS ?? 12);
const THINK = Number(process.env.RUN_APP_THINK ?? 1500);
const READ = Number(process.env.RUN_APP_READ ?? 3000);
const { results, record } = createRecorder();
const pct = (xs, q) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];

// RUN_APP_DIST=<dir> benchmarks another build (A/B of a prototype); RUN_APP_OUT=<name> writes bench/results/<name>.json instead.
const DIST = process.env.RUN_APP_DIST ?? 'bench/results/dist';
const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort', '--bypass-lock', '--outDir', DIST], { cwd: ROOT, stdio: 'ignore' });
for (let i = 0; ; i++) {
  try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
  if (i > 100) throw new Error('preview server did not start');
  await new Promise((r) => setTimeout(r, 200));
}

// Counts the worker's 'run' requests and their replies (timestamps) and the long tasks.
const INIT = (seed) => {
  // Seeded Math.random: the run's seed (startRun) and so its cards are the same in every build (paired A/B).
  let r = seed >>> 0;
  Math.random = () => { r = (r + 0x6d2b79f5) >>> 0; let t = r; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  window.__runReq = [];
  window.__runRep = [];
  window.__long = [];
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (msg, ...rest) {
    if (msg && msg.kind === 'run') {
      window.__runReq.push({ id: msg.id, t: performance.now() });
      if (!this.__t7) {
        this.__t7 = true;
        this.addEventListener('message', (e) => { if (e.data && 'id' in e.data && ('result' in e.data || 'error' in e.data)) window.__runRep.push({ id: e.data.id, t: performance.now() }); });
      }
    }
    return post.call(this, msg, ...rest);
  };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true });
};

const STATE = `(() => {
  if (document.querySelector('.tr-finish')) return 'finish';
  if (document.querySelector('.dr-actions button:not([disabled])') && !document.querySelector('.dr-feedback')) return 'ask';
  const next = [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Ván tiếp'));
  if (next && !next.disabled) return 'result';
  return null;
})()`;

async function runCase(id, setup, budgetMs, seed) {
  if (process.env.RUN_APP_CASES && !process.env.RUN_APP_CASES.split(',').includes(id)) return;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(INIT, seed);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);
  // UX-3: the run is the view "Chơi cả giải" of the section "Chơi"; the view switch is timed from the section bar.
  await page.locator('.main-nav button', { hasText: 'Chơi' }).click();
  await page.locator('.section-nav').getByRole('button', { name: 'Đấu bot', exact: true }).click();
  await page.locator('.section-nav').getByRole('button', { name: 'Chơi cả giải', exact: true }).waitFor();
  let t = Date.now();
  await page.locator('.section-nav').getByRole('button', { name: 'Chơi cả giải', exact: true }).click();
  await page.getByRole('button', { name: 'Bắt đầu giải' }).waitFor();
  const viewMs = Date.now() - t;
  await setup(page);
  t = Date.now();
  await page.getByRole('button', { name: 'Bắt đầu giải' }).click();
  await page.waitForFunction(STATE, null, { timeout: budgetMs * 4 });
  const firstMs = Date.now() - t;
  const firstReq = await page.evaluate(() => window.__runReq.length);
  const waits = [], reqs = [], kinds = [];
  const t0 = await page.evaluate(() => performance.now());
  const deadline = Date.now() + 6 * 60 * 1000;
  for (let i = 0; i < STEPS && Date.now() < deadline; i++) {
    const s = await page.evaluate(STATE);
    if (s === 'finish') break;
    if (s === 'ask') {
      await page.waitForTimeout(THINK);
      await page.keyboard.press('f');
      await page.locator('.tr-result').waitFor({ timeout: 10000 }); // graded or not
    }
    // Reading the result; the next hand should be solving now (prefetch).
    await page.waitForTimeout(READ);
    if ((await page.evaluate(STATE)) === 'finish') break;
    const before = await page.evaluate(() => window.__runReq.length);
    t = Date.now();
    await page.keyboard.press('Space');
    await page.waitForFunction(`(${STATE}) === 'ask' || (${STATE}) === 'finish' || ((${STATE}) === 'result' && !document.querySelector('.dr-feedback'))`, null, { timeout: budgetMs * 10 });
    waits.push(Date.now() - t);
    reqs.push((await page.evaluate(() => window.__runReq.length)) - before);
    kinds.push(await page.evaluate(STATE));
  }
  const t1 = await page.evaluate(() => performance.now());
  const { long, nReq, sizeKB } = await page.evaluate(() => ({ long: window.__long, nReq: window.__runReq.length, sizeKB: (localStorage.getItem('gto.tourneyRun') || '').length / 1024 }));
  const tbt = long.filter((x) => x.t >= t0 && x.t <= t1).reduce((a, x) => a + Math.max(0, x.d - 50), 0);
  const head = await page.locator('.tr-run-head').textContent();
  await browser.close();
  const note = `${waits.length} steps (think ${THINK} ms, read ${READ} ms); waits ${waits.join('/')} ms; extra 'run' requests after Space ${reqs.join('/')} (0 = the prefetched hand was asked / shown); next states ${kinds.join(',')}; ${nReq} requests in total; first hand after ${firstReq} request(s); stored run ${sizeKB.toFixed(1)} KB; ${head.replace(/\s+/g, ' ').trim()}${errors.length ? `; ERRORS: ${errors.slice(0, 3).join(' | ')}` : ''}`;
  console.log(id, `view ${viewMs} ms, first ${firstMs} ms;`, note);
  record({ id: `app.run.${id}.view`, value: viewMs, unit: 'ms', better: 'lower', note: 'Chơi cả giải click → setup (TourneyRun chunk cold)' });
  record({ id: `app.run.${id}.first`, value: firstMs, unit: 'ms', better: 'lower', note: `Bắt đầu giải → first interactive hand (${firstReq} solve(s))` });
  if (waits.length) {
    record({ id: `app.run.${id}.next.p50`, value: median(waits), unit: 'ms', better: 'lower', note });
    record({ id: `app.run.${id}.next.p90`, value: pct(waits, 0.9), unit: 'ms', better: 'lower', note: 'Space → next interactive hand after reading the result' });
    record({ id: `app.run.${id}.next.max`, value: Math.max(...waits), unit: 'ms', better: 'lower', note: 'slowest step' });
  }
  record({ id: `app.run.${id}.tbt`, value: tbt, unit: 'ms', better: 'lower', note: 'total blocking time over the played steps (main thread)' });
  record({ id: `app.run.${id}.errors`, value: errors.length, unit: 'load', better: 'lower', note: errors.slice(0, 3).join(' | ') || 'no console / page errors' });
}

try {
  await runCase('ft.chipEV', async (p) => {
    await p.locator('.tr-run-config select').first().selectOption('finalTable');
    await p.getByLabel('Luôn chipEV (nhanh)').check();
  }, 3000, 777);
  await runCase('nearBubble.auto', async (p) => {
    await p.locator('.tr-run-config select').first().selectOption('nearBubble');
    await p.getByLabel(/Tự động/).check();
  }, 8000, 12345);
} finally {
  server.kill();
}
mkdirSync(join(ROOT, 'bench/results'), { recursive: true });
writeFileSync(join(ROOT, `bench/results/${process.env.RUN_APP_OUT ?? 'tourneyRunApp'}.json`), JSON.stringify(results, null, 2));
