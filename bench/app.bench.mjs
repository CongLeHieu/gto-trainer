// App benchmarks: production bundle size per chunk (raw + gzip), first load / per-tab time-to-interactive
// and main-thread blocking (Playwright + Performance API), worker start-up, cold push/fold solve, and
// the B-1 settings drawer under a 100k-entry field. Builds into bench/results/dist (never touches the shared dist/ that other QA agents may be serving).
// Run via `npm run bench` (builds first), or: npx vite build --outDir bench/results/dist && node bench/app.bench.mjs
// Output: bench/results/app.json (consumed by bench/check.mjs).
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRecorder, median } from './common.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4176;
const BASE = `http://localhost:${PORT}/`;
const RUNS = 3;
const { results, record } = createRecorder();

// --- Bundle sizes per chunk (hash stripped from the id so runs are comparable) ------------------
const OUT_DIR = 'bench/results/dist';
const assets = join(ROOT, OUT_DIR, 'assets');
// Rollup can emit several chunks with the same name (B-3: icm.ts is split into a main-thread chunk with the field
// helpers and the worker's full icm chunk). Same-name chunks are ordered by size: the biggest keeps the plain id,
// the others get `.2`, `.3`... (e.g. bundle.icm.2.js) so ids stay unique and comparable between runs.
const byName = new Map();
for (const f of readdirSync(assets).sort()) {
  const name = f.replace(/-[A-Za-z0-9_-]{8}(\.\w+)$/, '$1');
  if (!byName.has(name)) byName.set(name, []);
  byName.get(name).push(f);
}
const chunkFiles = [...byName].flatMap(([name, fs]) => fs
  .sort((a, b) => statSync(join(assets, b)).size - statSync(join(assets, a)).size)
  .map((f, i) => [f, i ? name.replace(/(\.\w+)$/, `.${i + 1}$1`) : name]));
for (const [f, name] of chunkFiles) {
  const buf = readFileSync(join(assets, f));
  record({ id: `bundle.${name}.raw`, value: statSync(join(assets, f)).size / 1024, unit: 'KB', better: 'lower' });
  record({ id: `bundle.${name}.gzip`, value: gzipSync(buf).length / 1024, unit: 'KB', better: 'lower' });
}
const workerAsset = readdirSync(assets).find((f) => /^worker-.*\.js$/.test(f));

// --- Browser metrics ----------------------------------------------------------------------------
const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort', '--outDir', OUT_DIR], { cwd: ROOT, stdio: 'pipe' });
const stop = () => server.kill('SIGTERM');
process.on('exit', stop);

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`vite preview did not start on ${PORT}`);
}

// Installed before any page script: collects long tasks (>50 ms) for total blocking time.
const INIT = () => {
  window.__lt = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ start: e.startTime, dur: e.duration }); })
    .observe({ type: 'longtask', buffered: true });
};
const tbtSince = (page, t0) => page.evaluate((t) => window.__lt.filter((e) => e.start >= t).reduce((a, e) => a + Math.max(0, e.dur - 50), 0), t0);

const PF_TAB = 'Push/Fold 8–9 người';
const TABS = ['Trainer', 'Ranges', 'Equity', PF_TAB, 'ICM'];
/** Budget id per tab (the push/fold tab keeps its pre-B-3 id). */
const tabId = (t) => (t === PF_TAB ? 'PushFoldSolver' : t.replace(/[^A-Za-z]/g, ''));

