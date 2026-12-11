# Performance review: FIX-2 (B-67 cash removal + bug / polish package) (performance-engineer, 2026-12-11)

Branch `fix/backlog-bugs-2` @ `6df6a59` (worktree `/home/user/wt-fix-2`). Spec: docs/BACKLOG.md "## Next" (Budgets, perf hand-off).
Container: 4 vCPU, Node 22, headless Chromium, preview port 4176. Baseline for sizes and A/B: origin/main `c82be43`
(scratch export + build, deleted after the review).

**Verdict: no blocking finding.**
- Every FIX-2 bundle limit in the spec is met. The B-67 cash removal saves 7.1 kB raw / 2.6 kB gz on `index.js`.
- The DrillTab re-base and the moduleStore re-key are correct.
- The only budget failure is `drill.spot.9max.icm.pko.bubble.p90`. It already failed on main (B-6 F-1), and FIX-2 does not change it.
- One bench defect introduced by B-74(b) was fixed in `bench/` (F-1).
- The perf items deferred to this round are done:
  - F-7: satellite next-hand bench.
  - F-6 / F-8: load average, allocation control, RUNS 5, and "(host?)" tagging.

## 1. Benchmarks

Command: `BENCH_PREV=B-58-perf npm run bench -- FIX-2-perf`. Results are in `qa/reports/FIX-2-perf/bench-results.json`.

**Runs.** The bench ran in three passes:
1. **Full run, under contention.** Three other agents were running vitest, with load 2.8 on 4 vCPU.
2. **App bench re-run.** After the F-1 bench fix. Load 0.7.
3. **Core bench re-run on a quiet host.** Load 0.55. This is the saved run.

**Slower host today.** `host.cpu.control` reads 122–127 ms today on main and on FIX-2. It read 104 ms in B-58-perf. The host itself is about 20% slower than on the B-58 day, so most core deltas against B-58-perf (+10–30%) are the host, not the code.

**A/B checks.** These were run against origin/main on the same host:
- **Core.** The main tree's core bench ran right after the quiet FIX-2 run. Over 75 shared ids the median delta is +4.8%, which is noise. Every outlier above +25% is in code FIX-2 does not touch, or is a sub-0.1 ms micro-bench. The paths FIX-2 does touch were re-checked with interleaved micro A/Bs (5–8 alternations each) and came out equal:
  - `drill.generate`: main 0.48–0.60 ms, FIX-2 0.51–0.57 ms.
  - `drill.table.plan`: 0.020 vs 0.020 ms.
  - `drill.satellite.generate`: 0.30–0.32 vs 0.30–0.32 ms.
  - `settings.keystroke.N10000`: 0.037–0.063 vs 0.036–0.049 ms.
- **App.** Six interleaved samples per build, with a fresh server and context per sample.

