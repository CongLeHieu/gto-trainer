# DRILL-1 performance review

Branch `claude/project-thread-oh2mth` (worktree `/home/user/wt-drill`, HEAD 3de1337) vs `origin/main`. This round only ran benchmarks. No source changes. Probes were written under `qa/scripts/drill1-perf-*`.
Container: 4 vCPU, Node 22.24, headless Chromium. Previous round: `qa/reports/FIX-3/bench-results.json` (`BENCH_PREV=FIX-3`). Raw results: `qa/reports/DRILL-1/bench-results.json` (full run 1); `core-run2-loaded.json` (core run 2, discarded as noise).

## Host load (read this first)

A tester agent was running Playwright on port 4173 at the same time, so the host was shared for the whole round. 1-min load average was 1.4-2.9 on 4 vCPU. The host controls, which run no project code, were slower than FIX-3: `host.cpu.control` 146 ms vs 107 (+37%), `host.alloc.control` 71 vs 57 ms (+25%). Core run 2 started at load 2.57 and was worse (alloc control +57%, evaluator -47%, pushfold.solve +79..+145%). I discarded it.

Most timing regressions vs FIX-3 are on code this branch does not touch (evaluator, equity, pushfold.ts, preflop, Nash chart build, settings). I treat them as host noise. To check the code the branch did change, I ran interleaved A/Bs against an `origin/main` build:
- ICM (Node, `qa/scripts/drill1-perf-icm-ab.mts`, 5 interleaved reps, medians). The branch is equal or faster on every ICM-tab input, with identical results: icm.exact.N16 -62%, tableField.N9.left5000 -16%, tableField.N9.left50000 -19%, report.N9.bubble1501 -19%, report.N9.left50000 -1%, report.N10.matrixBoundary256 -13%. So the ICM budget failures in core runs 1 and 2 (malmuthHarville.N3, report.N9.left50000, tableField.*, report.N10.*) come from the host, not the code.
- Browser (`qa/scripts/drill1-perf-ab.cjs`, 4 interleaved rounds, origin/main served via page.route). Push/Fold multiway ICM with a 100k field: main 1,853 ms, branch 1,842 ms, so no change. The +153% on `app.pushfoldMulti.icm100k.solve` is noise. Study chipEV↔ICM comparison: main 3,861 ms, branch 2,402 ms (-38%, from the ICM pool).

## Benchmark table (full run 1; core at load 0.96, app at load 2.12)

### DRILL-1 ids and drill paths

| id | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| app.drill.next.icm.1s.p90 | 25.5 ms | ≤ 500 | — | new | ok (reruns 21, 26) |
| app.drill.next.icm.1s.max | 31.4 ms | ≤ 2,000 | — | new | ok (29, 33) |
| app.drill.next.field.1s.p90 | 22.1 ms | ≤ 500 | — | new | ok (125, 32; max wait 621 / 1,838 / 644 ms) |
| app.drill.next.mid.1s.p90 | 28.7 ms | ≤ 500 | — | new | ok (23, 26) |
| **app.drill.satellite.next.1s.p90** | **1,356 ms** | ≤ 500 | — | new | **FAIL** (reruns 935, 1,474: 3 of 3 runs fail, 4-5 of 24 waits > 500 ms) |
| app.drill.firstSpot.bubble | 1,534 ms | ≤ 3,000 | — | new | ok, but flaky (rerun medians 3,432 FAIL and 1,462; single samples 670-3,832 ms) |
| app.drill.firstSpot | 869 ms | ≤ 3,000 | 1,320 | -34% | ok |
| app.drill.next / .next.icm | 13.8 / 27.8 ms | ≤ 500 | 15.6 / 17.8 | | ok |
| app.drill.satellite.next (3 s cadence) | 24.4 ms | ≤ 500 | 15.9 | | ok |
| app.drill.table.first / .next | 384 / 16.1 ms | ≤ 8,000 / 500 | 537 / 11.4 | | ok |
| app.drill.report.open | 72.7 ms | ≤ 300 | 78.3 | -7% | ok |
| app.drill.timer.tbt / outsideMutations | 0 / 0 | ≤ 50 / 0 | 0 / 0 | | ok |
| **drill.payoffs.split3.max** | **2,793 ms** | ≤ 2,500 | — | new | **FAIL** (see F-2) |
| drill.generate.field.mid | 0.60 ms | ≤ 2 | — | new | ok |
| drill.generate.9max.icm.pko.bubble | 0.57 ms | ≤ 2 | 0.53 | | ok |
| drill.spot.9max.icm.pko.bubble.p90 | 9,064 ms | ≤ 8,000 | 9,283 | -2% | FAIL (already failing since B-6; Node, no pool, full solve) |
| drill.spot.9max.icm.pko.bubble / 8max.chipEV.early | 5,524 / 1,585 ms | ≤ 8,000 / 3,000 | 4,737 / 1,362 | host | ok |