async function main() {
  await waitForServer();
  const browser = await chromium.launch();
  const coldLoad = [], coldTbt = [], tabTti = Object.fromEntries(TABS.map((t) => [t, []])), tabTbt = Object.fromEntries(TABS.map((t) => [t, []]));
  const workerStart = [], solveCold = [], multiCold = [], sliderTbt = [], icmSolveBig = [], drawerOpen = [], keyTbt = [], bigLoad = [], icmBig = [], icmBigTbt = [];
  let bigStorageKB = 0;

  for (let run = 0; run < RUNS; run++) {
    const ctx = await browser.newContext();
    await ctx.addInitScript(INIT);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // First load: navigation start → header button rendered (React mounted + settings read).
    await page.goto(BASE);
    await page.locator('button.settings-btn').waitFor();
    coldLoad.push(await page.evaluate(() => performance.now()));
    await page.waitForTimeout(300);
    coldTbt.push(await tbtSince(page, 0));

    // Per tab: click → tab content visible (nav button active + main has content), TBT during the switch.
    for (const tab of TABS) {
      const t0 = await page.evaluate(() => performance.now());
      await page.locator('nav button', { hasText: tab }).click();
      await page.waitForFunction((t) => document.querySelector('nav button.active')?.textContent === t && document.querySelector('main')?.children.length > 0, tab);
      tabTti[tab].push((await page.evaluate(() => performance.now())) - t0);
      await page.waitForTimeout(200);
      tabTbt[tab].push(await tbtSince(page, t0));
    }

    // Worker start-up: new module worker → first reply to a 1-sample equity request.
    workerStart.push(await page.evaluate(async (url) => {
      const t = performance.now();
      const w = new Worker(url, { type: 'module' });
      await new Promise((res, rej) => {
        w.onmessage = res; w.onerror = rej;
        w.postMessage({ id: 1, kind: 'equity', players: [{ cards: [48, 45] }, { cards: [0, 5] }], board: [], dead: [], samples: 1 });
      });
      w.terminate();
      return performance.now() - t;
    }, `/assets/${workerAsset}`));

    // Cold heads-up push/fold solve from the UI (matrix chunk fetch + load + 5000 FP iterations), 10bb default.
    await page.locator('nav button', { hasText: PF_TAB }).click();
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    const t1 = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.getByText(/SB shove/).waitFor({ timeout: 30000 });
    solveCold.push((await page.evaluate(() => performance.now())) - t1);

    // B-3 multiway solve from the UI (default settings: 8-max, BB ante, PKO, 10bb; pushfoldMulti chunk cold).
    await page.getByRole('button', { name: /Nhiều người/ }).click();
    const t1m = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.locator('.pf-summary').waitFor({ timeout: 30000 });
    multiCold.push((await page.evaluate(() => performance.now())) - t1m);

    // B-1 settings drawer: open time; typing a 100,000 field size (custom) keystroke by keystroke.
    const t2 = await page.evaluate(() => performance.now());
    await page.locator('button.settings-btn').click();
    const drawer = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    await drawer.waitFor();
    drawerOpen.push((await page.evaluate(() => performance.now())) - t2);
    await drawer.getByLabel('Trả thưởng').selectOption('top20');
    await drawer.getByLabel('Số người chơi').selectOption('custom');
    const input = drawer.getByLabel('Nhập số người');
    await input.fill('');
    const t3 = await page.evaluate(() => performance.now());
    await input.pressSequentially('100000');
    await drawer.getByText(/20000 giải/).waitFor();
    keyTbt.push(await tbtSince(page, t3));
    await drawer.getByRole('button', { name: 'Lưu', exact: true }).click();
    bigStorageKB = await page.evaluate(() => (localStorage.getItem('gto.tournamentSettings:anon') || '').length / 1024);

    // Reload with the 100k-field settings in localStorage (readLocal parses + validates on startup).
    await page.reload();
    await page.locator('button.settings-btn').waitFor();
    bigLoad.push(await page.evaluate(() => performance.now()));

    // B-2 ICM tab with the 100k-field settings (cold worker + icm chunk + equity and bubble-factor matrix for the
    // table against 49,992 others, 20,000 paid places): click → heatmap shown, and main-thread blocking meanwhile.
    const t4 = await page.evaluate(() => performance.now());
    await page.locator('nav button', { hasText: 'ICM' }).click();
    await page.locator('.bf-matrix').waitFor({ timeout: 60000 });
    icmBig.push((await page.evaluate(() => performance.now())) - t4);
    icmBigTbt.push(await tbtSince(page, t4));

    // B-3 multiway push/fold, ICM mode with the 100k-field settings: main-thread blocking while the stack slider is
    // moved (each tick rebuilds the solver game: realisticField + solverField + JSON key), then the solve itself.
    await page.locator('nav button', { hasText: PF_TAB }).click();
    await page.getByRole('button', { name: /Nhiều người/ }).click();
    await page.getByLabel('Mô hình EV').selectOption('icm');
    const slider = page.locator('#pf-uniform');
    await slider.focus();
    const t5 = await page.evaluate(() => performance.now());
    for (let i = 0; i < 10; i++) await slider.press('ArrowLeft');
    await page.waitForTimeout(100);
    sliderTbt.push(await tbtSince(page, t5));
    const t6 = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: 'Solve', exact: true }).click();
    await page.locator('.pf-summary', { hasText: 'ICM' }).waitFor({ timeout: 60000 });
    icmSolveBig.push((await page.evaluate(() => performance.now())) - t6);

    if (errors.length) console.warn('page errors:', errors);
    await ctx.close();
  }
  await browser.close();

  record({ id: 'app.firstLoad.tti', value: median(coldLoad), unit: 'ms', better: 'lower', note: 'nav start → header rendered' });
  record({ id: 'app.firstLoad.tbt', value: median(coldTbt), unit: 'ms', better: 'lower' });
  for (const t of TABS) {
    const id = tabId(t);
    record({ id: `app.tab.${id}.tti`, value: median(tabTti[t]), unit: 'ms', better: 'lower', note: 'click → content' });
    record({ id: `app.tab.${id}.tbt`, value: median(tabTbt[t]), unit: 'ms', better: 'lower' });
  }
  record({ id: 'app.worker.startup', value: median(workerStart), unit: 'ms', better: 'lower', note: 'new Worker → first reply' });
  record({ id: 'app.pushfold.coldSolve', value: median(solveCold), unit: 'ms', better: 'lower', note: 'HU 10bb, incl. matrix chunk' });
  record({ id: 'app.pushfoldMulti.coldSolve', value: median(multiCold), unit: 'ms', better: 'lower', note: '8-max PKO 10bb, incl. pushfoldMulti chunk' });
  record({ id: 'app.pushfoldMulti.icm100k.sliderTbt', value: median(sliderTbt), unit: 'ms', better: 'lower', note: 'ICM mode, 100k field: 10 slider ticks' });
  record({ id: 'app.pushfoldMulti.icm100k.solve', value: median(icmSolveBig), unit: 'ms', better: 'lower', note: 'ICM, 100k field top20, uniform stacks, warm matrix' });
  record({ id: 'app.settings.drawerOpen', value: median(drawerOpen), unit: 'ms', better: 'lower' });
  record({ id: 'app.settings.type100k.tbt', value: median(keyTbt), unit: 'ms', better: 'lower', note: '6 keystrokes, top20' });
  record({ id: 'app.settings.storage100k', value: bigStorageKB, unit: 'KB', better: 'lower', note: 'localStorage value' });
  record({ id: 'app.firstLoad.tti.saved100k', value: median(bigLoad), unit: 'ms', better: 'lower', note: 'reload with 100k-field settings saved' });
  record({ id: 'app.icm.result.field100k', value: median(icmBig), unit: 'ms', better: 'lower', note: 'ICM tab click → bubble-factor heatmap, 100k field top20 (cold worker)' });
  record({ id: 'app.icm.result.field100k.tbt', value: median(icmBigTbt), unit: 'ms', better: 'lower' });

  mkdirSync(join(ROOT, 'bench/results'), { recursive: true });
  writeFileSync(join(ROOT, 'bench/results/app.json'), JSON.stringify(results, null, 2));
}

main().then(() => { stop(); process.exit(0); }, (e) => { console.error(e); stop(); process.exit(1); });
