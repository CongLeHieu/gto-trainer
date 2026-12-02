# B-2 performance review: ICM engine and ICM tab

Branch `feat/B-2-icm` (HEAD 1fc3945), worktree `/home/user/wt-B-2`. Container: 4 vCPU Intel Xeon @ 2.1 GHz, Node 22, headless Chromium, preview on port 4176.
Command: `BENCH_PREV=B-1-simplify npm run bench -- B-2`. Raw results are in `qa/reports/B-2/bench-results.json`. **0 budget failures.**

Run-to-run noise on this VM is large. Other QA agents were running at the same time. For example, `icm.report.N9.left50000` measured 124, 128, 138 and 210 ms across four runs, and `evaluator.7card` measured 4.34 M to 6.0 M ops/s. In my first run, `evaluator.7card` (4.34 M) and `equity.2way` (0.90 M) fell below their budgets. I then ran the B-1 baseline code (`git archive d1e5a36`) and B-2 in alternation on the same machine. They gave the same numbers (evaluator 5.9 M vs 6.0 M / 5.6 M vs 5.9 M ops/s; pushfold 10bb 968 vs 1099 / 1031 vs 1037 ms). `evaluator.ts`, `equity.ts`, `pushfold.ts` and `cards.ts` have no diff since d1e5a36. **These are not code regressions.**

## Benchmark table (final run, previous = B-1-simplify)

| benchmark | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| evaluator.7card | 5,610,152 ops/s | ≥ 4,500,000 | 6,578,154 | -14.7% (noise, see above) | ok |
| equity.2way.hand-vs-range | 1,651,516 ops/s | ≥ 1,000,000 | 1,380,378 | +19.6% | ok |
| equity.6way.ranges | 256,875 ops/s | ≥ 180,000 | 236,780 | +8.5% | ok |
| pushfold.matrix.load | 5.52 ms | ≤ 12 | 5.65 | -2.2% | ok |
| pushfold.solve.10bb | 851 ms | ≤ 1,400 | 1,166 | -27.0% | ok |
| pushfold.solve.40bb | 830 ms | ≤ 1,400 | 995 | -16.5% | ok |
| payouts / settings.* (12 ids) | all within budget | | | ±noise on µs-scale values | ok |
| icm.malmuthHarville.N3 | 0.020 ms | ≤ 0.05 | — | new | ok |
| icm.malmuthHarville.N6 | 0.036 ms | ≤ 0.1 | — | new | ok |
| icm.malmuthHarville.N9 | 0.225 ms | ≤ 0.5 | — | new | ok |
| icm.finalTable.N9.payouts20000 | 0.740 ms | ≤ 2 | — | new | ok |
| icm.exact.N16 | 7.09 ms | ≤ 15 | — | new | ok |
| icm.largeField.approx.N1000 (MC) | 38.8 ms | ≤ 80 | — | new | ok |
| icm.tableField.N9.left1000 | 2.53 ms | ≤ 8 (was 5) | — | new | ok |
| icm.tableField.N9.left5000 | 19.8 ms | ≤ 45 | — | new | ok |
| icm.tableField.N9.left50000 (merged) | 9.09 ms | ≤ 20 | — | new | ok |
| icm.bfMatrix.N9 | 1.68 ms | ≤ 4 | — | new | ok |
| icm.report.N9.bubble151 | 123 ms | ≤ 300 (was 200) | — | new | ok |
| icm.report.N9.bubble1501 | 28.9 ms | ≤ 60 | — | new | ok |
| **icm.report.N10.matrixBoundary256** (added) | **814 ms** | ≤ 1,500 | — | new, see F-1 | ok |
| icm.report.N9.left50000 | 124 ms | ≤ 300 (was 200) | — | new | ok |
| bundle.index.js raw / gzip | 178 / 59.3 KB | ≤ 200 / 65 | 177 / 59.2 | +0.2% / +0.1% | ok |
| bundle.index.css raw / gzip | 4.28 / 1.54 KB | ≤ 6 / 2 | 3.63 / 1.39 | +17.9% / +10.9% (ICM table and heatmap styles, expected) | ok |
| bundle.worker.js raw / gzip | 5.01 / 2.44 KB | ≤ 8 / 4 | 4.89 / 2.39 | +2.5% | ok |
| bundle.IcmTab.js raw / gzip | 10.15 / 3.94 KB | ≤ 12 / 5 | — | new lazy chunk | ok |
| bundle.icm.js raw / gzip | 5.42 / 2.56 KB | ≤ 7 / 3 | — | new lazy chunk | ok |
| bundle.equity-matrix.js raw / gzip | 83.3 / 37.2 KB | ≤ 90 / 40 | same | 0% | ok |
| app.firstLoad.tti / tbt | 82 ms / 0 | ≤ 300 / 50 | 117 / 0 | -30% | ok |
| app.tab.{Trainer,Ranges,Equity,PushFold}.tti | 52 / 51 / 26 / 28 ms | ≤ 150 | 55 / 58 / 48 / 37 | improved (noise) | ok |
| app.tab.ICM.tti / tbt | 29.2 ms / 0 | ≤ 150 / 50 | — | new | ok |
| app.worker.startup | 8.0 ms | ≤ 50 | 14.0 | -43% | ok |
| app.pushfold.coldSolve | 839 ms | ≤ 1,500 | 858 | -2.2% | ok |
| app.icm.result.field100k / tbt | 821 ms / 0 | ≤ 1,500 / 50 | — | new | ok |