### Bundles (deterministic, not affected by host load)

| id | value | budget | previous | status |
|---|---|---|---|---|
| **bundle.study.js.gzip** | **3.909 KB** | ≤ 3.90 | 3.87 | **FAIL** (+9 bytes; F-4) |
| bundle.study.js.raw | 8.08 KB | ≤ 8.10 | 7.99 | near (99.8%) |
| bundle.worker.js.raw | 7.993 KB | ≤ 8.00 | 7.73 | near (99.9%: 7 bytes left; F-4) |
| bundle.worker.js.gzip | 3.70 KB | ≤ 4.00 | 3.57 | ok |
| bundle.DrillTab.js raw / gz | 40.62 / 15.37 KB | ≤ 41.6 / 15.7 | 37.65 / 14.48 | near (97.6 / 97.9%) |
| bundle.DrillRun.js raw / gz | 15.55 / 6.75 KB | ≤ 17.9 / 7.75 | 14.56 / 6.33 | ok |
| bundle.drillField.js raw / gz | 1.85 / 1.03 KB | ≤ 2.15 / 1.25 | — | ok |
| bundle.icmWorker.js raw / gz | 9.33 / 4.31 KB | ≤ 10.7 / 4.9 | — | ok |
| bundle.icmPool.js raw / gz | 2.88 / 1.59 KB | ≤ 3.05 / 1.75 | — | ok |
| bundle.pushfoldMulti.js raw / gz | 12.93 / 5.82 KB | ≤ 14 / 6 | 11.67 / 5.35 | ok (+10.8% raw, from fromSeat / drillSolvePlan / pool helpers) |
| bundle.pushfoldMulti.2.js raw / gz | 5.35 / 2.53 KB | none | — | unbudgeted: Rollup renamed the moduleStore chunk (F-5) |
| bundle.index.js raw / gz | 180 / 60.2 KB | ≤ 200 / 65 | 179 / 59.9 | ok |

### Other features that could regress (Study ICM, Push/Fold, Nash chart)