| benchmark | value | budget | B-58-perf | delta | origin/main A/B (same host) | status |
|---|---|---|---|---|---|---|
| host.cpu.control | 125 ms | — | 104 | +19.6% | main tree 127.5 ms | host: slower VM |
| host.alloc.control (new) | 58.6 ms (71.6 at load 2.8) | — | — | new | — | info (see F-6) |
| host.loadavg.core / .app (new) | 0.55 / 0.71 | — | — | new | — | info |
| bundle.index.js | 179.00 / 59.78 KB | ≤ 200 / 65 | 184 / 61.65 | −2.6% / −3.0% | main 186.06 / 62.31 KB: **−7.06 / −2.53 KB** | ok |
| bundle.index.css | 11.94 / 3.54 KB | ≤ 13 / 3.8 | 11.44 / 3.35 | +4.3% / +5.8% | **byte-identical to main** (same hash); the delta vs B-58-perf is FIX-1 | ok |
| bundle.DrillTab.js | 37.17 / 14.32 KB | ≤ 38.5 / 14.9 (re-based) | 35.64 / 13.61 | +4.3% / +5.3% | main 35.92 / 13.79: +1.25 / +0.53 | ok (96.5% / 96.1%) |
| bundle.moduleStore.js (re-keyed) | 5.63 / 2.67 KB | ≤ 6.6 / 3.2 | (pushfoldMulti.2) 5.26 / 2.49 | +0.37 / +0.18 | = moduleStore.ts moved out of index | ok |
| bundle.drillTableSpot.js (new) | 0.77 / 0.47 KB | ≤ 0.89 / 0.54 (added) | — | new | was inside DrillRun's static graph | ok |
| bundle.SolverTab.css (new) | 0.18 / 0.16 KB | ≤ 0.22 / 0.19 (added) | — | new | GridPlaceholder CSS | ok |
| bundle.NashChart.css (FIX-1) | 0.62 / 0.39 KB | ≤ 0.72 / 0.45 (added) | — | — | main 0.80 / 0.45 (placeholder rules moved out) | ok |
| bundle.drillTable.css (B-58 fix) | 0.16 / 0.13 KB | ≤ 0.19 / 0.16 (added) | — | — | identical to main | ok |
| bundle.DrillRun.js | 14.58 / 6.33 KB | ≤ 15.45 / 6.8 | 13.42 / 5.90 | +8.7% | main 14.58 KB raw (±2 bytes), gz equal within 0.04 KB: **equal**; the static drillTable edge is gone | ok |
| bundle.icm.2.js (main-thread ICM) | 3.32 / 1.66 KB | ≤ 3.5 / 1.8 | 2.80 / 1.42 | +18.8% / +16.4% REGRESSION | +0.53 / +0.23 (`fieldRows`, B-64) | ok (95% / 92%), within the spec's +0.5 KB gz |
| bundle.icm.js (worker) | 11.42 / 5.22 KB | ≤ 13 / 6 | 10.84 / 4.99 | +5.4% | +0.59 / +0.24 (`groupMerge`) | ok |
| bundle.study.js (worker) | 8.02 / 3.88 KB | ≤ 8.1 / 3.9 | 7.59 / 3.71 | +5.6% / +4.7% | +0.43 / +0.17 | **near budget 99.5%** (F-3) |
| bundle.study.2.js / StudyTab / IcmTab / SolverTab / drawer | +0.15 / +0.07 / +0.15 / +0.28 / +0.10 KB gz | within budgets | | | each ≤ +0.5 KB gz (spec) | ok |
| app.firstLoad.tti | 131 ms (run 1) | ≤ 300 | 114 | +14% (host?) | main 105.4 / FIX-2 105.2 | ok: equal |
| app.tab.Trainer.tti | 48.5 ms | ≤ 150 | 40.6 | +19.5% (host?) | main 34.8 / FIX-2 32.0 | ok: equal or better |
| app.tab.Ranges.tti | 47.7 ms | ≤ 150 | 49.8 | −4.2% | main 71.4 / FIX-2 61.7 (presets no longer parsed) | ok |
| app.settings.drawerOpen | 54.0 ms (66.7 in run 1) | ≤ 150 | 52.4 | +3.1% | main 55.5 / FIX-2 60.3 (means; spreads 45–75 overlap) | ok: noise |
| app.pushfold.coldSolve | 838 ms (**46.7 in run 1, bench defect F-1**) | ≤ 1,500 | 823 | +1.9% | main 1,325 / FIX-2 1,343 (after a drill, matrix warm) | ok (after F-1 fix) |
| app.pushfoldMulti.coldSolve | 828 ms (1,333 in run 1, F-1) | ≤ 3,000 | 833 | −0.6% | 341 / 343 | ok (after F-1 fix) |
| app.drill.firstSpot | 1,339 ms | ≤ 3,000 | 1,839 | −27% | 1,356 / 1,356 | ok |
| app.drill.next | 14.7 ms | ≤ 500 | 33.2 | −56% | 14.1 / 16.8 | ok |
| app.drill.next.icm | 20.2 ms | ≤ 500 | 26.2 | −23% | — | ok |
| app.drill.table.first / .next | 814 / 13.8 ms | ≤ 8,000 / 500 | 765 / 18.2 | +6% / −24% | — | ok |
| **app.drill.satellite.first (new)** | 2,022 ms (1,881) | — (info) | — | new | — | info |
| **app.drill.satellite.next (new, F-7)** | 20.3 ms (24.8) | **≤ 500 (added)** | — | new | — | ok (see F-2 for fast answers) |
| app.nashChart.* / study.* / icm.result.* | | | | ±15% | unchanged code | ok |
| drill.spot.9max.icm.pko.bubble.p90 | 11,877 ms | ≤ 8,000 | 12,458 | −4.7% | solver and games unchanged | **FAIL, pre-existing (B-6 F-1)** |
| core maths (evaluator, equity, payouts, settings, icm, multiway, nashChart, preflop) | | | | +10% to +50% "REGRESSION" | main tree same host: median +4.8%, no consistent sign | host speed (see above) |