Main-thread blocking is 0 ms on every tab, including the 100k-field ICM computation, because all the maths runs in the worker. The ICM engine adds **+0.1 KB gzip to the first-load bundle**. Its UI and math ship in lazy chunks: the IcmTab chunk, plus an icm chunk that the worker loads with `import()` on demand.

## Are the new ICM budgets sensible?

Mostly yes. Time budgets are about 1.5–2x the medians I observed, and size budgets about 1.2x. I made three changes because their headroom was below the noise:
- `icm.report.N9.bubble151`: 200 → 300 ms. I observed 123–207 ms, so it would have been flaky.
- `icm.report.N9.left50000`: 200 → 300 ms. I observed 124–210 ms.
- `icm.tableField.N9.left1000`: 5 → 8 ms. I observed 2.5–4.3 ms.

The original benchmarks did not cover the slowest case a user can reach. I added `icm.report.N10.matrixBoundary256` with a budget of 1500 ms (F-1). Its 1500 ms budget only records today's cost; it is not a target. Once F-1 is fixed it should drop to ≤ 300 ms.

## Scale review (src/lib/icm.ts, src/components/IcmTab.tsx)

Cost model: one exact evaluation costs about 2^t × R × t inner steps, where R = min(m+1, k) DP rows. That is about 4 ns per step here. Memory is O(2^t + t + m): two rows of 2^t probabilities, plus the payout and tail arrays.

- **Exact equity.** Budget 2^22 states with t ≤ 10 seats in the UI. The worst case is about 40 M steps, under 200 ms. Memory is tiny: 3 × 2^10 doubles plus 2 × (t+m) doubles, at most 1.6 MB at a 100k field. Plain lists use exact up to 18 players: 40 ms at n=18. Nothing grows factorially.
- **Merged fallback.** Each player is evaluated with the other table players merged into the field: 2 × R steps per evaluation. Cost is linear in k and m. For the 100k-field report it takes 124 ms; for 1M (library limit `MAX_OTHERS`) it takes 1.04 s (F-4). Error compared with exact, measured on 10 seats with distinct stacks:

  | paid places | max bubble-factor error | max relative equity error |
  |---|---|---|
  | 16 | 0.030 | 2.05% |
  | 64 | 0.019 | 1.03% |
  | 143 | 0.012 | 0.60% |
  | 257 | 0.009 | 0.39% |
  | 1500 | 0.003 | 0.10% |

