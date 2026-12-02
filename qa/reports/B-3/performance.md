# B-3 performance review — multiway push/fold (feat/B-3-pushfold-multiway)

Container: 4 vCPU Xeon 2.1 GHz, Node 22, headless Chromium, preview port 4176. Command: `BENCH_PREV=B-2-simplify npm run bench -- B-3` (run twice; table = 2nd run, saved in `qa/reports/B-3/bench-results.json`). src/ not modified.

**Verdict: 1 budget FAIL (new benchmark, F-1, High). All other budgets pass, incl. the 4 new multiway solve budgets (10-25x headroom). No real regressions vs B-2-simplify: every >10% delta flips sign between the two runs (equity.2way −29.7% → +17.4%, settings.keystroke/validate sub-ms, tab TTIs 25-45 ms, matrix.retained GC noise, icm.report.N9.bubble151 within the known 128-210 ms spread).**

## Bench changes (bench/ only)
- `bench/app.bench.mjs`: chunk-id collision fix — Rollup now emits two `icm-*.js` chunks (1.97 KB main-thread field helpers shared by IcmTab/SolverTab/index; 10.9 KB worker ICM). Both were recorded as `bundle.icm.js`, producing a bogus −81.9% delta. Same-name chunks are now ordered by size; extras get `.2`, `.3` (`bundle.icm.2.js`).
- New: `app.pushfoldMulti.icm100k.sliderTbt` (ICM mode with the saved 100k-field settings, 10 stack-slider ticks, total blocking time) and `app.pushfoldMulti.icm100k.solve` (UI solve, 100k field top20).
- `bench/budgets.json`: budgets for the above (TBT ≤ 50 ms, solve ≤ 8 s spec) and `bundle.icm.2.js` (3 KB / 1.5 KB gz).