Other checks:
- No page errors in any run.
- No budget is left without a result: the dropped `pushfoldMulti.2` keys were the only stale ids.
- `bundle.num.js` stays unbudgeted on purpose (`_doc`).

## 2. Bundle savings from the B-67 cash removal

The spec's units are vite's (kB = 1000; raw = characters as vite reports them). The bench's units are KiB of bytes. Both are given below.

| | origin/main | FIX-2 | delta | spec AC |
|---|---|---|---|---|
| `index.js` (vite units) | 189.09 / 63.81 kB | 181.99 / 61.22 kB | **−7.10 / −2.59 kB** | ≥ −6.5 / −2.3, and ≤ 182.5 / 61.4: **met** |
| `index.js` (bench, KiB) | 186.06 / 62.31 | 179.00 / 59.78 | −7.06 / −2.53 | |
| `index.css` | 12.22 / 3.63 kB | 12.22 / 3.63 kB | 0 (identical file) | ≤ +0.1 kB gz: met |
| Default view (Trainer tab, first load; Playwright request log) | 12 files, 272.80 / 98.16 KiB | 11 files, 266.42 / 95.65 KiB | **−6.38 / −2.51 KiB, −1 request** | |
| All chunks (incl. worker, lazy tabs) | 726.7 / 284.4 KiB | 725.7 / 284.6 KiB | −1.0 / +0.2 KiB | |

Notes:
- **The cash removal itself.** The spec's scratch build with only the B-67 deletions measured −7.5 kB raw / −2.8 kB gz.
- **Where it went.** About 0.4 kB gz of `lib/trainer.ts` moved into DrillTab (the expected re-base). The rest of FIX-2 adds about 0.2 kB gz to `index`.
- **Users.** Every visitor's first load is about 2.5 KiB gz lighter.
- **Repository total.** It is flat, because the new features (B-64 field rows, B-74(b) placeholders, B-20/B-23 rules) are about the same size as the deleted cash code.
- **F-3 verified.** The default drill view no longer fetches `drillTable.js` (main fetched it via the static edge in DrillRun). `drillTableSpot.js` is fetched only by a table-mode run.

## 3. Findings

**F-1 — Medium (bench defect, fixed in `bench/app.bench.mjs:150`). The HU cold-solve bench was fooled by the B-74(b) placeholder.**
- **Cause.** The bench waited for `getByText(/SB shove/)`. The new HU placeholder (`SolverTab.tsx:80`, `<GridPlaceholder title="SB shove" …>`) matches that text immediately, so:
  - `app.pushfold.coldSolve` read 46.7 ms, only the click;
  - the HU solve was still running in the worker when the multiway solve started, so `app.pushfoldMulti.coldSolve` absorbed it (1,333 ms, +60%).
