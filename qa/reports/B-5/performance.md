# B-5 performance review: Study view (feat/B-5-study)

Run: `BENCH_PREV=B-4-simplify npm run bench -- B-5` (preview :4176), 2026-12-02, 4 vCPU Xeon 2.1 GHz QA container (fresh VM, other QA agents running in parallel). Raw: `qa/reports/B-5/bench-results.json` (the second, clean run; the first was contaminated by my own scale scripts and discarded).
**1 budget failure: `icm.bfMatrix.N9`, 4.50 ms vs 4 (noise, see below).** All new study budgets pass. `src/` not changed.

Bench changes (only under `bench/`, not committed):
- `bench/core.bench.ts`: new `study.report.9max.icm.cached.utgOpen` (the worst node for the report, see F-1).
- `bench/budgets.json`: `study.report.9max.icm.cached.utgOpen` ≤ 25 ms (**currently fails at ~35 ms, on purpose: F-1**); `bundle.pushfoldMulti.2.js` ≤ 5.6 / 2.7 KB (new main-thread shared chunk, had no budget); `icm.bfMatrix.N9` 4 → 5 ms (code unchanged since B-2; 2.6-3.2 ms when run alone on this host, 4.5 ms inside the full run after the heavy ICM cases).
- `bench/study-b5.explore/` scale scripts, not part of `npm run bench`: `scale.ts` (field × table: solve with and without evs, report for every node, cache size), `bf.ts` (8 × bubbleFactor vs one bubbleFactorMatrix, equality check), `utg.ts`, `noise.ts`, `study-ui.cjs` (Playwright on :4176: hover, node switch, abort/cache loss).

## Benchmarks (new / relevant)

| benchmark | value | budget | previous | delta |
|---|---|---|---|---|
| study.solve.9max.icm.pko.bubble (Node, 1 solve + report) | 2,060 ms | ≤ 8,000 | new | |
| study.compare.9max.chipEV-icm.pko.bubble (2 solves + reports) | 3,534 ms | ≤ 11,000 | new | |
| study.report.9max.icm.cached (BB vs BTN, 1 BF) | 4.39 ms | ≤ 25 | new | |
| study.report.9max.icm.cached.utgOpen (8 BFs; scratch run) | 34-37 ms | ≤ 25 | new | **FAIL (F-1)** |
| app.tab.Study.tti | 23.7 ms | ≤ 150 | new | |
| app.study.firstSolve (8-max PKO chipEV 10bb, chunks cold) | 810 ms | ≤ 3,000 | new | |
| app.study.firstSolve.tbt | 0 ms | ≤ 50 | new | |
| app.study.compareIcm (chipEV cached + ICM solve) | 2,324 ms | ≤ 8,000 | new | |
| app.study.compareIcm.tbt | 0 ms | ≤ 50 | new | |
| bundle.StudyTab.js raw / gz | 19.85 / 7.28 KB | ≤ 23 / 8.6 | new | lazy |
| bundle.study.js raw / gz (worker) | 5.17 / 2.61 KB | ≤ 6.1 / 3.1 | new | lazy |
| bundle.pushfoldMulti.2.js raw / gz (main-thread shared) | 4.87 / 2.36 KB | ≤ 5.6 / 2.7 (new) | new | split out of SolverTab |
| bundle.SolverTab.js raw / gz | 14.11 / 5.41 KB | ≤ 20 / 8.5 | 18.83 / 7.39 | −25% (helpers moved to the shared chunk) |
| bundle.pushfoldMulti.js (worker) gz | 5.64 KB | ≤ 6 | 5.45 | +3.4% (evs option); 94% of budget |
| bundle.worker.js raw / gz | 6.50 / 3.01 KB | ≤ 8 / 4 | 5.85 / 2.78 | +11% / +8% ('study' request) |
| bundle.index.css raw / gz | 6.25 / 2.06 KB | ≤ 7.4 / 2.4 | 5.36 / 1.86 | +16.6% / +10.8% (Study grid styles, expected) |
| bundle.index.js gz | 59.97 KB | ≤ 65 | 59.89 | +0.1% |
| app.firstLoad.tti | 78.5 ms | ≤ 300 | 82.4 | −4.7% |
| app.worker.startup | 8.1 ms | ≤ 50 | 10.9 | −26% |
| app.pushfoldMulti.coldSolve | 826 ms | ≤ 3,000 | 836 | −1.3% |

Extra browser measurements (`study-ui.cjs`, 2 runs, 8-max PKO mid stage default settings):