- **Monte Carlo above 18 players.** It does about 4 M key draws per run, with a 200-sample floor. Measured times:

  | players | time | std err (% of pool) |
  |---|---|---|
  | 19 | 77 ms | 0.088% |
  | 1,000 | 44 ms | 0.090% |
  | 10,000 | 228 ms | 0.085% |
  | 100,000 | 2.9 s | 0.067% |

  At 100k players the 200-sample floor plus a full O(n log n) sort per sample dominates (F-5). The UI cannot reach this path: it has at most 10 seats and aggregates the field.
- **Worker memory.** At most about 2 MB live per ICM request at UI limits. Peak RSS of the Node process was 171 MB at a 100k field and 187 MB at 1M, mostly baseline from vite-node and V8. The allocation churn is in F-4.
- **Bubble-factor matrix.** It runs 1 + t(t−1) evaluations, so 91 at t=10. Its state budget (2^18) limits the size of one evaluation, not the total work. That causes F-1.

## Findings

### F-1 Medium: the exact bubble-factor matrix takes about 0.8–1 s in a case users can reach, then drops to about 20 ms for one more paid place
- **Where:** `src/lib/icm.ts:337-355` (`bubbleFactorMatrix`), `src/lib/icm.ts:377` (`MATRIX_STATE_BUDGET = 1 << 18`) and `src/lib/icm.ts:171-174` (`fieldMode`).
- **Complexity:** total work is (1 + t(t−1)) × 2^t × R × t. The budget only checks 2^t × R. At t=10 with R=256 that is 91 × 1024 × 256 × 10 ≈ 240 M steps.
- **Scenario:** 10 seats, 266+ players left, 256 paid. One example is a 1,700–2,000-entry MTT on a top-15% curve, near the bubble with a 10-handed table. The bench case `icm.report.N10.matrixBoundary256` measures 814 ms; I saw up to 961 ms. With 257 paid places it switches to merged and takes about 20 ms (measured 22 ms). Main-thread blocking stays 0. However, the single worker is busy for about 1 s on every debounced edit, which also delays push/fold and equity requests (see F-3).
- **Proposed fix (src/, for the developer):**
  - Use a work-based budget for the matrix: `(1 + t*(t-1)) * icmStates(t, m, k) * t <= MATRIX_WORK` (about 6e7 steps ≈ 250 ms), or pass `MATRIX_STATE_BUDGET / t²` per evaluation.
  - At t=10 this puts the exact/merged switch at about 64 paid places. The table above shows the merged bubble-factor error there is ≤ 0.02. The poker-critic should confirm that this tolerance is acceptable.
  - Also add F-2 (memo) and, optionally, split the pair evaluations across 2–4 workers (`navigator.hardwareConcurrency`). They are independent, so this gives up to 4x.

### F-2 Low/Medium (quick win, prototyped): the matrix re-solves identical stack sets, and the ICM tab pre-fills every seat with the same stack
- **Where:** `src/lib/icm.ts:282-296` (`pairStates`) and `src/lib/icm.ts:337-355`. The pre-fill is in `src/components/IcmTab.tsx:28-29` (`Array(seats).fill(s.avgStackBb)`).
- **Issue:** ICM equity depends only on the multiset of stacks. When stacks are equal, the outcomes of every all-in pair are permutations of the same multiset. The engine still runs 91 full DPs where 2 are enough.
- **Prototype:** I wrote it in the scratchpad only; src/ is unchanged. Inside `bubbleFactorMatrix`, `evaluate` is memoised by the sorted stack key and the result is permuted back to seat order.

  | case | before | after | max relative bubble-factor difference |
  |---|---|---|---|
  | t10, 256 paid, all stacks equal (pre-fill) | 452 ms | 19 ms (24x) | 0 |
  | t10, 256 paid, distinct stacks | 799 ms | 667 ms | 2.1e-15 |
  | bench bubble151 | 136 ms | 117 ms | 7.3e-15 |
  | bubble151 with 2 tied stacks | 126 ms | 91 ms | 5.0e-14 |
  | final table of 9, no field | 1.7 ms | 1.6 ms | 5.2e-14 |

  The only differences are floating-point summation order, at most 5e-14 relative. **Proposed tolerance for the regression test: 1e-12.**