| id | value | budget | previous | note |
|---|---|---|---|---|
| app.study.compareIcm | 2,350 ms | ≤ 8,000 | 1,830 | +28%, host. Interleaved A/B: branch is 38% faster than main |
| app.study.firstSolve | 1,329 ms | ≤ 3,000 | 818 | host (chipEV, path not changed) |
| study.compare.9max.chipEV-icm.pko.bubble (Node) | 8,696 ms | ≤ 11,000 | 6,791 | host (Node has no pool) |
| app.pushfold.coldSolve | 1,341 ms | ≤ 1,500 | 834 | host (pushfold.ts not changed) |
| app.pushfoldMulti.coldSolve | 830 ms | ≤ 3,000 | 827 | ok |
| app.pushfoldMulti.icm100k.solve | 821 ms | ≤ 8,000 | 324 | host. A/B main 1,853 vs branch 1,842 ms |
| multiway.solve.9max.icm.* | 511-4,175 ms | ≤ 8,000 | | ok |
| app.nashChart.open / switch / hover.max | 66.8 / 49.8 / 7.8 ms | ≤ 150 / 150 / 25 | 68.4 / 35.6 / 6.2 | ok |
| app.nashChart.onDemand.6max | 8,417 ms | ≤ 12,000 | 4,857 | host (chipEV chart pool, not changed) |
| nashChart.build.7max.bb | 45,197 ms | ≤ 46,000 | 32,863 | near, host |
| pushfold.solve.5/20/40bb | 1,418-1,534 ms | ≤ 1,400 | 737-791 | FAIL, host: code not changed, worse in run 2 |
| icm.malmuthHarville.N3, icm.report.N9.left50000 | 0.052 / 303 ms | ≤ 0.05 / 300 | | FAIL, host: A/B shows branch ≤ main |

All tab TTI / TBT, worker start-up, settings and preflop ids pass. TBT is 0 everywhere.

**Budget failures in run 1: 9.** Code or design: `app.drill.satellite.next.1s.p90` (F-1) and `bundle.study.js.gzip` (F-4). Borderline and sensitive to host load: `drill.payoffs.split3.max` (F-2). Already failing before this branch: `drill.spot.9max.icm.pko.bubble.p90`. Host noise: `pushfold.solve.5bb/20bb/40bb`, `icm.malmuthHarville.N3`, `icm.report.N9.left50000`.

## Findings

### F-1 (medium): the satellite drill at a 1 s cadence underruns its hand buffer. The cost is CFR, not ICM, so the pool cannot help
- Files: `src/lib/icmPool.ts:17` (`POOL_MIN_STATES = 2e7`), `src/components/DrillRun.tsx:85-86` (`BUFFER_HANDS = 3`, `MAX_JOBS = 2`, both on the single solving worker).
- Measured: `app.drill.satellite.next.1s.p90` was 1,356 / 935 / 1,474 ms in 3 bench runs (budget 500). The developer's passes (14-113 ms) were on a quiet host. In `qa/scripts/drill1-perf-cores.cjs` the result did not depend on core count: p90 of 12 hands was 15-300 ms at 2 cores, 428-2,066 ms at 4, 24-28 ms at 8. That spread is the random spots, not the pool.
- Cause (`qa/scripts/drill1-perf-satellite.mts`, 10 spots): satellite games have 0.0-0.4 M ICM states, about 50x under POOL_MIN_STATES. They are evaluated inline and the payoffs are cheap. The solve is CFR: count-3 sub-game solves have a median of 3.0 s and a max of 10.9 s. One spot hit the iteration cap (2,900 / 3,000 / 3,000), and 5 of the 10 count-3 plans start at seat 0 or 1. A solve yields 1-3 hands. At 1 s answer + feedback (about 1.3 s per hand), one solving worker gives about 0.6 hands/s but needs about 0.75. Any host load turns this into waits of 1-3.5 s.
- Breaks: satellite / short-field events with deep or uneven stacks at a fast cadence, and any device slower than this container.
- Fix options: (a) a second solving worker that takes the second buffer job, so two spots solve in parallel. On 4+ cores this costs one of the ICM helper slots: size the pool as cores − 3 when two solvers are active. (b) For satellite spots whose plan starts at seat 0-1, re-draw the spot or move the designated node later. (c) Raise BUFFER_HANDS for the satellite mode only, so the buffer covers the 3 s median. (d) Do not lower the iteration cap or target without poker-critic sign-off, because that trades precision.

