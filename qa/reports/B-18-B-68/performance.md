# B-18 / B-68 performance review (2026-12-25)

Host: 4 vCPU shared with other agents, 1-min load 1.4-7 during the runs, so treat times as +-30% (serial 9-max FGS alone ranged 9.7-17.3 s). "Before" = `origin/main`, measured on the same host. The full bench was not run.

**Verdict: no blocker in the app code.** ICM and drill solves are much faster; FGS meets its stated 5-15 s on normal fields. One bench crash fixed (F-1).

## Benchmarks

| Case | Before | Now | Budget (old -> new) |
|---|---|---|---|
| icm.report.N9.bubble151 | 109 ms | 7-13 ms | 300 -> 20 |
| icm.report.N9.bubble1501 | 93 ms | 17-33 ms | 300 -> 45 |
| icm.report.N9.left50000 | 176 ms | 66-115 ms | 300 -> 180 |
| icm.report.N10.matrixBoundary256 | 135 ms | 13-23 ms | 300 -> 35 |
| icm.report.N8.realistic.bubble101 | 279 ms | 7-13 ms | 700 -> 25 |
| icm.report.N8.realistic.bubble1501 | 126 ms | 80-119 ms | 1200 -> 180 |
| ICM report, realistic field, 50,000 left (no budget) | 230 ms | 487-545 ms | - |
| icm.bfMatrix.N9 (JIT warm) | 1.6 ms | 4.5 ms | 5 -> 7 |
| 9-max ICM solve, uniform, 1,000 field | 1,115 ms | 281 ms | 8000 -> 1000 |
| 9-max ICM PKO solve, 10,000 field | 448 ms | 205 ms | 8000 -> 1000 |
| 9-max ICM PKO solve, per-seat, 100,000 field | 4,006 ms | 1,098 ms | 8000 -> 2500 |
| Drill spot 9-max ICM PKO bubble, serial: median of 8 | 5,649 ms | 908 ms | - |
| Same, slowest of 8 | 7,210 ms | 2,179-2,432 ms | 8000 -> 4000 |

"Before" for the slow ICM cases already used the merged-field approximation; "now" is exact.

### FGS

| Case | Time | Budget |
|---|---|---|
| Serial (Node) 3-max, 1 / 2 / 3 hands | 0.4 / 1.0 / 5.7-6.7 s | 0.8 / 1.6 / 9 s |
| Serial 4-max, 1 / 2 hands | 0.5 / 5.9-8.3 s | 1 / 10 s |
| Serial 6-max / 9-max, 1 hand | 2.1-3.6 / 9.7-17.3 s | 4 / 18 s |
| Browser 9-max, 4 cores (2 helpers) | 4.5-5.4 s; 9.6 s in one run at load 5-7 | 8 s |
| Browser 9-max, 2 cores (no helper) | 11.9-13.2 s | - |
| Browser 9-max, 6 cores (3 helpers, on this 4-CPU host) | 6.7 s | - |
| Browser 9-max, 100,000 field, 4 cores | 11.5-11.7 s | - |
| Study "ICM vs FGS" through the UI, default spot | 4.7 s, no main-thread long task | - |
| Cancel to reply, 9-max | 4-415 ms (worst of 5 in the bench: 131 ms) | 1 s |
| Cancel to reply, 4-max x2 / 3-max x3 | up to 664 / 656 ms | - |

After a cancel, a plain ICM solve on the same worker takes 0.3-1.2 s, and the worker is kept.

Memory: renderer RSS 130-155 MB idle in a fresh page, peak 184-226 MB in every FGS case (two helpers included). Node live heap after the solves 25-38 MB. No growth over repeated solves (one page, 3-4 solves).

### Drill, 1 s answer cadence, 8-max bubble ICM in the browser