- **Fix.** The bench now waits for the result heading `/SB shove — /` (`SB shove — x% (10bb)`).
- **Re-run.** 838 ms / 828 ms, which matches B-58-perf (823 / 833).
- **Hand-off.** QA scripts that wait for HU results with a bare `/SB shove/` text match would have the same problem. A grep found none: the scripts use `h3.pf-shove`, the Study title or count placeholders.

**F-2 — Low (B-58 perf F-7, now measured). Satellite drill: fast answers still hit a solve.**
- **Bench result.** `app.drill.satellite.next` (100 players, bubble, custom ICM, worst Space → next of 6 hands, 3 s on each feedback) = 20–25 ms. That is well within the 500 ms budget: at a 3 s reading time the pre-solve always finishes.
- **Probe at shorter feedback times.** 3 runs × 8 hands on the FIX-2 build, worst Space → next spot:
  - 3 s: all hands 10–20 ms;
  - 1 s: 2 of 24 hands at 411 / 966 ms;
  - 0.3 s: 8 of 24 hands at 0.47–2.46 s.
- **Cause.** Satellite scenario spots are uncached and often give fewer than `handsPerSolve('icm') = 3` reports (B-58 F-7: 10 of 24 seeds). A fast player outruns a single pre-solve.
- **Scale.** The cost is per hand, not per field size: `drill.satellite.generate` is 0.3 ms, and the solve is about 2 s cold.
- **Proposed fix (not FIX-2 scope, for B-25 / cooperative cancel or a later drill package).** For satellite spots, keep two solves in flight (pre-solve depth 2) when the last solve returned fewer than 3 hands.

**F-3 — Low (budget headroom). `bundle.study.js` (worker study chunk) is at 99.1% raw / 99.5% gz of 8.1 / 3.9 KB.**
- **Growth.** +0.43 / +0.17 KB from B-20 (`allSeated` in `studyGames`, which pulls `allSeated` / `paidCount` from tournament.ts into the worker chunk). That is within the spec's "+0.5 KB gz within current budgets".
- **Risk.** The next study change will fail the budget.
- **Proposal.** Re-base at 1.15× = 9.2 / 4.5 KB with a written reason in the next package that touches `lib/study.ts`. It is not re-based here, because the spec's rule for this round is "within current budgets".
- **Related.** `bundle.icm.2.js` (95% / 92%) is close as well.

**F-4 — Info (budgets added).** `bench/budgets.json` now has:
- the new chunk budgets at 1.15× of measured: `drillTableSpot.js` 0.89 / 0.54, `SolverTab.css` 0.22 / 0.19, `NashChart.css` 0.72 / 0.45;
- `drillTable.css` 0.19 / 0.16. This chunk is the "lazy table CSS" from the B-58 QA fixes; it shipped after B-58-perf and had no budget;
- `app.drill.satellite.next` ≤ 500 ms.

The reasons are appended to `_doc_fix2`. The developer's DrillTab re-base (38.5 / 14.9) and moduleStore re-key (6.6 / 3.2, `pushfoldMulti.2` keys dropped) were verified against the real build. The chunk names match the spec, so no mapping is needed.

**F-5 — Info. `drillTable.css` is still fetched in the default (random) drill view.**
- **Size.** 0.13 KiB gz. One extra request, although `drillTable.js` is no longer fetched (F-3 of B-58 done).
- **Cause.** Vite attaches the table CSS to a chunk on the random path. This also happens on main, so it is pre-existing.
- **Proposal.** Negligible. If it matters later, import the CSS from `DrillTable.tsx` only, or inline it into DrillTable's chunk.

**F-6 — Info (bench method, B-58 perf F-8 / P3-1b perf F-6 implemented).** Changes:
- **`host.alloc.control`** (`bench/core.bench.ts`). Builds a ~1 MB object graph, JSON round-trips it, and streams a 64 MB Float64Array. No project code, no budget.
- **`host.loadavg.core`** (at core start) and **`host.loadavg.app`** (median of the per-run 1-minute load averages, with min / max in the note).
- **App `RUNS` 3 → 5.**
- **`check.mjs`:**
  - `host.*` ids are never flagged as regressions;
  - a timing REGRESSION that does not exceed the worst control slowdown + 10% is tagged `REGRESSION (host?)`;
  - a `host:` summary line prints the control slowdown and the load averages.