### F-3 Low: superseded ICM requests are not coalesced or cancelled
- **Where:** `src/components/IcmTab.tsx:94-104` (150 ms debounce, stale results ignored) and `src/lib/compute.ts` (single worker, FIFO, no cancellation).
- **Scenario:** a user types a stack one digit at a time, more than 150 ms apart, in the F-1 case. Each keystroke queues a full report of up to about 1 s. Results that will be thrown away are computed in order, so latency grows with each keystroke. A push/fold solve (about 0.85 s) queued alongside waits behind them too.
- **Fix:** keep at most one ICM request in flight in IcmTab (or compute.ts) and send only the latest inputs when it resolves (latest wins). Also skip the 150 ms debounce for the first computation when the tab opens: it adds directly to `app.icm.result.field100k`.

### F-4 Low: the merged and field paths allocate O(t+m) per evaluation even though only k paid places matter
- **Where:** `src/lib/icm.ts:90-94` (`payTable(payouts, t + m)`), `src/lib/icm.ts:128-129` (`tail` of length n+1, rebuilt for each evaluation), and `src/lib/icm.ts:286` (`payTable` rebuilt per pair).
- **Scenario:** with the field at the library limit `MAX_OTHERS` = 1M and 10 seats, one report runs about 145 evaluations. Each allocates and scans two arrays of about 8 MB, roughly 2 GB of churn. The report takes 1.04 s, against 0.29 s at a 100k field. The UI's 100k cap keeps this to about 0.3 s.
- **Fix:** size `pay` and `tail` to `min(n, k)`; `tail[d]` is 0 for d ≥ k. Build the payout table once per report and pass it down. The output is unchanged because the extra entries are all zeros.

### F-5 Low (library API only, not reachable from the UI): plain-list engines grow badly outside the UI's limits
- **Bubble-factor matrix on plain lists:** the state budget is ignored when there is no field (`src/lib/icm.ts:341`). At n=16 it would take about 1.8 s and at n=18 about 10 s (estimated as 1 + n(n−1) exact evaluations). With Monte Carlo at n=19 it takes 41 s: 343 runs at about 4 M draws each.
- **Monte Carlo for large n:** `src/lib/icm.ts:226-232` fully sorts all n keys in every sample, then sorts again by index, so each sample is O(n log n). Only the top k are needed: quickselect gives O(n), plus O(k log k) to sort them. The 200-sample floor makes n=100k take 2.9 s.
- **Fix:** have `bubbleFactorMatrix` reject or limit plain lists longer than about 12, or apply the work budget from F-1. For large n in MC, use selection of the top k.
- **Before ICM is used inside solvers:** guard this now, so that future preflop multiway ICM solvers do not call `bubbleFactorMatrix` with long lists.

### F-6 Info: fixed a bench tooling bug: wrong "previous" report
`bench/check.mjs` picked the most recently modified `qa/reports/*/bench-results.json`. After a fresh checkout every file has the same mtime, so it compared against `B-1` instead of `B-1-simplify`. That is how the first run showed spurious "regressions" of +30–90%. Fix (bench/ only):
- **`BENCH_PREV=<round>` override:** errors if the file does not exist.
- **Tie-break:** when mtimes tie, the greatest round name wins.

## Optimizations done
No src/ changes, as instructed. Changes in bench/:
- `bench/check.mjs`: added the `BENCH_PREV` override and a deterministic tie-break (F-6).
- `bench/core.bench.ts`: added `icm.report.N10.matrixBoundary256`, the slowest case users can reach (F-1).
- `bench/budgets.json`: widened 3 ICM budgets to match the measured noise and added a budget for the new benchmark.

The memo in F-2 is prototyped with before/after numbers (19 ms vs 452 ms on the pre-filled table, output equal to 5e-14). It is ready for the developer or fixer to port into `src/lib/icm.ts`, with a regression test that checks the matrix against the un-memoised result at a 1e-12 tolerance.
