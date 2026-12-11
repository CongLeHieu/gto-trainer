# FIX-3 (B-71 copy pass): performance check

Branch `fix/copy-pass` (HEAD c812c09), worktree /home/user/wt-fix-copy-pass, preview port 4176, 2026-12-11.
Command: `npm run bench` (core + `vite build --outDir bench/results/dist` + app bench), then
`BENCH_PREV=FIX-2-perf node bench/check.mjs FIX-3`. BENCH_PREV was needed: with no argument check.mjs picked
`T-B-perf` (all reports have the same mtime on a fresh checkout), and FIX-2-perf is the last round on main.
Host: load average 0.99 (core) and 0.94 (app); the host controls were not slower than in FIX-2
(cpu -14.0%, alloc -2.9%).

## Verdict

- **Selectors: OK.** Every app measurement ran. The table has 239 rows, check.mjs printed no "Budgets without a result" line,
  and the output has no timeout or page error. The swept selectors all resolved: `Giải` exact (HU cold solve,
  multiway cold solve, ICM 100k solve), the `Push/Fold` nav tab (per-tab TTI `app.tab.PushFoldSolver.*`, Nash chart)
  and `Preflop 15–60bb` exact (`app.study.preflop.*`). No bench fix is needed.
- **Budgets: 1 failure, already known and not caused by this change.** `drill.spot.9max.icm.pko.bubble.p90` = 9,283 ms
  against a budget of 8,000 ms. It measured 11,877 ms in FIX-2 and has failed since B-6 (perf B-6 F-1; the budgets `_doc` says it
  "stays over 8 s until a faster ICM payoff computation"). FIX-3 changes no solver code (below). All other budgets pass.
- **Bundles: no growth.** An exact build of `main` (089d547) compared with this branch: total -566 B raw / -175 B gzip.

## Bundle diff vs main (same vite build, chunks with changed size only)

| chunk | main raw | branch raw | Δ raw | Δ gzip |
|---|---|---|---|---|
| DrillTab.js | 38,507 | 38,551 | +44 | +1 |
| NashChart.js | 16,987 | 17,046 | +59 | +17 |
| index.js | 183,437 | 183,440 | +3 | +3 |
| SolverTab.js | 15,524 | 15,525 | +1 | -10 |
| DrillTable.js | 3,570 | 3,558 | -12 | -14 |
| StudyTab.js | 25,508 | 25,494 | -14 | -13 |
| SessionReport.js | 11,326 | 11,229 | -97 | -61 |
| PreflopStudy.js | 20,596 | 20,248 | -348 | -36 |
| PreflopStudy.css | 1,904 | 1,702 | -202 | -26 |
| **total (52 assets)** | 744,123 | 743,557 | **-566** | **-175** |

The shipped preflop grid (`dist/preflop/`) is byte-identical. Both icm chunks have the same sizes as on main.

## Benchmark table (selected rows; full table: `node bench/check.mjs` output, values in bench-results.json)

| benchmark | value | budget | previous (FIX-2-perf) | delta | status |
|---|---|---|---|---|---|
| drill.spot.9max.icm.pko.bubble.p90 | 9,283 ms | ≤ 8,000 | 11,877 | -21.8% | FAIL (known, B-6 F-1) |
| bundle.DrillTab.js.raw | 37.65 KB | ≤ 38.50 | 37.17 | +1.3% | ok (near budget, 97.8%) |
| bundle.DrillTab.js.gzip | 14.48 KB | ≤ 14.90 | 14.32 | +1.1% | ok (near budget, 97.2%) |
| bundle.study.js.raw | 7.99 KB | ≤ 8.10 | 8.02 | -0.4% | ok (near budget, 98.6%) |
| bundle.study.js.gzip | 3.87 KB | ≤ 3.90 | 3.88 | -0.4% | ok (near budget, 99.1%) |
| bundle.index.js.gzip | 59.86 KB | ≤ 65.00 | — | — | ok |
| app.firstLoad.tti | 80.0 ms | ≤ 300 | 105 | -23.5% | ok |
| app.tab.PushFoldSolver.tti | 28.2 ms | ≤ 150 | 24.8 | +13.7% REGRESSION (noise) | ok |
| app.pushfold.coldSolve | 834 ms | ≤ 1,500 | 838 | -0.5% | ok |
| app.pushfoldMulti.coldSolve | 827 ms | ≤ 3,000 | 828 | -0.1% | ok |
| app.pushfoldMulti.icm100k.solve | 324 ms | ≤ 8,000 | 323 | +0.6% | ok |
| app.study.preflop.first | 133 ms | ≤ 500 | 163 | -18.6% | ok |
| app.study.preflop.offGrid | 257 ms | ≤ 4,000 | 307 | -16.1% | ok |
| app.drill.firstSpot | 1,320 ms | ≤ 3,000 | 1,339 | -1.5% | ok |
| app.drill.satellite.first | 2,645 ms | n/a | 2,022 | +30.8% REGRESSION (noise) | — |
| app.nashChart.onDemand.6max | 4,857 ms | ≤ 12,000 | 5,878 | -17.4% | ok |
| multiway.solve.9max.chipEV.pko | 2,037 ms | ≤ 3,000 | 1,477 | +37.9% REGRESSION (noise) | ok |
| preflop.solve.peakMemory | 20.55 MB | n/a | 9.24 | +122% | — (noisy by design, perf P3-1a F-3) |

On the bundle rows, check.mjs compares with the FIX-2-perf build. The exact main-vs-branch diff above is the reference for
"did FIX-3 grow anything".

## Findings

- **F-1 (info) the flagged timing regressions are noise, not FIX-3.** `multiway.solve.9max.chipEV.pko` (+37.9%),
  `app.drill.satellite.first` (+30.8%), `app.tab.PushFoldSolver.tti` (+13.7%), `drill.table.plan` /
  `drill.satellite.generate` / `study.report.9max.icm.cached` (sub-ms, +18..26%). The `src/lib` diff only changes strings
  (NODE_LABELS, drill level copy, preflop titles, `workerErrorMessage` default `'Solve'` → `'Giải'`). Every solver
  benchmark has the same note as in FIX-2, meaning the same CFR+ iteration count and the same exploitability, so the work done is the same.
  The other multiway and preflop solves got 15-30% faster in the same run. No action.
- **F-2 (low, carried over) near-budget chunks.** `bundle.DrillTab.js` (97.8% raw / 97.2% gz; FIX-3 adds 44 B raw / 1 B gz)
  and `bundle.study.js` (98.6% / 99.1%; FIX-3 does not change it) were already near budget. The next DrillTab feature must
  go to DrillRun or a lazy chunk (process rule in budgets.json).
- **F-3 (low, bench tooling) previous-round selection.** On a fresh worktree, `node bench/check.mjs` with no
  BENCH_PREV compared against `T-B-perf` instead of `FIX-2-perf`, because all mtimes tie and T-B-perf has the greatest
  name. Set `BENCH_PREV=FIX-2-perf` (as done here) until FIX-3's results are on main.
  A possible fix is to order rounds by git commit date instead of mtime. Not done: not needed for this round.

## Optimizations

None. This is a copy-only change and nothing needed fixing.

## Files written

- qa/reports/FIX-3/bench-results.json (written by `node bench/check.mjs FIX-3`, the usual way bench/ records a round;
  FIX-2-perf committed its own the same way). Not committed.
- qa/reports/FIX-3/perf.md (this report). Not committed.
- bench/results/ (core.json, app.json, dist/) are gitignored scratch output.