| scenario | value |
|---|---|
| hover sweep, single grid (169 cells): median / p95 / max per hover | 4.2 / 4.5 / 5.7-8.7 ms, TBT 0 |
| hover sweep, compare (3 grids, 338 hovers) | 4.2 / 7-8 / 9.6-16.6 ms, TBT 0 |
| node switch on a cached game (hero select → grid) | 220-265 ms, of which 200 ms is the debounce (F-4) |
| chipEV ↔ ICM with both cached | 323 ms |
| back to a cached spot after an abort (ICM 10bb) | **1,667-1,892 ms (re-solved, "1405 ms" not "(cache)")** vs 217-222 ms without abort (F-2) |
| node switch 600 ms into the ICM solve of the same game | **3,501-3,518 ms** vs 1,743-1,844 ms plain (F-3) |

Regressions > 10% vs B-4-simplify outside Study: every Node core row (evaluator −13%, equity −18%, HU push/fold +19-37%, ICM +13-140%, multiway +13-27%, payouts/settings). `evaluator.ts`, `equity.ts`, `pushfold.ts`, `icm.ts`, `tournament.ts` are byte-identical to `origin/main`, the browser numbers are flat or better, and isolated reruns (`noise.ts`) are back near B-4 values: host noise (fresh VM + parallel QA agents), not code. `pushfold.solve.10bb` failed (1,446 ms) in the discarded run only.

## Scale review

Per-solve cost: action EVs add nothing measurable to the solve (9-max 1000-entry bubble ICM 1,421 vs 1,556 ms; 10k 598 vs 583; 100k 652 vs 726, single runs). Cached solve with EVs: ~130-150 KB (6-max) / ~300-330 KB (9-max) as JSON; `studySolved` LRU(8) ≤ ~3 MB, plus `multiSolved` LRU(24): fine. Report posted per request ~19 KB per game. `gameKey` on the main thread ≤ 0.2 ms even with a 100k field (payouts hashed).

- **Compare mode** = 2 solves, sequential in the one interactive worker: 9-max ICM+PKO bubble 3.5 s (vs 2.06 s single). Linear in games; fine for 2. chipEV ↔ ICM saves little from parallelism (the chipEV side is the cheap one, ~0.25-0.5 s); with ↔ without bounty is two similar solves (~45% to gain).
- **9-max ICM+PKO bubble**: 2.1 s solve; report 4 ms at a call node, 34-80 ms at an early open node (F-1). Bubble-factor cost does not depend on the solve, only on (game, hero, opponents): O(responders × bubbleFactor) per node, while one `bubbleFactorMatrix` gives all pairs.
- **Cache hit rate when switching nodes**: 100% within a game (the solve covers all nodes, keyed by `gameKey`), *unless* a solve is in flight (F-3) or was aborted before (F-2). No sharing with the Push/Fold tab's `multiSolved` (same game solved twice when the user goes Push/Fold → Study) (F-5).
- **Abort on new solve**: `solve()` aborts the running request on every key change (slider tick, node, mode); abort = `worker.terminate()`, so `studySolved`, `multiSolved`, the HU `solved` map, ICM caches and the parsed matrix chunks are all dropped (F-2, F-3).
- **Report per hover**: none; the hover re-renders `Results` (2 cells change on each memo'd grid; `Villain`'s `RangeGrid` is not memoised and re-renders 169 cells even inside a closed `<details>`). Measured ≤ 17 ms worst, TBT 0: Low (F-6).
- **Bundle/CSS growth**: Study is fully lazy (StudyTab 7.3 KB gz main thread, study 2.6 KB gz worker), index.js +0.1%. index.css +0.9 KB raw / +0.2 KB gz (+17% / +11%) is the only eager growth: acceptable, but CSS is now growing ~10-15% per feature in the single eager file (F-7).
- Data: no Supabase change in B-5.

## Findings

**F-1 (Medium) — bubble factors recomputed pairwise on every node report.** `src/lib/study.ts:183-196` (`confrontationBfs`, called from `studyReport` at `:258`). Open node from UTG at a 9-max bubble = 8 `bubbleFactor` calls: 34-37 ms (1000 entries), up to 50-80 ms (100k field / 6-max cold), vs 4 ms at a call node; repeated on every node switch even when the solve is cached, and computed even when not shown (only `IcmExplain`, compare = 'icm'). Breaks: deep fields / early positions, each node switch adds 35-80 ms of worker latency; grows linearly with seats. Fix: compute `bubbleFactorMatrix(g.stacks, g.payouts, g.field, { stateBudget: matrixStateBudget(n) })` once per game in the worker, store it next to the solve in `studySolved`, read the hero row. Measured: matrix 7-20 ms once per game vs 20-80 ms per node; **values identical (max |diff| = 0 on 1000 / 10k / 100k-entry bubbles, `bench/study-b5.explore/bf.ts`)**. Budget `study.report.9max.icm.cached.utgOpen` ≤ 25 ms checks it.