| Config | Build | First hand | Next median / p90 / max | Redeal |
|---|---|---|---|---|
| random stacks, 24 hands | before | 1,714-1,912 ms | 61 / 92 / 113 ms | 466-1,089 ms |
| random stacks, 24 hands | now | 296-637 ms | 43 / 71 / 92 ms | 616-1,705 ms |
| field stacks, 12 hands | before | 1,435 ms | 37 / 84 / 93 ms | 2,600 ms |
| field stacks, 12 hands | now | 814 ms | 28 / 41 / 78 ms | 808 ms |
| default level, 12 hands | before | 987 ms | 42 / 88 / 92 ms | 560 ms |
| default level, 12 hands | now | 415 ms | 31 / 40 / 64 ms | 269 ms |

Redeal has 1-3 samples per case on random spots, so it shows no trend.

### Bundles (KB raw / gz)

Total 565.7 -> 566.2 gz. fgsWorker 16.92 / 6.88 and fgsPool 3.30 / 1.76 are new; icmWorker 9.35 / 4.09 and icmPool 3.23 / 1.73 are gone. icm 10.57 / 4.61 -> 8.80 / 3.89, chartWorker 22.72 / 9.05 -> 19.92 / 7.92, StudyTab 25.11 / 8.73 -> 25.81 / 8.98, worker 9.87 / 4.32 -> 10.05 / 4.40 (budget 10.2 raw, 98%). FGS chunks load only when an FGS solve runs.

## Findings

- **F-1 (high, bench only, fixed)** `bench/core.bench.ts`, FGS block: used an undefined `m`, so `npm run bench` crashed after about 10 minutes, before writing any result. Now uses `tieMatrix`.
- **F-2 (medium, fixed)** `bench/budgets.json`: `bundle.fgsWorker.js` had the old pool's budget (3.7 / 2.0) and would have failed. Now 19.5 / 7.95.
- **F-3 (medium, open)** `src/lib/icm.ts` `prepare`, called by `icmFinalEquity`: every evaluation validates and copies the whole payout table. With 11,250 paid places one evaluation takes 1.2 ms, of which validation is 0.63 ms and the integral 0.45 ms. FGS does about 117 evaluations in each of 117 games: 9-max on a 100,000 field is estimated at 36 s serial (extrapolated from 5 of 117 games), so a 2-core device would exceed the "5-15 giây" note. Fix: validate and convert the payouts once per solve, e.g. a WeakMap keyed by the payouts array. Expect up to 2x on huge fields, little on 1,000 runners.
- **F-4 (low, open)** `src/components/FgsSelect.tsx` `fgsNote`: the time warning shows only for 7+ seats, but 4-max x2 and 3-max x3 took 5.8-6.8 s in the browser. Show it for those too.
- **F-5 (low, accepted)** The exact integral is slower than the old code in two cases: bubble-factor matrix of a 9-player final table (1.6 -> 4.5 ms) and reports with 50,000 left and three field groups (230 -> about 500 ms, in the worker; the old result was approximate).
- **F-6 (low, already on main)** `bundle.drillFilter.js` 1.38 / 0.81 is over its 1.2 / 0.8 budget. Unchanged by this branch; budget left alone.

## Scale

- ICM: O(nodes x seats^2) per table, plus one grid per field. Nodes grow about with the square root of paid places (204 at 150 paid, 960 at 11,250).
- FGS: each extra hand multiplies the work by about 3n(n-1)/2 + n outcomes. The caps (3 hands to 3-max, 2 at 4-max, else 1) are needed; 6-max x2 would be about 50 times 6-max x1.
- Cancel waits for the game in progress, about 0.1 s at 9-max and up to about 1.5 s for 4-max x2 on a 100,000 field (single-game time in Node), below the 3 s limit after which the worker is killed.

## Bench changes

`bench/budgets.json` (values above, plus `fgs.*`, `app.fgs.*`, `bundle.fgsPool`, `bundle.pkoRatio` 0.9 / 0.65 -> 1.75 / 1.1 because FgsSelect landed in that chunk; `bundle.icmWorker` removed); `BENCH_ONLY=icm|drill|fgs` in `bench/core.bench.ts` (the drill block no longer runs under other filters); `icm.malmuthHarville.*` now warm the JIT (200 calls), otherwise compile time failed their budgets; new `bench/fgsPool.app.mts` for the browser cases (not in `npm run bench`), read by `bench/check.mjs`.