## Benchmarks
| benchmark | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| evaluator.7card | 8,218,470 ops/s | ≥ 4,500,000 | 7,004,886 | +17.3% | ok |
| equity.2way.hand-vs-range | 2,262,793 ops/s | ≥ 1,000,000 | 1,927,015 | +17.4% | ok |
| equity.6way.ranges | 325,321 ops/s | ≥ 180,000 | 292,092 | +11.4% | ok |
| pushfold.matrix.load | 3.83 ms | ≤ 12.00 | 4.21 | -9.0% | ok |
| pushfold.matrix.retained | 0.207 MB | ≤ 0.500 | 0.129 | +60.5% REGRESSION | ok |
| pushfold.solve.5bb | 836 ms | ≤ 1,400 | 868 | -3.6% | ok |
| pushfold.solve.10bb | 743 ms | ≤ 1,400 | 816 | -9.0% | ok |
| pushfold.solve.20bb | 746 ms | ≤ 1,400 | 864 | -13.7% | ok |
| pushfold.solve.40bb | 788 ms | ≤ 1,400 | 801 | -1.7% | ok |
| payouts.generate.top20.N10 | 0.004 ms | ≤ 0.050 | 0.005 | -22.8% | ok |
| payouts.generate.top20.N100 | 0.003 ms | ≤ 0.050 | 0.004 | -21.1% | ok |
| payouts.generate.top20.N1000 | 0.023 ms | ≤ 0.200 | 0.027 | -15.6% | ok |
| payouts.generate.top20.N10000 | 0.217 ms | ≤ 1.00 | 0.281 | -22.8% | ok |
| payouts.generate.top20.N100000 | 1.47 ms | ≤ 5.00 | 2.60 | -43.6% | ok |
| settings.json.size.N10000 | 0.350 KB | ≤ 50.00 | 0.350 | 0.0% | ok |
| settings.validate.N10000 | 0.120 ms | ≤ 0.500 | 0.100 | +19.9% REGRESSION | ok |
| settings.serialize.N10000 | 0.002 ms | ≤ 1.00 | 0.002 | -1.5% | ok |
| settings.deserialize.N10000 | 0.080 ms | ≤ 1.00 | 0.093 | -14.2% | ok |
| settings.keystroke.N10000 | 0.038 ms | ≤ 1.00 | 0.041 | -7.5% | ok |
| settings.json.size.N100000 | 0.352 KB | ≤ 500 | 0.352 | 0.0% | ok |
| settings.validate.N100000 | 0.369 ms | ≤ 2.00 | 0.416 | -11.2% | ok |
| settings.serialize.N100000 | 0.001 ms | ≤ 6.00 | 0.002 | -13.7% | ok |
| settings.deserialize.N100000 | 0.372 ms | ≤ 6.00 | 0.404 | -7.8% | ok |
| settings.keystroke.N100000 | 0.359 ms | ≤ 6.00 | 0.415 | -13.5% | ok |
| payouts.parsePaste.10k-lines | 2.82 ms | ≤ 8.00 | 3.32 | -15.0% | ok |
| icm.malmuthHarville.N3 | 0.027 ms | ≤ 0.050 | 0.033 | -17.7% | ok |
| icm.malmuthHarville.N6 | 0.035 ms | ≤ 0.100 | 0.039 | -8.5% | ok |
| icm.malmuthHarville.N9 | 0.228 ms | ≤ 0.500 | 0.241 | -5.5% | ok |
| icm.finalTable.N9.payouts20000 | 0.720 ms | ≤ 2.00 | 0.906 | -20.5% | ok |
| icm.exact.N16 | 6.52 ms | ≤ 15.00 | 7.49 | -13.0% | ok |
| icm.largeField.approx.N1000 | 55.24 ms | ≤ 120 | 62.45 | -11.6% | ok |
| icm.tableField.N9.left1000 | 2.80 ms | ≤ 8.00 | 3.52 | -20.4% | ok |
| icm.tableField.N9.left5000 | 21.92 ms | ≤ 45.00 | 27.82 | -21.2% | ok |
| icm.tableField.N9.left50000 | 30.81 ms | ≤ 80.00 | 38.50 | -20.0% | ok |
| icm.bfMatrix.N9 | 1.96 ms | ≤ 4.00 | 2.36 | -16.9% | ok |
| icm.report.N9.bubble151 | 149 ms | ≤ 300 | 147 | +1.4% | ok |
| icm.report.N9.bubble1501 | 91.89 ms | ≤ 300 | 112 | -18.1% | ok |
| icm.report.N10.matrixBoundary256 | 147 ms | ≤ 300 | 183 | -20.0% | ok |
| icm.report.N8.realistic.bubble101 | 262 ms | ≤ 700 | 330 | -20.4% | ok |
| icm.report.N8.realistic.bubble1501 | 122 ms | ≤ 1,200 | 167 | -27.0% | ok |
| icm.report.N9.left50000 | 157 ms | ≤ 300 | 194 | -18.9% | ok |
| multiway.solve.9max.chipEV | 304 ms | ≤ 3,000 | — | — | ok |
| multiway.solve.9max.chipEV.pko | 716 ms | ≤ 3,000 | — | — | ok |
| multiway.solve.9max.icm.bubble151 | 254 ms | ≤ 8,000 | — | — | ok |
| multiway.solve.9max.icm.pko.bubble1501 | 462 ms | ≤ 8,000 | — | — | ok |
| bundle.IcmTab.js.raw | 15.03 KB | ≤ 19.00 | 16.77 | -10.4% | ok |
| bundle.IcmTab.js.gzip | 5.64 KB | ≤ 7.50 | 6.27 | -10.0% | ok |
| bundle.SolverTab.js.raw | 13.64 KB | ≤ 16.00 | — | — | ok |
| bundle.SolverTab.js.gzip | 5.26 KB | ≤ 7.00 | — | — | ok |
| bundle.TournamentSettingsDrawer.js.raw | 10.59 KB | n/a | 10.59 | 0.0% | — |
| bundle.TournamentSettingsDrawer.js.gzip | 3.60 KB | n/a | 3.60 | -0.0% | — |
| bundle.equity-matrix.js.raw | 83.29 KB | ≤ 90.00 | 83.29 | 0.0% | ok |
| bundle.equity-matrix.js.gzip | 37.17 KB | ≤ 40.00 | 37.17 | 0.0% | ok |
| bundle.icm.js.raw | 10.86 KB | ≤ 13.00 | 10.83 | +0.2% | ok |
| bundle.icm.js.gzip | 5.03 KB | ≤ 6.00 | 4.97 | +1.0% | ok |
| bundle.icm.2.js.raw | 1.97 KB | ≤ 3.00 | — | — | ok |
| bundle.icm.2.js.gzip | 1.05 KB | ≤ 1.50 | — | — | ok |
| bundle.index.js.raw | 177 KB | ≤ 200 | 178 | -0.8% | ok |
| bundle.index.js.gzip | 59.00 KB | ≤ 65.00 | 59.46 | -0.8% | ok |
| bundle.index.css.raw | 4.60 KB | ≤ 6.00 | 4.60 | 0.0% | ok |
| bundle.index.css.gzip | 1.63 KB | ≤ 2.00 | 1.63 | 0.0% | ok |
| bundle.pushfoldMulti.js.raw | 8.75 KB | ≤ 12.00 | — | — | ok |
| bundle.pushfoldMulti.js.gzip | 4.09 KB | ≤ 5.00 | — | — | ok |
| bundle.worker.js.raw | 5.44 KB | ≤ 8.00 | 5.01 | +8.6% | ok |
| bundle.worker.js.gzip | 2.63 KB | ≤ 4.00 | 2.44 | +7.8% | ok |
| app.firstLoad.tti | 70.40 ms | ≤ 300 | 85.30 | -17.5% | ok |
| app.firstLoad.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.Trainer.tti | 43.30 ms | ≤ 150 | 37.60 | +15.2% REGRESSION | ok |
| app.tab.Trainer.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.Ranges.tti | 43.40 ms | ≤ 150 | 56.10 | -22.6% | ok |
| app.tab.Ranges.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.Equity.tti | 25.80 ms | ≤ 150 | 35.80 | -27.9% | ok |
| app.tab.Equity.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.PushFoldSolver.tti | 29.50 ms | ≤ 150 | 24.70 | +19.4% REGRESSION | ok |
| app.tab.PushFoldSolver.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.tab.ICM.tti | 26.60 ms | ≤ 150 | 31.50 | -15.6% | ok |
| app.tab.ICM.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.worker.startup | 7.50 ms | ≤ 50.00 | 8.20 | -8.5% | ok |
| app.pushfold.coldSolve | 819 ms | ≤ 1,500 | 824 | -0.6% | ok |
| app.pushfoldMulti.coldSolve | 310 ms | ≤ 3,000 | — | — | ok |
| app.pushfoldMulti.icm100k.sliderTbt | 2,313 ms | ≤ 50.00 | — | — | FAIL |
| app.pushfoldMulti.icm100k.solve | 815 ms | ≤ 8,000 | — | — | ok |
| app.settings.drawerOpen | 35.00 ms | ≤ 150 | 36.50 | -4.1% | ok |
| app.settings.type100k.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |
| app.settings.storage100k | 0.352 KB | ≤ 500 | 0.352 | 0.0% | ok |
| app.firstLoad.tti.saved100k | 45.30 ms | ≤ 300 | 54.80 | -17.3% | ok |
| app.icm.result.field100k | 103 ms | ≤ 1,500 | 111 | -7.9% | ok |
| app.icm.result.field100k.tbt | 0.000 ms | ≤ 50.00 | 0.000 | — | ok |