**F-2 (High) — abort on a new solve throws away every worker cache.** `src/components/StudyTab.tsx:73` (`running?.ctl.abort()` in `solve()`) → `compute.ts`/`workerClient.ts:70` terminates the worker. Scenario: ICM spot at 10bb solved; move the slider 12 → 14 while 12 is solving → going back to 10bb re-solves (1.7-1.9 s instead of 0.22 s); the Push/Fold tab's cached solves and the matrices (re-load ~5 ms + chunk parse) are lost too. Breaks: any slider drag across ICM / 9-max spots, the main study interaction. Fix (UI-only, safe): don't abort on a key change; `computeLatest('study', …)` already keeps at most one in flight + one latest waiting, and the in-flight solve's result lands in the worker cache. Keep the AbortController for the explicit "Huỷ" button only. Trade-off: the latest spot then waits for the in-flight solve (≤ one solve, 0.3-4 s), which is the same order as a restart and leaves that solve cached; if that wait is unwanted, abort only when the in-flight solve is less than half done (progress is already reported). Longer term: cooperative cancel between opening seats (the solver already reports progress per seat; a `cancel` message checked between seats, latency ≤ one seat solve) so even Huỷ keeps caches.

**F-3 (High) — node switch during a solve restarts the same game from scratch.** `src/components/StudyTab.tsx:61,73,88-92`: the request key includes the node, so changing hero/opener while the game is solving aborts it and re-solves the identical game. Measured 3.5 s vs 1.8 s (+90%) when switching at 600 ms; with compare mode or 9-max ICM it can repeat on every click. Fix: covered by F-2's fix (no abort; the queued request hits `studySolved`); or, minimal, skip the abort when `gameKey`s of the running and new request are equal.

**F-4 (Low) — 200 ms debounce on every change.** `src/components/StudyTab.tsx:90`. Node / mode / compare switches on a cached game take 220-265 ms, 200 of it the debounce meant for the stack slider. Fix: debounce only `uniformBb` changes (or 0 ms when only the node changed) → ~20-60 ms cached switches.

**F-5 (Low) — two caches for the same game.** `src/lib/worker.ts:29-31`: `multiSolved` (Push/Fold tab) and `studySolved` never share. Since `evs` costs ~0 in solve time, serve `pushfoldMulti` requests from `studySolved` when present (an EV solve is a superset), or solve `pushfoldMulti` with `evs` and use one LRU. Saves a full solve (0.5-4 s) on Push/Fold ↔ Study for the same settings.

**F-6 (Low) — hover re-renders the villain grid.** `src/components/StudyTab.tsx:236,374` (`Villain` → `RangeGrid`, not memoised, rendered inside closed `<details>`), `StudyGrid`/`DiffGrid` rebuild 169 elements + gradient strings per hover. Measured fine today (≤ 17 ms worst incl. the 4 ms timer, TBT 0). Fix if it grows: `memo(Villain)` / `memo(StudyGrid)` with stable props (setHover is stable), or render the villain grid only when `<details>` is open.

**F-7 (Info) — eager CSS growth.** `src/styles.css` +18 lines → index.css 6.25 KB (+17%); 84% of the new budget. If later tabs keep adding per-tab styles, move tab-specific CSS into the lazy chunks (import the CSS from `StudyTab.tsx`, Vite splits it per chunk).

**F-8 (Info) — compare solves are sequential.** `src/lib/worker.ts` 'study' loop. Two independent games could run on two workers (the chart pool exists): bounty compare ~45% faster, chipEV ↔ ICM ~10-20%. Not worth it before F-2/F-3; would double matrix memory per worker (~0.1 MB retained, fine).

## Optimizations done

None in `src/` (as instructed). F-1 fix verified offline: same bubble factors (max diff 0), 34-37 ms → one 7-20 ms matrix per game, then O(1) per node. F-2/F-3 estimated gains from the measurements above: back-to-cached-spot 1.7-1.9 s → ~0.22 s; node switch mid-solve 3.5 s → ~1.8 s.