### F-2 (low-medium): `drill.payoffs.split3.max` is borderline; the model under-reports the real pool, and the id covers a case drills rarely hit
- File: `bench/core.bench.ts:303-318`.
- Run 1: 2,793 ms (FAIL vs 2,500). `qa/scripts/drill1-perf-makespan.mts` at load 2.4 gave a worst seed of 2,667 ms, other seeds 1,259-2,410. On the same seed, serial time varies ±50% between runs (seed 106: 5.8-9.1 s), so the pass/fail result depends on host load.
- The id is the makespan of serial per-list times. The real 3-thread pull schedule on Node worker_threads (`qa/scripts/drill1-perf-pool.mts`) was 0-26% slower than the model: seed 100 2,614 vs 2,272 ms, seed 103 2,534 vs 2,006 ms, seed 106 3,014 vs 3,115 ms.
- It times the full table, but drill requests now solve only the sub-game (`fromSeat`). The full table is the worst case of a seat-0 designated node or a Study ICM solve.
- Fix: add a real-thread variant (worker_threads, as in the probe) or rename the id to show it is a model. Track a typical drill sub-game id next to it. Keep the 2,500 ms spec limit, and rerun on a quiet host before calling this a regression.

### F-3 (low): helper-pool sizing on 2 / 4 / 8 cores
- File: `src/lib/icmPool.ts:30`, `icmPoolSize = max(0, min(3, cores − 2))`.
- 2 cores: 0 helpers, same as main (inline). Forced 2 cores in the browser gave Study compare 2.9-3.3 s, and nothing broke (`drill1-perf-cores.cjs`; the developer's `drill1-cores.cjs` covers this too).
- 4 cores: 2 helpers + solving worker = 3 compute threads, leaving one core for the page. Browser: Study compare 2.35 s vs 2.9-3.3 s at 2 cores. Node: 2.4-3.0x real speed-up on the full table.
- 8 cores: capped at 3 helpers, so 4 compute threads. Real speed-up was 3.1-3.5x on this 4-vCPU host (an "8" forced here oversubscribes, so a real 8-core device was not measured). The model shows near-linear scaling past 4 threads: the largest single list is 77-205 ms of a 3.7-7.9 s table, and the worst seed takes 2,010 ms on 4 threads vs 1,352 ms on 6. The kept DP layers are about 0.1 MB, so each thread's working set fits in cache, and this work is compute-bound.
- Proposal: measure on a real 8-core device. If the scaling holds, allow `min(5, cores − 2)` helpers. The pull schedule already handles big.LITTLE cores, because a slow helper simply takes fewer lists.
- Oversubscription edge case: a Nash on-demand chart pool (2-4 chipEV workers) still running when an ICM drill or Study solve starts gives up to 7 compute threads on 4 cores. This is rare, and the cost is time-slicing only.

### F-4 (low, budget): `bundle.study.js.gzip` FAIL by 9 bytes; `bundle.worker.js.raw` has 7 bytes left
- Files: `src/lib/study.ts:282` (`export { drillSolvePlan } from './pushfoldMulti'`, plus the per-opener `converged` / `fromSeat` guard), `src/lib/worker.ts:120-129` (cores plumbing, `urgent`, sub-game plan).
- The gzip size is deterministic, so this fails on every machine. The next edit to worker.ts fails `bundle.worker.js.raw`.
- Fix: move the whole `drill` request body (plan + multiSolve call + pickDrillNodes) into a `drillRequest()` exported from study.ts, which is already loaded by that branch. That shrinks worker.js. Then re-base `bundle.study.js` at 1.15x with a written reason, which is the usual procedure. Or re-base both with a written reason.

### F-5 (low, bench hygiene): moduleStore chunk renamed, budget silently unchecked
- `bench/budgets.json:154-155` (`bundle.moduleStore.js.*`) gets no result. Rollup now names the shared main-thread chunk `bundle.pushfoldMulti.2.js` (5.35 / 2.53 KB, within the old 6.6 / 3.2 KB). Move the budget to the new key, as FIX-2 did for the opposite rename.

### F-6 (low): every helper message clones payouts + field
- File: `src/lib/icmPool.ts:89` (`h.c.request({ ...base, lists: ls })`, one message per list).
- Payload per list: 1.9 KB for 1,000 runners (150 paid). For a 100k field (15,000 paid) it is 135-183 KB, and with 118 lists that is about 16-21 MB cloned per solve, about 100 ms of serialize + deserialize (measured with v8.serialize). The serialize half runs on the solving thread. In the Node probe the 100k-field table scaled only 1.7x on 3 threads (model 2.96x).
- Fix: send `{payouts, field, budget}` once per solve and helper (a setup message keyed by a solve id), then send only `lists`. The output is unchanged.

### F-7 (info): memory of the kept DP layers
- File: `src/lib/icm.ts:300-301, 408-409`. Up to `LAYER_KEEP = 2^21` Float64 per layer, so at most 32 MB per thread. They are kept forever in the interactive worker (and on the main thread if icm.ts runs there) and until the 30 s idle terminate in the helpers.
- Measured (`qa/scripts/drill1-perf-layers.mts`, `drill1-perf-icm-ab.mts`, using a copy of icm.ts with `layers` exported, same code): drill payoff tables (1k / 10k / 100k field, PKO and no PKO) keep 0.11 MB per thread. The heaviest ICM-tab inputs (exact N16, 50k-field report, matrixBoundary256) keep at most 1.0 MB. Worker arrayBuffers after GC: 0.1 MB. Worst case on a 4-core device with 2 helpers: about 3 MB measured, 96 MB theoretical. The theoretical cap is not reachable under the solver's state budget (4.2 M states per evaluation in total, spread over all levels).
- No action needed. Optionally lower LAYER_KEEP to 2^18 (2 MB), which would keep every measured case, or drop the layers when the pool goes idle.

### F-8 (bench hygiene): first-spot and satellite drill cases are seedless
- `bench/app.bench.mjs:556, 571, 630`. The browser draws random spots, so `app.drill.firstSpot.bubble` single samples range from 670 to 4,407 ms and the median of 3 crosses the 3,000 ms budget from one run to the next (1,534 / 3,432 / 1,462). Satellite p90 at 12-24 hands is also driven by which spots come up.
- Fix: use more contexts (5-7) for the median, or add a test-only seed hook (for example `?seed=`) read by DrillRun. The second option needs a source change, so it goes to the developer.

## Scale review of the diff (summary)
- Sub-game solves (`drillSolvePlan`, `fromSeat`): outcomes drop from O(n²) to O((n − s)²) lists and CFR is skipped for earlier openers. This is the main reason the field / mid cases went from failing (680-3,525 ms) to 22-32 ms p90. Good.
- ICM DP loop over unplaced seats only: bit-identical (verified by the A/B probe with JSON-identical outputs), 13-62% faster on the ICM-tab inputs.
- Pull scheduling: balances well, because lists are small relative to the table. No O(n!) work and no unbounded growth: the pool and the table are per solve, and the helpers are terminated when idle.
- No main-thread work was added: TBT is 0 on every drill and Study case.

## Optimizations done
None. This round only ran benchmarks, as instructed.

## Probes added (qa/scripts)
- `drill1-perf-pool.mts`: real worker_threads pull-schedule scaling, message size, retained buffers
- `drill1-perf-layers.mts`, `drill1-perf-icm-ab.mts`: kept DP layers; ICM origin/main vs branch A/B (need the /tmp copies described in their headers)
- `drill1-perf-makespan.mts`: makespan for 1-6 threads, largest list
- `drill1-perf-satellite.mts`: satellite drill solve times / iterations / hands per solve
- `drill1-perf-cores.cjs`: forced 2 / 4 / 8 cores in the browser (Study compare, U-9 first hand, satellite 1 s)
- `drill1-perf-ab.cjs`: interleaved browser A/B of an origin/main build vs the branch preview