## Scale review (CFR+ solver, src/lib/pushfoldMulti.ts) — scratch stress runs, Node

| scenario (9-max) | solve | of which payoffs | iterations/seat | note |
|---|---|---|---|---|
| chipEV uniform 5/10/20/40/100bb | 0.3-0.9 s | <1 ms | 40-280 | converges at all depths (100bb: 270/seat) |
| chipEV per-seat 3..60bb | 367 ms | 0 | 40-190 | |
| chipEV PKO per-seat bounties 0.5..30 | 531 ms | 0 | 50-380 | |
| ICM bubble 1000 field, uniform / per-seat | 249 / 288 ms | 47 / 137 ms | 40-90 | |
| ICM PKO 100k field, uniform | 987 ms | 655 ms | 50-90 | icmApprox=true |
| **ICM PKO 100k field, per-seat, itm** | **5.1 s** | **4.7 s** | 30-150 | icmApprox=true |
| same, forced to iteration cap (target 0) | **8.8 s** (nearBubble 7.9, bubble 6.7) | 4.7 s | 8x1000 | over the 8 s spec |
| any spot at iteration cap (8x1000) | 2.6-2.7 s | — | | CFR+ core ≈ 0.33 ms/iteration at 9-max |

Complexity: payoffs = n + n(n−1) = 81 ICM evaluations at 9-max, each O(2^n · paid) exact or merged; CFR+ iteration O(nc · 169 · nnz) + O(169 · nc²) for fold values — fine for n ≤ 9. Seat-permutation outcomes are not enumerated (one-caller tree), good. Worker cache: ≤ 24 results × ~25-30 KB + key strings.