The new control already showed its value in this round:
- **Contended run** (load 2.8): `host.cpu.control` 122 ms (it read the same on the quiet run), `host.alloc.control` 71.6 ms.
- **Quiet run** (load 0.55): `host.cpu.control` 125 ms, `host.alloc.control` 58.6 ms (−18%).
- **Same pair of runs:** `equity.2way` went 1.57 M → 1.81 M/s (+15%), which the alloc control tracked and the integer loop did not.

Limits:
- `host.alloc.control` has no previous value yet; B-58-perf predates it. From the next round on it takes part in the "(host?)" rule.
- Even so, deltas on sub-0.1 ms micro-benches swing ±50–300% run to run (`settings.keystroke.N10000`). An interleaved origin/main A/B is still the only reliable check for those.

**F-7 — Info. The host is about 20% slower than on the B-58 day** (`host.cpu.control` 125 vs 104 ms, on main as well).
- The core time budgets keep their ≥ 1.25× headroom.
- `nashChart.build.9max.bb` is 59–62 s against an 80 s budget.
- If the slower VM persists, the closest time budgets (`pushfold.solve.*` 900–1,031 ms / 1,400; `study.compare` 8.2–8.9 s / 11 s) will start warning first. That is the host, not code.

## 4. Scale review of the FIX-2 code

| path | complexity | measured | verdict |
|---|---|---|---|
| `allSeated` / `allSeatedMsg` (tournament.ts) | O(1) | — | ok |
| `drillConfigErrors` early return (B-23) | O(1); skips `gameFromSettings` for seated satellites | cheaper | ok |
| DrillTab stage options: `allSeated(drillStageSettings(...))` per option per render | 4 stages × 3 shallow spreads (payouts shared, not copied) | negligible | ok |
| `tablePlan` seated check | O(1) before the plan | 0.020 ms = main | ok |
| `fieldRows` (icm.ts, B-64) | O(G) with G ≤ MAX_FIELD_GROUPS, memoised on `parsed.others` / `shown` | < 0.01 ms | ok (spec "< 1 ms") |
| `groupMerge` in merged ICM evaluation | one `slice()` of `groupOf` (G entries) per result | — | ok, payload + G numbers |
| `sessionReport` worst filter (B-65c) | same O(n log n), one extra comparison | `drill.report.1000` 1.6 ms (main 2.6, noise) | ok |
| GridPlaceholder | 169 static spans, `memo`, rendered only until the first result | TBT 0 | ok |
| Lazy `drillTableSpot` (F-3) | one `memoImport` per session | random path: one fewer chunk | ok |
| B-67 deletions | `parseRange` ×5 at startup removed | Ranges tab −14% in A/B | ok |
| Data / Supabase | no schema change, no new queries; `drill_results` no longer read or written | — | ok |

## 5. Changes made by this review (bench / qa only, no `src/` edits)

- `bench/app.bench.mjs`:
  - F-1 fix (HU result wait);
  - `RUNS` 5;
  - per-run `loadavg`;
  - new satellite block (fresh context per run) → `app.drill.satellite.first` (info) and `app.drill.satellite.next`;
  - `host.loadavg.app`.
- `bench/core.bench.ts`: `host.loadavg.core`, `host.alloc.control`.
- `bench/harness.ts`: `Unit` gains `'load'`.
- `bench/check.mjs`: control-aware "(host?)" tag, `host.*` excluded from regressions, `host:` summary line.
- `bench/budgets.json`: the F-4 budgets and the `_doc_fix2` note.
- `qa/reports/FIX-2-perf/bench-results.json`: saved results (core from the quiet re-run, app from the post-fix run).

All scratch files are deleted: the origin/main export and build, the A/B scripts and the logs.
