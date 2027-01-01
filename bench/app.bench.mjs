// App benchmarks: production bundle size per chunk (raw + gzip), first load / per-tab time-to-interactive
// and main-thread blocking (Playwright + Performance API), worker start-up, cold push/fold solve, and
// the B-1 settings drawer under a 100k-entry field. Builds into bench/results/dist (never touches the shared dist/ that other QA agents may be serving).
// Run via `npm run bench` (builds first), or: npx vite build --outDir bench/results/dist && node bench/app.bench.mjs
// Output: bench/results/app.json (consumed by bench/check.mjs).
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRecorder, median } from './common.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4176;
const BASE = `http://localhost:${PORT}/`;
// B-58 perf F-8 / P3-1b perf F-6: 5 runs (was 3) so one noisy run cannot move a median.
const RUNS = 5;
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

// --- B-66b (QA B-66 perf F-1): what production ships. Vercel builds with VITE_SUPABASE_* set, which changes the
// index chunk (the account UI code is no longer tree-shaken) and emits the lazy supabase-js chunk (B-66a). Build once
// with dummy env into its own dir and record the index + supabaseClient chunks as `bundle.<name>.prod.*`.
{
  const PROD_DIR = 'bench/results/dist-prod';
  const r = spawnSync(join(ROOT, 'node_modules/.bin/vite'), ['build', '--outDir', PROD_DIR, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: ROOT, stdio: 'inherit',
    env: { ...process.env, VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'dummy' },
  });
  if (r.status !== 0) throw new Error('dummy-env (production-like) build failed');
  const prodAssets = join(ROOT, PROD_DIR, 'assets');
  for (const name of ['index.js', 'supabaseClient.js']) {
    const fs = readdirSync(prodAssets).filter((f) => f.replace(/-[A-Za-z0-9_-]{8}(\.\w+)$/, '$1') === name);
    if (fs.length !== 1) throw new Error(`dist-prod: expected one ${name} chunk, found ${fs.length}`);
    const buf = readFileSync(join(prodAssets, fs[0]));
    const note = 'build with dummy VITE_SUPABASE_* (what Vercel ships)';
    record({ id: `bundle.${name}.prod.raw`, value: buf.length / 1024, unit: 'KB', better: 'lower', note });
    record({ id: `bundle.${name}.prod.gzip`, value: gzipSync(buf).length / 1024, unit: 'KB', better: 'lower', note });
  }
}

// --- B-43 shipped preflop grid (docs/PREFLOP.md §8.7): the 189 static files the CDN serves (gzip -9 as the budget says;
// Vercel's brotli is smaller). Not chunks: they are fetched by the worker per family, one file + ≤ 6 prefetched.
{
  const root = join(ROOT, OUT_DIR, 'preflop');
  const dirs = readdirSync(root);
  if (dirs.length !== 1) throw new Error(`dist/preflop: expected one gridId directory, found ${dirs.join(', ')}`);
  let raw = 0, gz = 0, max = 0;
  const families = new Map(); // (ante, table, open) → gzip sizes of its 7 stacks
  for (const f of readdirSync(join(root, dirs[0]))) {
    const buf = readFileSync(join(root, dirs[0], f));
    const z = gzipSync(buf, { level: 9 }).length;
    raw += buf.length; gz += z; max = Math.max(max, z);
    const fam = f.replace(/-s[\d.]+\.json$/, '');
    families.set(fam, [...(families.get(fam) ?? []), z]);
  }
  // Perf P3-1b: the prefetch after a first view = the family's other 6 stacks; worst case = the largest family minus
  // its smallest file (the user viewed that one). §8.4 says "at most ≈ 70 KB gz".
  const prefetch = Math.max(...[...families.values()].map((zs) => zs.reduce((a, b) => a + b, 0) - Math.min(...zs)));
  record({ id: 'preflop.grid.prefetch.max.gzip', value: prefetch / 1024, unit: 'KB', better: 'lower', note: `worst family prefetch (6 stacks), gzip -9; ${families.size} families` });
  record({ id: 'preflop.grid.file.max.gzip', value: max / 1024, unit: 'KB', better: 'lower', note: 'largest shipped grid file, gzip -9' });
  record({ id: 'preflop.grid.total.gzip', value: gz / 1024, unit: 'KB', better: 'lower', note: 'all 189 files, gzip -9 (CDN storage)' });
  record({ id: 'preflop.grid.total.raw', value: raw / 1024, unit: 'KB', better: 'lower', note: 'all 189 files raw (repo footprint per generation)' });
}

// --- Browser metrics ----------------------------------------------------------------------------
const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort', '--bypass-lock', '--outDir', OUT_DIR], { cwd: ROOT, stdio: 'pipe' });
// DRILL-2: BENCH_COMPARE_DIST=<dir> (e.g. an origin/main build) serves a second build on PORT + 1; the redeal-cancel case
// also runs against it, interleaved, recorded as app.drill.redeal.cancel.base (informational).
const CMP_DIST = process.env.BENCH_COMPARE_DIST;
const CMP_BASE = `http://localhost:${PORT + 1}/`;
const server2 = CMP_DIST ? spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT + 1), '--strictPort', '--bypass-lock', '--outDir', CMP_DIST], { cwd: ROOT, stdio: 'pipe' }) : null;
const stop = () => { server.kill('SIGTERM'); server2?.kill('SIGTERM'); };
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
// DRILL-2: counts the Workers the page constructs (a cooperative cancel must not start a new one).
const COUNT_WORKERS = () => {
  const W = window.Worker;
  window.__workers = 0;
  window.Worker = class extends W { constructor(...a) { super(...a); window.__workers++; } };
};
const tbtSince = (page, t0) => page.evaluate((t) => window.__lt.filter((e) => e.start >= t).reduce((a, e) => a + Math.max(0, e.dur - 50), 0), t0);

/** UX-3 navigation (same table as qa/scripts/smoke.cjs): a view is opened by its section, then its name in the section bar. */
const PLACES = {
  Trainer: ['Luyện tập', 'Push/fold ≤ 20bb'], Preflop: ['Luyện tập', 'Preflop 15–60bb'], Run: ['Chơi', 'Chơi cả giải'],
  Study: ['Tra cứu', 'Lời giải'], 'Push/Fold': ['Tra cứu', 'Bảng push/fold'], Ranges: ['Tra cứu', 'Range'], Equity: ['Tra cứu', 'Equity'], ICM: ['Tra cứu', 'ICM'],
};
const PLACE_IDS = { Trainer: 'pushfold', Preflop: 'preflop', Run: 'run', Study: 'study', 'Push/Fold': 'nash', Ranges: 'ranges', Equity: 'equity', ICM: 'icm' };
/**
 * Within the current section: a click on the view in the section bar. Into another section: a history step to the view
 * (what Back / Forward does, places.ts popstate) — a click on the section would first mount the section's entry view,
 * and "Tra cứu" opens on "Lời giải", whose auto-solve then holds the shared worker for ~0.6 s (perf cycle-2026-12-31 F-2).
 */
async function go(page, name) {
  const [, view] = PLACES[name];
  const inBar = page.locator('.section-nav').getByRole('button', { name: view, exact: true });
  if (await inBar.count()) return inBar.click();
  await page.evaluate((place) => { const state = { ...(history.state ?? {}), place }; history.pushState(state, ''); dispatchEvent(new PopStateEvent('popstate', { state })); }, PLACE_IDS[name]);
}
const PF_TAB = 'Push/Fold';
const TABS = ['Trainer', 'Ranges', 'Equity', PF_TAB, 'ICM'];
/** Budget id per tab (the push/fold tab keeps its pre-B-3 id). */
const tabId = (t) => (t === PF_TAB ? 'PushFoldSolver' : t.replace(/[^A-Za-z]/g, ''));