## Findings

**F-1 (High) — main-thread long tasks on every slider tick / setting change in ICM mode with big fields.** `src/components/MultiPushFold.tsx:40` `useMemo(() => gameFromSettings(settings, choice))` → `src/lib/pushfoldMulti.ts:551` `solverField(realisticField(...))` → `icmStates` (`pushfoldMulti.ts:480-489`) is a nested loop O(min(c0,k)·min(c1,k)) — O(paid²): 82 ms per call for 100k field (groups 30k/45k/25k, 15-20k paid), and `solverField` calls it repeatedly while merging (168 ms in Node). Plus `JSON.stringify(sg.game)` per render (`MultiPushFold.tsx:41`, 345 KB key, 2.5 ms). Browser: **2,313 ms TBT for 10 slider ticks** (budget 50). Breaks: any ICM user with a field ≥ ~10k (nearBubble 10k: ~73 ms/tick) dragging the stack slider or toggling PKO.
Fix (output-preserving): make `icmStates` stop as soon as `2^t · tuples > SOLVER_STATE_BUDGET` (add a `cap` argument / `icmStatesExceed(t, gs, paid, budget)`; loop bound ≤ budget/2^t = 1024 iterations), so `solverField` returns the identical field in <0.1 ms; or compute the tuple count in closed form. Optionally memoise `solverField` on (playersLeft, avgStackBb, paid, n) instead of on `choice`, and build the cache key from a hash of the payouts (or a settings revision) instead of stringifying 15-20k payouts per render. Regression test: `solverField` output identical on the bench grid (fields 1k..100k, all stages).

**F-2 (Medium) — worst-case ICM solve near/over the 8 s spec; no cancel/progress.** `pushfoldMulti.ts:212-227` `payoffs` with per-seat (distinct) stacks and 15k paid: 81 merged `icm()` evaluations ≈ 58 ms each = 4.7 s; the sorted-stack cache only helps uniform stacks. With slow convergence (iteration cap) total reaches 8.8 s. The worker is single-threaded and `computeLatest` cancel only drops the result, so a long solve also queues Equity/ICM-tab requests behind it.
Fix: (a) collapse equal-payout brackets (MTT tables pay ranges like 2,001-3,000 the same) before the DP — the state count scales with distinct payout levels, not places; (b) pre-truncate payouts that no table outcome can reach differently (places beyond what the table + field DP needs), or compute the field contribution once and reuse across the 81 evaluations (only table stacks change); (c) report progress per opener and terminate/restart the worker on cancel (or a dedicated solver worker). Add a bench `multiway.solve.9max.icm.pko.perSeat.left100k` (budget 8 s) to pin this.

**F-3 (Low) — 9-max ICM always collapses the field to 1 group.** `solverField` (`pushfoldMulti.ts:496`): with 2^9 table states, 2 groups need ~paid²/2 tuples → exceeds 2^19 for paid ≥ ~45; every bench/stress ICM spot showed `groups 1`. Performance-wise cheap, but it discards the 3-group "realistic" field the ICM tab uses (accuracy question for poker-critic). With F-2(a) bracket collapsing, 2-3 groups would fit the budget.

**F-4 (Low) — worker cache memory.** `worker.ts:26-27` LRU 24 entries keyed by `JSON.stringify(game)`: keys up to 345 KB (100k-field payouts) → up to ~8 MB of key strings plus ~24 × ~0.1 MB results. Bounded, acceptable; hash the key (e.g. FNV of the JSON) to cut it to <1 MB. Each request also structured-clones the payout array (fine).

**F-5 (Info) — convergence cost.** CFR+ ~0.33 ms/iteration at 9-max; 1,000-iteration cap per seat ⇒ ≤ 2.7 s CFR part. Exploitability check every 10 iterations costs 10%. Possible later: warm-start seat k from seat k+1's call ranges or from the cached solution at a nearby stack (slider ±0.5bb), and DCFR discounting; not needed for current budgets.

Bundle: index 177 KB (59 KB gz, −0.8%), SolverTab 13.6 KB, pushfoldMulti 8.8 KB (worker-only), worker 5.4 KB (+8.6%, multi branch). Equity matrix still lazy. Worker start-up 7.5-9 ms. Cold 8-max PKO solve from UI 310-347 ms.

## Optimizations done
None in src/ (out of scope this round). Bench-harness fix (chunk id collision) and two new app benchmarks only.