async function main() {
  await waitForServer();
  const browser = await chromium.launch();
  const coldLoad = [], coldTbt = [], tabTti = Object.fromEntries(TABS.map((t) => [t, []])), tabTbt = Object.fromEntries(TABS.map((t) => [t, []]));
  const workerStart = [], solveCold = [], multiCold = [], sliderTbt = [], icmSolveBig = [], drawerOpen = [], keyTbt = [], bigLoad = [], icmBig = [], icmBigTbt = [];
  const stTti = [], stSolve = [], stTbt = [], stCompare = [], stCompareTbt = [];
  const pfFirst = [], pfFirstTbt = [], pfSwitch = [], pfStack = [], pfOffGrid = [];
  const drFirst = [], drTbt = [], drNext = [], drNextIcm = [], drReport = [], drTimerTbt = [], drTimerOutside = [], drTableFirst = [], drTableNext = [];
  const ncOpen = [], ncOpenTbt = [], ncSwitch = [], ncSwitchTbt = [], ncHoverMax = [], ncHoverTbt = [], ncDemand = [], ncDemandTbt = [];
  const satFirst = [], satNext = [], load1 = [];
  const riOpen = [], riPreflop = [], riPreflopTbt = [], riNash = [], riNashTbt = [];
  const gTermCold = [], gTermColdTbt = [], gTermWarm = [], gDialog = [], gDialogTbt = [];
  let bigStorageKB = 0;

  // BENCH_ONLY=drill1 (or drill2): only the DRILL-1 / DRILL-2 drill cases (below), for a quick measurement.
  const only = process.env.BENCH_ONLY;
  for (let run = 0; run < (only ? 0 : RUNS); run++) {
    load1.push(loadavg()[0]);
    // B-81 Ranges → "Nạp range giải đấu", fresh context (first in the run so a broken form fails fast; nothing warm).
    // Default settings (8-max BB ante 1bb, avg 40bb, hero BTN): "Nạp từ Preflop 15–60bb" → form (RangeImport + shared
    // preflopStudy / shippedCharts chunks cold); "Nạp vào lưới" → caption: BTN RFI 40bb from the shipped grid file
    // (no solve: asserted by the caption source and no "vòng lặp" progress), cold worker + preflop chunk + matrix.
    // Then "Xoá lưới" and the Nash form: "Nạp vào lưới" → caption (nash-8-bb-1 chunk cold, no worker request).
    {
      const rctx = await browser.newContext();
      await rctx.addInitScript(INIT);
      const rp = await rctx.newPage();
      const rerr = [];
      rp.on('pageerror', (e) => rerr.push(e.message));
      await rp.goto(BASE);
      await go(rp, 'Ranges');
      await rp.getByRole('button', { name: 'Nạp từ Preflop 15–60bb', exact: true }).waitFor();
      await rp.evaluate(() => {
        window.__iter = false;
        new MutationObserver(() => { if (/vòng lặp/.test(document.querySelector('.ri-status')?.textContent ?? '')) window.__iter = true; })
          .observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      const btn = (name) => rp.getByRole('button', { name, exact: true });
      const caption = () => rp.evaluate(() => document.querySelector('.ri-caption')?.textContent.trim() ?? '');
      const to = await rp.evaluate(() => performance.now());
      await btn('Nạp từ Preflop 15–60bb').click();
      await rp.waitForSelector('.ri-form button.primary:not([disabled])', { timeout: 30000 });
      riOpen.push((await rp.evaluate(() => performance.now())) - to);
      const tp = await rp.evaluate(() => performance.now());
      await btn('Nạp vào lưới').click();
      await rp.waitForSelector('.ri-loaded', { timeout: 60000 });
      riPreflop.push((await rp.evaluate(() => performance.now())) - tp);
      await rp.waitForTimeout(200);
      riPreflopTbt.push(await tbtSince(rp, tp));
      const pcap = await caption();
      if (!/^Đã nạp: BTN open \(RFI\) — 40bb .*· Dữ liệu tính sẵn$/.test(pcap) || (await rp.evaluate(() => window.__iter))) throw new Error(`ranges import: not a grid hit: ${pcap}`);
      await btn('Xoá lưới').click();
      await btn('Nạp từ Nash chart').click();
      await rp.waitForSelector('.ri-form button.primary:not([disabled])');
      const tn = await rp.evaluate(() => performance.now());
      await btn('Nạp vào lưới').click();
      await rp.waitForFunction(() => /^Đã nạp: Nash chart/.test(document.querySelector('.ri-caption')?.textContent ?? ''), null, { timeout: 30000 });
      riNash.push((await rp.evaluate(() => performance.now())) - tn);
      await rp.waitForTimeout(200);
      riNashTbt.push(await tbtSince(rp, tn));
      if (rerr.length) console.warn('page errors (ranges import):', rerr);
      await rctx.close();
    }

    // B-66 beginner mode (fresh device = mode on), idle prefetch disabled so the Glossary chunk (JS + CSS) is cold:
    // first <Term> click (the Trainer intro's "EV mất") → the real definition popover (from the chunk, not the
    // "Đang tải…" shell); Esc; the same term again (chunk cached, spec ≤ 50 ms event → visible). Then a second fresh
    // context: header "?" → "Thuật ngữ" dialog h2 with the chunk cold.
    {
      const noIdle = () => { window.requestIdleCallback = () => 0; window.cancelIdleCallback = () => {}; };
      const gctx = await browser.newContext();
      await gctx.addInitScript(INIT);
      await gctx.addInitScript(noIdle);
      const gp = await gctx.newPage();
      const gerr = [];
      gp.on('pageerror', (e) => gerr.push(e.message));
      await gp.goto(BASE);
      await go(gp, 'Trainer'); // UX-3: a new visit starts on Hôm nay
      const term = gp.locator('main .intro button.term').first();
      await term.waitFor();
      await gp.waitForTimeout(300);
      if (await gp.evaluate(() => performance.getEntriesByType('resource').some((r) => /Glossary/.test(r.name)))) throw new Error('B-66: Glossary chunk loaded before the first term click');
      const tg = await gp.evaluate(() => performance.now());
      await term.click();
      await gp.waitForSelector('#term-pop[aria-labelledby]');
      gTermCold.push((await gp.evaluate(() => performance.now())) - tg);
      await gp.waitForTimeout(200);
      gTermColdTbt.push(await tbtSince(gp, tg));
      await gp.keyboard.press('Escape');
      await gp.waitForSelector('#term-pop', { state: 'detached' });
      // Measured in the page (click event timeStamp → popover in the DOM → next frame): the Playwright click round trip
      // alone is ~30 ms on this host, which would hide the 50 ms spec line.
      await gp.evaluate(() => { window.__termOpen = new Promise((res) => {
        document.addEventListener('click', (e) => {
          const t0 = e.timeStamp;
          const mo = new MutationObserver(() => {
            if (!document.querySelector('#term-pop[aria-labelledby]')) return;
            mo.disconnect();
            requestAnimationFrame(() => setTimeout(() => res(performance.now() - t0), 0));
          });
          mo.observe(document.body, { childList: true, subtree: true });
        }, { capture: true, once: true });
      }); });
      await term.click();
      gTermWarm.push(await gp.evaluate(() => window.__termOpen));
      if (gerr.length) console.warn('page errors (B-66 term):', gerr);
      await gctx.close();
      const dctx = await browser.newContext();
      await dctx.addInitScript(INIT);
      await dctx.addInitScript(noIdle);
      const dp = await dctx.newPage();
      await dp.goto(BASE);
      await dp.locator('button.hdr-help').waitFor();
      await dp.waitForTimeout(300);
      const td = await dp.evaluate(() => performance.now());
      await dp.locator('button.hdr-help').click();
      await dp.locator('dialog.gl h2').waitFor();
      gDialog.push((await dp.evaluate(() => performance.now())) - td);
      await dp.waitForTimeout(200);
      gDialogTbt.push(await tbtSince(dp, td));
      await dctx.close();
    }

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
      await go(page, tab);
      await page.waitForFunction(([v]) => document.querySelector('.section-nav [aria-current="page"]')?.textContent === v && document.querySelector('main')?.children.length > 0, [PLACES[tab][1]]);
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
    await go(page, PF_TAB);
    await page.getByRole('button', { name: 'Heads-up (HU)' }).click();
    const t1 = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    // The B-74(b) placeholder is titled "SB shove" too: wait for the result heading "SB shove — x% (10bb)".
    await page.getByText(/SB shove — /).waitFor({ timeout: 30000 });
    solveCold.push((await page.evaluate(() => performance.now())) - t1);

    // B-3 multiway solve from the UI (default settings: 8-max, BB ante, PKO, 10bb; pushfoldMulti chunk cold).
    await page.getByRole('button', { name: /Nhiều người/ }).click();
    const t1m = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.locator('.pf-summary').waitFor({ timeout: 30000 });
    multiCold.push((await page.evaluate(() => performance.now())) - t1m);

    // B-5 Study tab (measured on its own, not in the tab loop: it auto-solves in the shared worker, which would delay the
    // solves above): tab → content (StudyTab chunk cold), → first grid (default spot, chipEV 10bb, study chunk in the
    // worker, warm matrix), TBT; then the chipEV ↔ ICM comparison (one more solve: ICM) → diff grid.
    {
      const t = await page.evaluate(() => performance.now());
      await go(page, 'Study');
      await page.waitForFunction(([v]) => document.querySelector('.section-nav [aria-current="page"]')?.textContent === v && document.querySelector('main')?.children.length > 0, [PLACES.Study[1]]);
      stTti.push((await page.evaluate(() => performance.now())) - t);
      await page.waitForSelector('.st-grid', { timeout: 60000 });
      stSolve.push((await page.evaluate(() => performance.now())) - t);
      await page.waitForTimeout(200);
      stTbt.push(await tbtSince(page, t));
      const tc = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: 'So sánh chipEV ↔ ICM' }).click();
      await page.waitForSelector('.st-diff', { timeout: 60000 });
      await page.waitForFunction(() => !document.querySelector('.study-spot [role=status]'));
      stCompare.push((await page.evaluate(() => performance.now())) - tc);
      await page.waitForTimeout(200);
      stCompareTbt.push(await tbtSince(page, tc));
      await page.getByRole('button', { name: 'Một lời giải' }).click();
    }

    // B-42 preflop Study: "Preflop 15–60bb" → 169-cell grid of the default spot (BTN RFI 25bb, PreflopStudy chunk
    // cold, preflop chunk cold in the worker, matrix warm; B-43: served from the shipped grid file, not cached) and TBT;
    // then, on a facing node (BB vs BTN open), switching the hero to the SB (same opener: no request) → the new title.
    // B-43: back on the RFI, after 1 s idle (the family's other stacks prefetched) the "40" button → 40bb title; then
    // "Stack khác" 27 + "Giải 27bb" → the on-demand 1a solve of BTN 8-max 27bb.
    {
      const idle = () => page.waitForFunction(() => !document.querySelector('.pfs-spot [role=status]') && document.querySelector('.pfs-results') && !document.querySelector('.pfs-results .warn'), null, { timeout: 60000 });
      const t = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: 'Preflop 15–60bb', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('.pf-grid .pf-cell').length === 169, null, { timeout: 60000 });
      pfFirst.push((await page.evaluate(() => performance.now())) - t);
      await page.waitForTimeout(200);
      pfFirstTbt.push(await tbtSince(page, t));
      await idle();
      await page.getByRole('radio', { name: 'Gặp open raise' }).check();
      await page.getByLabel('Vị trí hero').selectOption({ label: 'BB' });
      await page.getByLabel('Người open', { exact: true }).selectOption({ label: 'BTN' });
      await idle();
      const ts = await page.evaluate(() => performance.now());
      await page.getByLabel('Vị trí hero').selectOption({ label: 'SB' });
      await page.waitForFunction(() => /^SB vs BTN open/.test(document.querySelector('h3.pf-title')?.textContent || ''));
      pfSwitch.push((await page.evaluate(() => performance.now())) - ts);
      await page.getByRole('radio', { name: 'Open (RFI)' }).check();
      await page.getByLabel('Vị trí hero').selectOption({ label: 'BTN' });
      await idle();
      await page.waitForTimeout(1000);
      const tk = await page.evaluate(() => performance.now());
      await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '40', exact: true }).click();
      await page.waitForFunction(() => /^BTN open \(RFI\) — 40bb/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
      pfStack.push((await page.evaluate(() => performance.now())) - tk);
      await page.getByLabel('Stack khác (bb)').fill('27');
      const to = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: 'Giải 27bb' }).click();
      await page.waitForFunction(() => /^BTN open \(RFI\) — 27bb/.test(document.querySelector('h3.pf-title')?.textContent || ''), null, { timeout: 60000 });
      pfOffGrid.push((await page.evaluate(() => performance.now())) - to);
      await page.getByRole('group', { name: 'Stack nhanh' }).getByRole('button', { name: '25', exact: true }).click();
      await idle();
      await page.getByRole('button', { name: 'Push/fold ≤ 20bb' }).click();
      await go(page, PF_TAB);
    }

    // B-6 tournament drill (Trainer tab, default mode): "Bắt đầu drill" → first spot (default config: early, 8-max, chipEV,
    // random 5–15bb stacks; DrillTab chunk already loaded by the tab loop) and TBT; then answer (F) and wait a few
    // seconds as a user reading the feedback would, then Space → next spot (pre-solved while answering: ideally instant).
    {
      await go(page, 'Trainer');
      const t = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: 'Bắt đầu drill' }).click();
      await page.waitForSelector('.dr-spot', { timeout: 60000 });
      drFirst.push((await page.evaluate(() => performance.now())) - t);
      await page.waitForTimeout(200);
      drTbt.push(await tbtSince(page, t));
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('KeyF');
      await page.waitForSelector('.dr-feedback');
      await page.waitForTimeout(3000);
      const tn = await page.evaluate(() => performance.now());
      await page.keyboard.press('Space');
      await page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback'), null, { timeout: 60000 });
      drNext.push((await page.evaluate(() => performance.now())) - tn);
      // T-4: "Báo cáo phiên" → report rendered (SessionReport chunk not cached: new browser context per run).
      const tr = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: 'Báo cáo phiên' }).click();
      await page.waitForSelector('.dr-report h3', { timeout: 30000 });
      drReport.push((await page.evaluate(() => performance.now())) - tr);
      await page.getByRole('button', { name: 'Đóng báo cáo' }).click();
      // T-B (T-3): Cấp 4 (RNG + 10 s timebank): TBT over 3 s of countdown and DOM mutations outside the timer bar (the
      // ticks must re-render only the bar). Then back to Cấp 1 for the ICM part.
      await page.getByLabel('Độ khó').selectOption('4');
      await page.locator('body').click({ position: { x: 5, y: 5 } });
      await page.keyboard.press('KeyF');
      await page.waitForSelector('.dr-feedback');
      await page.keyboard.press('Space');
      await page.waitForSelector('[role=timer]', { timeout: 60000 });
      const tt = await page.evaluate(() => performance.now());
      drTimerOutside.push(await page.evaluate(() => new Promise((res) => {
        let n = 0;
        const bar = document.querySelector('[role=timer]');
        const mo = new MutationObserver((ms) => { for (const m of ms) if (!bar.contains(m.target)) n++; });
        mo.observe(document.querySelector('.drill'), { subtree: true, childList: true, characterData: true, attributes: true });
        setTimeout(() => { mo.disconnect(); res(n); }, 3000);
      })));
      drTimerTbt.push(await tbtSince(page, tt));
      await page.keyboard.press('KeyF');
      await page.waitForSelector('.dr-feedback');
      // DRILL-1: under a level the stage / stacks / model are the level's, so the config cases run under Tự chọn.
      await page.getByLabel('Độ khó').selectOption('custom');
      // B-6 fix (perf F-1): heavy ICM config (9-max PKO bubble, random 5–15bb): first spot, then 4 answers with 3 s on
      // the feedback each; worst Space → next spot (hands 2–3 come from the same solve, hand 4 from the pre-solve).
      await page.locator('.dr-config summary').click();
      await page.getByLabel('Giai đoạn').selectOption('bubble');
      await page.getByLabel('Số ghế').selectOption('9');
      await page.locator('.dr-config label', { hasText: 'Stack ngẫu nhiên từng ghế' }).locator('input').check();
      await page.getByLabel('Stack lớn nhất').fill('15');
      const pko = page.locator('.dr-config input[type=checkbox]').nth(2);
      if (!(await pko.isChecked())) await pko.check();
      await page.getByRole('button', { name: 'Áp dụng & chia lại' }).click();
      const spotReady = () => page.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
      await spotReady();
      let worst = 0;
      for (let i = 0; i < 4; i++) {
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('KeyF');
        await page.waitForSelector('.dr-feedback');
        await page.waitForTimeout(3000);
        const ti = await page.evaluate(() => performance.now());
        await page.keyboard.press('Space');
        await spotReady();
        worst = Math.max(worst, (await page.evaluate(() => performance.now())) - ti);
      }
      drNextIcm.push(worst);
      // B-58 "Bàn của tôi": the U-1 table (FT 8-max ICM PKO, hero BB): start / apply → first hand (cold ICM solve), then
      // 3 answers with 3 s on the feedback each; worst Space → next hand (same game: worker cache hits).
      await page.locator('button.settings-btn').click();
      const dlg = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      const fld = (l) => dlg.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
      await dlg.getByRole('button', { name: /^Mặc định/ }).click();
      await fld('Loại giải').selectOption('pko'); // the defaults are a freezeout (UX-3b); this table has bounties
      await fld('Giai đoạn').selectOption('finalTable');
      await fld('Stack từng ghế').fill('45, 12, 28, 8, 60, 19, 33, 15');
      await fld('Bounty từng ghế').fill('3, 1, 2, 1, 5, 1.5, 2, 1');
      await fld('Ghế của bạn').fill('4');
      await fld('Ghế button').fill('2');
      await dlg.getByRole('button', { name: 'Lưu', exact: true }).click();
      await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
      await page.getByRole('combobox', { name: 'Bàn', exact: true }).selectOption('table');
      await page.waitForFunction(() => !document.querySelector('.dr-start').disabled, null, { timeout: 30000 });
      const tf = await page.evaluate(() => performance.now());
      await page.locator('.dr-start').click();
      await spotReady();
      drTableFirst.push((await page.evaluate(() => performance.now())) - tf);
      let worstT = 0;
      for (let i = 0; i < 3; i++) {
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('KeyF');
        await page.waitForSelector('.dr-feedback');
        await page.waitForTimeout(3000);
        const ti = await page.evaluate(() => performance.now());
        await page.keyboard.press('Space');
        await spotReady();
        worstT = Math.max(worstT, (await page.evaluate(() => performance.now())) - ti);
      }
      drTableNext.push(worstT);
      await go(page, PF_TAB);
    }

    // B-4 Nash chart view (default settings 8-max BB ante = shipped chart): open (NashChart + nash-charts chunks cold)
    // → 169-cell grid; re-render on every opener switch; hover sweep over all 169 cells (each hover re-renders the
    // panel); then an on-demand 6-max chart computed in the worker (main thread must stay free).
    {
      const t = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: 'Nash chart', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('.nc-grid .nc-cell').length === 169, null, { timeout: 30000 });
      ncOpen.push((await page.evaluate(() => performance.now())) - t);
      await page.waitForTimeout(100);
      ncOpenTbt.push(await tbtSince(page, t));
      const group = page.getByRole('group', { name: 'Vị trí shove' });
      const names = await group.getByRole('button').allTextContents();
      const ts = await page.evaluate(() => performance.now());
      const per = [];
      for (const nm of names.slice(1).concat(names[0])) {
        const a = await page.evaluate(() => performance.now());
        await group.getByRole('button', { name: nm, exact: true }).click();
        await page.waitForFunction((p) => document.querySelector('h3.nc-title')?.textContent.startsWith(p + ' '), nm);
        per.push((await page.evaluate(() => performance.now())) - a);
      }
      ncSwitch.push(median(per));
      ncSwitchTbt.push(await tbtSince(page, ts));
      // Hover sweep in-page (synthetic mouseover + mousemove, as HandGrid listens to the move): per-hover time until the
      // re-render has been committed (next macrotask), max over the 169 cells, and blocking time of the whole sweep.
      const th = await page.evaluate(() => performance.now());
      ncHoverMax.push(await page.evaluate(async () => {
        const cells = [...document.querySelectorAll('.nc-grid .nc-cell')];
        let max = 0, prev = null;
        for (const el of cells) {
          const a = performance.now();
          if (prev) prev.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: el }));
          el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: prev }));
          el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, movementX: 1 })); // HandGrid ignores a move of 0
          await new Promise((r) => setTimeout(r, 0));
          max = Math.max(max, performance.now() - a);
          prev = el;
        }
        if (!document.querySelector('.nc-info')?.textContent.startsWith(cells[168].getAttribute('aria-label').split(':')[0])) throw new Error('hover did not update the info line');
        return max;
      }));
      ncHoverTbt.push(await tbtSince(page, th));
      // On demand since the B-4 fix: a non-standard ante (settings BB ante 0.5bb), 6-max, in the chart worker pool.
      const setAnte = async (v) => {
        await page.locator('button.settings-btn').click();
        const d = page.getByRole('dialog', { name: 'Thiết lập giải đấu' });
        await d.locator('label.field', { hasText: 'Mức ante (bb)' }).locator('input').fill(v);
        await d.getByRole('button', { name: 'Lưu', exact: true }).click();
        await d.waitFor({ state: 'detached' });
      };
      await setAnte('0.5');
      await page.evaluate(() => localStorage.removeItem('gto.nashCharts.v2'));
      await page.getByLabel('Số người ở bàn').selectOption('6');
      const tc = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: /Tính chart/ }).click();
      await page.waitForSelector('.nc-grid', { timeout: 120000 });
      ncDemand.push((await page.evaluate(() => performance.now())) - tc);
      ncDemandTbt.push(await tbtSince(page, tc));
      await setAnte('1');
      await page.getByLabel('Số người ở bàn').selectOption('8');
    }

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
    await go(page, 'ICM');
    await page.locator('.bf-matrix').waitFor({ timeout: 60000 });
    icmBig.push((await page.evaluate(() => performance.now())) - t4);
    icmBigTbt.push(await tbtSince(page, t4));

    // B-3 multiway push/fold, ICM mode with the 100k-field settings: main-thread blocking while the stack slider is
    // moved (each tick rebuilds the solver game: realisticField + solverField + JSON key), then the solve itself.
    await go(page, PF_TAB);
    await page.getByRole('button', { name: /Nhiều người/ }).click();
    await page.getByLabel('Mô hình EV').selectOption('icm');
    const slider = page.locator('#pf-uniform');
    await slider.focus();
    const t5 = await page.evaluate(() => performance.now());
    for (let i = 0; i < 10; i++) await slider.press('ArrowLeft');
    await page.waitForTimeout(100);
    sliderTbt.push(await tbtSince(page, t5));
    const t6 = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: 'Giải', exact: true }).click();
    await page.locator('.pf-summary', { hasText: 'ICM' }).waitFor({ timeout: 60000 });
    icmSolveBig.push((await page.evaluate(() => performance.now())) - t6);

    if (errors.length) console.warn('page errors:', errors);
    await ctx.close();

    // B-58 perf F-7: satellite bubble drill (B-60 scenario stacks, 100 players, Bàn ngẫu nhiên, custom level with ICM).
    // Satellite spots are uncached and often give fewer than handsPerSolve('icm') = 3 hands per solve, so the next hand
    // needs a new solve more often than in the other ICM drills. Fresh context (the main run leaves 100k-field settings).
    {
      const sctx = await browser.newContext();
      await sctx.addInitScript(INIT);
      const sp = await sctx.newPage();
      sp.on('pageerror', (e) => errors.push(e.message));
      await sp.goto(BASE);
      await sp.locator('button.settings-btn').click();
      const d = sp.getByRole('dialog', { name: 'Thiết lập giải đấu' });
      const fld = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
      await d.getByRole('button', { name: 'Lưu', exact: true }).waitFor();
      await fld('Loại giải').selectOption('satellite');
      await fld('Số người chơi').selectOption('100');
      await fld('Giai đoạn').selectOption('bubble');
      await d.getByRole('button', { name: 'Lưu', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      await go(sp, 'Trainer');
      await sp.getByLabel('Độ khó').selectOption('custom');
      if (!(await sp.locator('.dr-config').evaluate((el) => el.open))) await sp.locator('.dr-config summary').click();
      await sp.getByLabel('Mô hình EV').selectOption('icm');
      if (!/satellite/.test(await sp.locator('.dr-config summary').textContent())) throw new Error('satellite drill not configured');
      // DRILL-2 perf F-4: on a timeout, report what the page shows (status text, worker count) instead of a bare TimeoutError.
      const ready = () => sp.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 })
        .catch(async (e) => {
          const st = await sp.evaluate(() => [...document.querySelectorAll('[role=status], .dr-error, .error')].map((x) => x.textContent.trim()).join(' | ')).catch(() => '?');
          throw new Error(`satellite drill: no hand after 120 s (run ${run}); page shows: ${st}; ${e.message.split('\n')[0]}`);
        });
      const ts = await sp.evaluate(() => performance.now());
      await sp.locator('.dr-start').click();
      await ready();
      satFirst.push((await sp.evaluate(() => performance.now())) - ts);
      let worstS = 0;
      for (let i = 0; i < 6; i++) {
        await sp.locator('body').click({ position: { x: 5, y: 5 } });
        await sp.keyboard.press('KeyF');
        await sp.waitForSelector('.dr-feedback');
        await sp.waitForTimeout(3000);
        const ti = await sp.evaluate(() => performance.now());
        await sp.keyboard.press('Space');
        await ready();
        worstS = Math.max(worstS, (await sp.evaluate(() => performance.now())) - ti);
      }
      satNext.push(worstS);
      if (errors.length) console.warn('page errors (satellite):', errors);
      await sctx.close();
    }
  }

  // DRILL-1 (B-22 / B-83): the drill at a 1 s answer cadence, fresh context per case. Each hand is answered (F) 1,000 ms
  // after it is visible and Space is pressed as soon as the feedback shows; wait = Space → the next .dr-spot without
  // .dr-feedback and without the loading status. 24 hands per case; p90 = 22nd of the 24 sorted waits.
  const DRILL1_HANDS = 24;
  const drill1Ctx = async (base = BASE) => {
    const c = await browser.newContext();
    await c.addInitScript(INIT);
    await c.addInitScript(COUNT_WORKERS);
    const p = await c.newPage();
    p.on('pageerror', (e) => console.warn('page error (DRILL-1):', e.message));
    await p.goto(base);
    await go(p, 'Trainer');
    return { c, p };
  };
  const spotShown = (p) => p.waitForFunction(() => document.querySelector('.dr-spot') && !document.querySelector('.dr-feedback') && !document.querySelector('[role=status]'), null, { timeout: 120000 });
  /** Tự chọn, Bubble, ICM, 8-max (the default 1,000 runners), open + call, the given stack radio, 5–20bb (dogfood U-9). */
  const bubbleConfig = async (p, stacks) => {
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
  };
  /** Starts the drill and plays DRILL1_HANDS hands at the 1 s cadence: the waits (ms) and the first-spot time. */
  const cadence = async (p) => {
    const t0 = await p.evaluate(() => performance.now());
    await p.locator('.dr-start').click();
    await spotShown(p);
    const first = (await p.evaluate(() => performance.now())) - t0;
    const waits = [];
    for (let i = 0; i < DRILL1_HANDS; i++) {
      await p.waitForTimeout(1000);
      await p.locator('body').click({ position: { x: 5, y: 5 } });
      await p.keyboard.press('KeyF');
      await p.waitForSelector('.dr-feedback');
      const ti = await p.evaluate(() => performance.now());
      await p.keyboard.press('Space');
      await spotShown(p);
      waits.push((await p.evaluate(() => performance.now())) - ti);
    }
    waits.sort((a, b) => a - b);
    return { first, waits, p90: waits[Math.ceil(0.9 * waits.length) - 1], max: waits[waits.length - 1] };
  };
  const show = (id, r) => console.log(`${id}: p90 ${r.p90.toFixed(0)} ms, max ${r.max.toFixed(0)} ms, waits > 500 ms: ${r.waits.filter((w) => w > 500).length}/${r.waits.length}`);
  // BENCH_ONLY=table: only the DRILL-2 table rotation case.
  const TABLE_ONLY = only === 'table';
  const drill1 = {};
  for (const [id, stacks] of TABLE_ONLY ? [] : [['icm', 'Stack ngẫu nhiên từng ghế'], ['field', 'Stack thực tế'], ['mid', null]]) {
    const { c, p } = await drill1Ctx();
    if (stacks) await bubbleConfig(p, stacks);
    drill1[id] = await cadence(p);
    show(`app.drill.next.${id}.1s`, drill1[id]);
    await c.close();
  }
  // B-83: the satellite case (100 players, bubble, custom ICM) at the 1 s cadence. DRILL-2 F-8: 5 fresh contexts; the
  // p90 / max are over all their waits, the median of the 5 per-context p90s is printed.
  const satWaits = [], satP90s = [];
  for (let k = 0; k < (TABLE_ONLY ? 0 : 5); k++) {
    const { c, p } = await drill1Ctx();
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
    const r = await cadence(p);
    satWaits.push(...r.waits);
    satP90s.push(r.p90);
    await c.close();
  }
  satWaits.sort((a, b) => a - b);
  drill1.sat = { waits: satWaits, p90: satWaits[Math.ceil(0.9 * satWaits.length) - 1], max: satWaits[satWaits.length - 1] };
  if (!TABLE_ONLY) show('app.drill.satellite.next.1s', drill1.sat);
  if (!TABLE_ONLY) console.log(`app.drill.satellite.next.1s per-context p90: ${satP90s.map((x) => x.toFixed(0)).join(', ')} ms (median ${median(satP90s).toFixed(0)})`);
  // Bắt đầu drill → first hand with the U-9 config: DRILL-2 F-8: 5 fresh contexts (was 3), median and p90.
  // With BENCH_COMPARE_DIST also on that build, interleaved (app.drill.firstSpot.bubble.base, informational).
  const firstBubble = [], firstBubbleBase = [];
  const firstOnce = async (base) => {
    const { c, p } = await drill1Ctx(base);
    await bubbleConfig(p, 'Stack ngẫu nhiên từng ghế');
    const t0 = await p.evaluate(() => performance.now());
    await p.locator('.dr-start').click();
    await spotShown(p);
    const dt = (await p.evaluate(() => performance.now())) - t0;
    await c.close();
    return dt;
  };
  for (let i = 0; i < (TABLE_ONLY ? 0 : 5); i++) {
    firstBubble.push(await firstOnce(BASE));
    if (CMP_DIST) firstBubbleBase.push(await firstOnce(CMP_BASE));
  }
  console.log(`app.drill.firstSpot.bubble: ${firstBubble.map((x) => x.toFixed(0)).join(', ')} ms${CMP_DIST ? `; base ${firstBubbleBase.map((x) => x.toFixed(0)).join(', ')} ms` : ''}`);

  // ---- DRILL-2 Part E (cooperative cancel + cache admission) ----
  const now = (p) => p.evaluate(() => performance.now());
  const workers = (p) => p.evaluate(() => window.__workers);
  // app.drill.redeal.cancel: U-9 bubble config, first hand shown, 500 ms later (the pre-solve is in its ICM table phase)
  // Chia lại → the next hand. Median of 5 fresh contexts (interleaved with the BENCH_COMPARE_DIST build when set).
  const redealOnce = async (base) => {
    const { c, p } = await drill1Ctx(base);
    await bubbleConfig(p, 'Stack ngẫu nhiên từng ghế');
    await p.locator('.dr-start').click();
    await spotShown(p);
    await p.waitForTimeout(500);
    const w0 = await workers(p);
    const t0 = await now(p);
    await p.locator('.dr-start').click();
    await spotShown(p);
    const dt = (await now(p)) - t0;
    const nw = (await workers(p)) - w0;
    await c.close();
    return { dt, nw };
  };
  const redeal = [], redealBase = [];
  let redealNewWorkers = 0;
  for (let i = 0; i < (TABLE_ONLY ? 0 : 5); i++) {
    const r = await redealOnce(BASE);
    redeal.push(r.dt);
    redealNewWorkers = Math.max(redealNewWorkers, r.nw);
    if (CMP_DIST) redealBase.push((await redealOnce(CMP_BASE)).dt);
  }
  console.log(`app.drill.redeal.cancel: ${redeal.map((x) => x.toFixed(0)).join(', ')} ms (new Workers ≤ ${redealNewWorkers})${CMP_DIST ? `; base ${redealBase.map((x) => x.toFixed(0)).join(', ')} ms` : ''}`);
  // app.worker.constructs.redeal: main-thread Worker constructions across 3 Chia lại + 1 Huỷ (then Thử lại → a hand),
  // on the default Cấp 1 and on the U-9 bubble config; the worst of both.
  let constructs = 0;
  for (const bubble of TABLE_ONLY ? [] : [false, true]) {
    const { c, p } = await drill1Ctx();
    if (bubble) await bubbleConfig(p, 'Stack ngẫu nhiên từng ghế');
    await p.locator('.dr-start').click();
    await spotShown(p);
    const w0 = await workers(p);
    for (let i = 0; i < 3; i++) {
      await p.locator('.dr-start').click();
      await p.waitForTimeout(300);
    }
    const huy = p.getByRole('button', { name: 'Huỷ', exact: true });
    if (await huy.count()) await huy.click();
    const retry = p.getByRole('button', { name: 'Thử lại' });
    if (await retry.count()) await retry.click();
    await spotShown(p);
    const n = (await workers(p)) - w0;
    console.log(`app.worker.constructs.redeal (${bubble ? 'bubble' : 'Cấp 1'}): ${n}`);
    constructs = Math.max(constructs, n);
    await c.close();
  }
  // Bàn của tôi, Xoay button, 8-max, freezeout ICM bubble, 1,000 runners, hero seat 4, button seat 2: answer at the 1 s
  // cadence for 3 rotations (a rotation ends when the hero's position label comes back to the first one seen); then
  // Chia lại × 3 → first hand (median).
  const rot = { waits: [[], [], []], redeal: [] };
  {
    const { c, p } = await drill1Ctx();
    await p.locator('button.settings-btn').click();
    const d = p.getByRole('dialog', { name: 'Thiết lập giải đấu' });
    const fld = (l) => d.locator('label.field', { hasText: l }).locator('input, select, textarea').first();
    await fld('Loại giải').selectOption('freezeout');
    await fld('Giai đoạn').selectOption('bubble');
    await fld('Stack từng ghế').fill('12, 8, 15, 6, 18, 10, 14, 9');
    await fld('Ghế của bạn').fill('4');
    await fld('Ghế button').fill('2');
    await d.getByRole('button', { name: 'Lưu', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await p.getByRole('combobox', { name: 'Bàn', exact: true }).selectOption('table');
    if (!(await p.locator('.dr-config').evaluate((el) => el.open))) await p.locator('.dr-config summary').click();
    const rotateBox = p.locator('label', { hasText: 'Xoay button' }).locator('input');
    if (!(await rotateBox.isChecked())) await rotateBox.check();
    await p.waitForFunction(() => !document.querySelector('.dr-start').disabled, null, { timeout: 30000 });
    await p.locator('.dr-start').click();
    await spotShown(p);
    const heroLabel = () => p.locator('.dr-seat.dr-hero b').textContent();
    const first = await heroLabel();
    let r = 0, prev = first;
    for (let h = 0; h < 150 && r < 3; h++) {
      await p.waitForTimeout(1000);
      await p.locator('body').click({ position: { x: 5, y: 5 } });
      await p.keyboard.press('KeyF');
      await p.waitForSelector('.dr-feedback');
      const ti = await now(p);
      await p.keyboard.press('Space');
      await spotShown(p);
      const wait = (await now(p)) - ti;
      const label = await heroLabel();
      if (label === first && prev !== first) r++;
      prev = label;
      if (r < 3) rot.waits[r].push(wait);
    }
    for (let i = 0; i < 3; i++) {
      const t0 = await now(p);
      await p.locator('.dr-start').click();
      await spotShown(p);
      rot.redeal.push((await now(p)) - t0);
      await p.waitForTimeout(1000);
    }
    await c.close();
  }
  const p90 = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.ceil(0.9 * s.length) - 1] : NaN; };
  console.log(`app.drill.table.rotate: hands per rotation ${rot.waits.map((w) => w.length).join(' / ')}, p90 ${rot.waits.map((w) => p90(w).toFixed(0)).join(' / ')} ms; redeal ${rot.redeal.map((x) => x.toFixed(0)).join(', ')} ms`);
  await browser.close();

  // BENCH_ONLY: the main-loop cases did not run (no records for them).
  const rec = only ? () => {} : record;
  rec({ id: 'app.firstLoad.tti', value: median(coldLoad), unit: 'ms', better: 'lower', note: 'nav start → header rendered' });
  rec({ id: 'app.firstLoad.tbt', value: median(coldTbt), unit: 'ms', better: 'lower' });
  for (const t of TABS) {
    const id = tabId(t);
    rec({ id: `app.tab.${id}.tti`, value: median(tabTti[t]), unit: 'ms', better: 'lower', note: 'click → content' });
    rec({ id: `app.tab.${id}.tbt`, value: median(tabTbt[t]), unit: 'ms', better: 'lower' });
  }
  rec({ id: 'app.worker.startup', value: median(workerStart), unit: 'ms', better: 'lower', note: 'new Worker → first reply' });
  rec({ id: 'app.pushfold.coldSolve', value: median(solveCold), unit: 'ms', better: 'lower', note: 'HU 10bb, incl. matrix chunk' });
  rec({ id: 'app.pushfoldMulti.coldSolve', value: median(multiCold), unit: 'ms', better: 'lower', note: '8-max PKO 10bb, incl. pushfoldMulti chunk' });
  rec({ id: 'app.pushfoldMulti.icm100k.sliderTbt', value: median(sliderTbt), unit: 'ms', better: 'lower', note: 'ICM mode, 100k field: 10 slider ticks' });
  rec({ id: 'app.pushfoldMulti.icm100k.solve', value: median(icmSolveBig), unit: 'ms', better: 'lower', note: 'ICM, 100k field top20, uniform stacks, warm matrix' });
  rec({ id: 'app.tab.Study.tti', value: median(stTti), unit: 'ms', better: 'lower', note: 'StudyTab chunk cold → tab content' });
  rec({ id: 'app.study.firstSolve', value: median(stSolve), unit: 'ms', better: 'lower', note: 'tab click → first grid: default spot (8-max PKO, chipEV 10bb, BTN open), study chunk cold in the worker' });
  rec({ id: 'app.study.firstSolve.tbt', value: median(stTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.study.compareIcm', value: median(stCompare), unit: 'ms', better: 'lower', note: 'chipEV ↔ ICM: chipEV cached + one ICM solve (mid stage) → diff grid' });
  rec({ id: 'app.study.compareIcm.tbt', value: median(stCompareTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.study.preflop.first', value: median(pfFirst), unit: 'ms', better: 'lower', note: 'Preflop switch → 169-cell grid: BTN RFI 25bb from the shipped grid (file not cached), PreflopStudy + worker preflop chunks cold, matrix warm' });
  rec({ id: 'app.study.preflop.first.tbt', value: median(pfFirstTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.study.preflop.switchHero', value: median(pfSwitch), unit: 'ms', better: 'lower', note: 'BB → SB vs the same BTN open (cached sub-game, no solve) → title rendered' });
  rec({ id: 'app.study.preflop.switchStack', value: median(pfStack), unit: 'ms', better: 'lower', note: 'BTN RFI 25 → 40bb after 1 s idle (file prefetched): decode + evaluate in the worker → title rendered' });
  rec({ id: 'app.study.preflop.offGrid', value: median(pfOffGrid), unit: 'ms', better: 'lower', note: '"Giải 27bb", BTN RFI 8-max BB ante: on-demand solve (1a path) → title rendered' });
  rec({ id: 'app.drill.firstSpot', value: median(drFirst), unit: 'ms', better: 'lower', note: 'Bắt đầu drill → first spot: default Cấp 1 since DRILL-1 = mid stage ICM, BTN / SB opens, field stacks (generate + solve + report in the worker, ICM payoff pool)' });
  rec({ id: 'app.drill.firstSpot.tbt', value: median(drTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.drill.next', value: median(drNext), unit: 'ms', better: 'lower', note: 'Space → next spot after 3 s on the feedback (pre-solved while answering)' });
  rec({ id: 'app.drill.report.open', value: median(drReport), unit: 'ms', better: 'lower', note: 'Báo cáo phiên click → report rendered (SessionReport chunk cold), 1 decision' });
  rec({ id: 'app.drill.timer.tbt', value: median(drTimerTbt), unit: 'ms', better: 'lower', note: 'Cấp 4: total blocking time over 3 s of a 10 s timebank countdown' });
  rec({ id: 'app.drill.timer.outsideMutations', value: Math.max(...drTimerOutside), unit: 'count', better: 'lower', note: 'DOM mutations outside the timer bar during 3 s of countdown (ticks re-render only the bar)' });
  rec({ id: 'app.drill.next.icm', value: median(drNextIcm), unit: 'ms', better: 'lower', note: '9-max ICM PKO bubble: worst Space → next of 4 hands, 3 s on each feedback (3 hands per solve + pre-solve)' });
  rec({ id: 'app.drill.table.first', value: median(drTableFirst), unit: 'ms', better: 'lower', note: 'Bàn của tôi U-1 (FT 8-max ICM PKO, hero BB): Bắt đầu / Áp dụng → first hand' });
  rec({ id: 'app.drill.table.next', value: median(drTableNext), unit: 'ms', better: 'lower', note: 'Bàn của tôi U-1: worst Space → next of 3 hands after 3 s on the feedback (cached game)' });
  rec({ id: 'app.drill.satellite.first', value: median(satFirst), unit: 'ms', better: 'lower', note: 'satellite 100 players, bubble, custom ICM, Bàn ngẫu nhiên: Bắt đầu drill → first spot (cold solve); informational' });
  rec({ id: 'app.drill.satellite.next', value: median(satNext), unit: 'ms', better: 'lower', note: 'same: worst Space → next of 6 hands, 3 s on each feedback (B-58 perf F-7)' });
  rec({ id: 'host.loadavg.app', value: median(load1), unit: 'load', better: 'lower', note: `1-min load average at each run start, median of ${RUNS} (min ${Math.min(...load1).toFixed(2)}, max ${Math.max(...load1).toFixed(2)}); informational` });
  rec({ id: 'app.ranges.import.open', value: median(riOpen), unit: 'ms', better: 'lower', note: 'Ranges: "Nạp từ Preflop 15–60bb" → form ready (RangeImport + preflopStudy + shippedCharts chunks cold)' });
  rec({ id: 'app.ranges.import.preflop', value: median(riPreflop), unit: 'ms', better: 'lower', note: '"Nạp vào lưới" → caption: BTN RFI 40bb 8-max from the shipped grid file (no solve), cold worker + preflop chunk + matrix' });
  rec({ id: 'app.ranges.import.preflop.tbt', value: median(riPreflopTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.ranges.import.nash', value: median(riNash), unit: 'ms', better: 'lower', note: '"Nạp vào lưới" (Nash form, empty grid) → caption: BTN shove 20bb, nash-8-bb-1 chunk cold, no worker request' });
  rec({ id: 'app.ranges.import.nash.tbt', value: median(riNashTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.nashChart.open', value: median(ncOpen), unit: 'ms', better: 'lower', note: '8-max BB ante shipped chart, NashChart + nash-8-bb-1 chunks cold → 169 cells' });
  rec({ id: 'app.nashChart.open.tbt', value: median(ncOpenTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.nashChart.switch', value: median(ncSwitch), unit: 'ms', better: 'lower', note: 'opener button click → grid re-rendered (median of 7)' });
  rec({ id: 'app.nashChart.switch.tbt', value: median(ncSwitchTbt), unit: 'ms', better: 'lower', note: '7 opener switches' });
  rec({ id: 'app.nashChart.hover.max', value: median(ncHoverMax), unit: 'ms', better: 'lower', note: 'worst of 169 hovers, event → re-render committed' });
  rec({ id: 'app.nashChart.hover.tbt', value: median(ncHoverTbt), unit: 'ms', better: 'lower', note: 'hover sweep over 169 cells' });
  rec({ id: 'app.nashChart.onDemand.6max', value: median(ncDemand), unit: 'ms', better: 'lower', note: '6-max BB ante 0.5bb (not shipped), 39 solves in the chart worker pool (cold workers)' });
  rec({ id: 'app.nashChart.onDemand.6max.tbt', value: median(ncDemandTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.settings.drawerOpen', value: median(drawerOpen), unit: 'ms', better: 'lower' });
  rec({ id: 'app.settings.type100k.tbt', value: median(keyTbt), unit: 'ms', better: 'lower', note: '6 keystrokes, top20' });
  rec({ id: 'app.settings.storage100k', value: bigStorageKB, unit: 'KB', better: 'lower', note: 'localStorage value' });
  rec({ id: 'app.firstLoad.tti.saved100k', value: median(bigLoad), unit: 'ms', better: 'lower', note: 'reload with 100k-field settings saved' });
  rec({ id: 'app.icm.result.field100k', value: median(icmBig), unit: 'ms', better: 'lower', note: 'ICM tab click → bubble-factor heatmap, 100k field top20 (cold worker)' });
  rec({ id: 'app.icm.result.field100k.tbt', value: median(icmBigTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.term.firstOpen', value: median(gTermCold), unit: 'ms', better: 'lower', note: 'B-66: first <Term> click → definition popover, Glossary chunk (JS + CSS) cold (idle prefetch disabled)' });
  rec({ id: 'app.term.firstOpen.tbt', value: median(gTermColdTbt), unit: 'ms', better: 'lower' });
  rec({ id: 'app.term.open.cached', value: median(gTermWarm), unit: 'ms', better: 'lower', note: 'B-66: same term again, chunk cached: click event → popover committed → next frame, measured in the page (spec ≤ 50 ms event → visible)' });
  rec({ id: 'app.glossary.open', value: median(gDialog), unit: 'ms', better: 'lower', note: 'B-66: header "?" → Thuật ngữ dialog h2, Glossary chunk cold (fresh context, idle prefetch disabled)' });
  rec({ id: 'app.glossary.open.tbt', value: median(gDialogTbt), unit: 'ms', better: 'lower' });

  if (!TABLE_ONLY) {
    record({ id: 'app.drill.next.icm.1s.p90', value: drill1.icm.p90, unit: 'ms', better: 'lower', note: 'U-9: Tự chọn, bubble, ICM, open + call, 8-max, 1,000 runners, random stacks 5–20bb; answer 1 s after the hand shows, Space at once; p90 of 24 waits' });
    record({ id: 'app.drill.next.icm.1s.max', value: drill1.icm.max, unit: 'ms', better: 'lower', note: 'same: worst of the 24 waits' });
    record({ id: 'app.drill.next.field.1s.p90', value: drill1.field.p90, unit: 'ms', better: 'lower', note: 'same config with Stack thực tế (field stacks)' });
    record({ id: 'app.drill.next.mid.1s.p90', value: drill1.mid.p90, unit: 'ms', better: 'lower', note: 'default Cấp 1 (mid, BTN / SB opens, 2 nodes per solve), 1 s cadence' });
    record({ id: 'app.drill.satellite.next.1s.p90', value: drill1.sat.p90, unit: 'ms', better: 'lower', note: 'satellite 100 players bubble, custom ICM, 1 s cadence (B-83)' });
    record({ id: 'app.drill.satellite.next.1s.max', value: drill1.sat.max, unit: 'ms', better: 'lower', note: 'same: worst of the 5 × 24 waits; informational' });
    record({ id: 'app.drill.firstSpot.bubble', value: median(firstBubble), unit: 'ms', better: 'lower', note: 'Bắt đầu drill → first hand, U-9 config, median of 5 fresh contexts (DRILL-2 F-8)' });
    if (CMP_DIST) record({ id: 'app.drill.firstSpot.bubble.base', value: median(firstBubbleBase), unit: 'ms', better: 'lower', note: `same case on BENCH_COMPARE_DIST (${CMP_DIST}), interleaved; informational` });
    record({ id: 'app.drill.firstSpot.bubble.p90', value: p90(firstBubble), unit: 'ms', better: 'lower', note: 'same: p90 of the 5 samples (= the worst); informational' });
    record({ id: 'app.drill.redeal.cancel', value: median(redeal), unit: 'ms', better: 'lower', note: 'U-9 bubble: first hand shown, 500 ms later Chia lại (pre-solve in its ICM table phase) → next hand; median of 5 fresh contexts' });
    if (CMP_DIST) record({ id: 'app.drill.redeal.cancel.base', value: median(redealBase), unit: 'ms', better: 'lower', note: `same case on BENCH_COMPARE_DIST (${CMP_DIST}), interleaved; informational` });
    record({ id: 'app.worker.constructs.redeal', value: constructs, unit: 'count', better: 'lower', note: 'new Worker() on the page across 3 Chia lại + 1 Huỷ + Thử lại, worst of Cấp 1 / U-9 bubble' });
  }
  record({ id: 'app.drill.table.rotate.r1.p90', value: p90(rot.waits[0]), unit: 'ms', better: 'lower', note: 'Bàn của tôi Xoay, 8-max ICM bubble 1,000 runners, 1 s cadence: rotation 1 (cold); informational' });
  record({ id: 'app.drill.table.rotate.r2.p90', value: p90(rot.waits[1]), unit: 'ms', better: 'lower', note: 'same: rotation 2 (each game solved in full once more); informational' });
  record({ id: 'app.drill.table.rotate.p90', value: p90(rot.waits[2]), unit: 'ms', better: 'lower', note: 'same: rotation 3 (every position from the cache)' });
  record({ id: 'app.drill.table.rotate.redeal', value: median(rot.redeal), unit: 'ms', better: 'lower', note: 'same table after 3 rotations: Chia lại → first hand, median of 3' });
  mkdirSync(join(ROOT, 'bench/results'), { recursive: true });
  writeFileSync(join(ROOT, 'bench/results/app.json'), JSON.stringify(results, null, 2));
}

main().then(() => { stop(); process.exit(0); }, (e) => { console.error(e); stop(); process.exit(1); });
