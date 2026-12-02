# B-4 performance review: Nash chart (feat/B-4-nash-chart)

Run: `BENCH_PREV=B-3-simplify npm run bench -- B-4` (preview :4176), 2026-12-02, 4 vCPU QA container. Raw results: `qa/reports/B-4/bench-results.json`.
**0 budget failures** (121 benchmarks). `src/` not changed.

Bench changes (under `bench/` only):
- `bench/app.bench.mjs`: new `app.nashChart.*` browser metrics (open, opener switch, hover sweep over 169 cells, on-demand 6-max in the worker, TBT for each).
- `bench/budgets.json`: budgets for those 8 metrics.
- `bench/nashChart.explore.ts`: an exploration script, not part of `npm run bench` (modes: per-stack profile, solver target sweep, coarse-grid refine count, parallel grid slices).

## Benchmarks (new / relevant)

| benchmark | value | budget | previous | delta |
|---|---|---|---|---|
| nashChart.build.6max.none (Node) | 5,203 ms | ≤ 12,000 | new | |
| nashChart.build.7max.bb | 8,549 ms | ≤ 18,000 | new | |
| nashChart.build.9max.bb | 15,608 ms | ≤ 25,000 | new | |
| (9max.bb, repeat after the container restart, `explore part=0/1`) | 19,521 ms | ≤ 25,000 | | +25% on the restarted host: headroom is 1.28x, not 1.6x |
| app.nashChart.onDemand.6max (browser worker) | 4,850 ms | ≤ 12,000 | new | |
| app.nashChart.onDemand.6max.tbt | 0 ms | ≤ 50 | new | |
| app.nashChart.open (chunks cold → 169 cells) | 58.8 ms | ≤ 150 | new | |
| app.nashChart.open.tbt | 0 ms | ≤ 50 | new | |
| app.nashChart.switch (opener click → re-render, median of 7) | 45.4 ms | ≤ 150 | new | most of this is Playwright round trips |
| app.nashChart.switch.tbt | 0 ms | ≤ 50 | new | |
| app.nashChart.hover.max (worst of 169 hovers, event → commit) | 8.7 ms | ≤ 25 | new | |
| app.nashChart.hover.tbt (169-cell sweep) | 0 ms | ≤ 50 | new | |
| bundle.NashChart.js raw / gz | 7.96 / 3.54 KB | ≤ 9 / 4.2 | new | lazy |
| bundle.nashChart.js raw / gz | 2.22 / 1.18 KB | ≤ 3 / 1.5 | new | lazy |
| bundle.nash-charts.js raw / gz | 16.55 / 4.86 KB | ≤ 20 / 6 | new | lazy, 6 charts ≈ 0.8 KB gz each |
| bundle.index.js raw / gz | 178 / 59.33 KB | ≤ 200 / 65 | 177 / 59.28 | +0.1% |
| bundle.index.css raw / gz | 5.21 / 1.79 KB | ≤ 6 / 2 | 4.60 / 1.63 | +13% / +10% (new `.nc-*` styles, expected) |
| bundle.SolverTab.js gz | 7.64 KB | ≤ 8.5 | 7.26 | +5.3% |
| bundle.worker.js gz | 2.87 KB | ≤ 4 | 2.78 | +3.0% |

Other rows flagged above 10%: `settings.*`, `payouts.generate.*`, `icm.malmuthHarville.N3`, `icm.exact.N16`, `multiway.solve.9max.icm.pko.bubble1501`, `app.firstLoad.tti` (97.7 ms vs 78.7, budget 300). None of this code changed in B-4, and most of these values are under 1 ms, so this is run-to-run noise. All are within budget.

## Is ~15 s for an on-demand 9-max chart acceptable?

Yes, with two conditions:
- The main thread stays free while it runs (TBT 0 measured).
- It shows progress (39 steps of about 0.4 s) and can be cancelled.

Also, 9-max and 8-max with the standard antes ship precomputed, so on-demand 9-max only happens for a non-standard ante amount. The real problems are what happens around the wait (F-1 and F-2), not the 15 s itself.

Per-stack profile, 9-max BB ante (`explore 9 bb 1 profile`):
- 1–4bb: 0.2–0.3 s per stack, 230–320 iterations.
- 4.5–5.5bb: peak at 0.65–0.95 s, up to 1,330 iterations.
- 6–20bb: about 0.35–0.5 s, about 1,000 iterations (about 170 per opening seat).

The cost is flat over the grid. Nothing grows with stack depth.

Speed-up options measured (9-max BB ante; the sequential baseline on the same host is 19.5 s):

| option | wall time | speed-up | chart identical? | verdict |
|---|---|---|---|---|
| Parallel grid slices, 2 workers (interleaved stacks) | 10.7 s | 1.8x | yes (same solves) | **recommended** |
| Parallel grid slices, 4 workers | 6.3 s | 3.1x | yes | **recommended**: `min(hardwareConcurrency − 1, 4)` workers |
| Coarse 1bb grid + refine half-steps where a class crosses 50% | 38 of 39 solves | about 1.0x | yes | **useless**: 18 of 19 intervals contain a crossing (169 classes × 16 rows) |
| Looser solver target 0.005 / 0.01 / 0.02 bb | 1.7x / 2.5x / 2.9x | | **no**: 280 / 569 / 978 of 2,704 cells change, by up to 12.5bb | reject; silently trades correctness |
| Warm start from the neighbouring stack (initial CFR+ regrets/strategy = solution at s ± 0.5bb) | not measurable without a `src/` change | estimated 2–3x fewer iterations at 6–20bb (170 per seat from a uniform 0.5 start) | must be checked: chart diff = 0 versus cold solves at the same target (`tests/nashChart.test.ts` style) | worth a try; it combines with parallel slices if each worker walks a contiguous block of stacks |
| Ship all standard setups (add 7/6/2-max × 3 antes = 9 charts) | 0 s | ∞ | yes | **recommended first**: about +25 KB raw / +7 KB gz in the lazy `nash-charts` chunk; on-demand then only covers custom ante amounts |

The looser-target result also shows how fragile the chart is near 50% frequency: about 10% of cells move when the target is relaxed 2.5x. This is a correctness topic, not a speed one (see the poker-critic report).

## Findings

**F-1 (medium): the chart build monopolises the single worker for 5–20 s.**
- Where: `src/lib/worker.ts:60-69`, `src/lib/compute.ts:41-49`.
- Problem: every other request (multiway solve, HU solve, ICM tab heatmap, equity) queues behind it.
- Scenario: a user starts a 9-max chart, then opens the ICM tab. The heatmap waits up to 20 s with no explanation.
- Fix: run chart builds in a dedicated worker, or a pool of k workers (which also gives the parallel speed-up above), separate from the interactive worker.

**F-2 (medium): Cancel throws away all worker caches, and computed charts are lost on reload.**
- Where: `src/lib/compute.ts:45-49` (the worker is terminated on abort); `worker.ts:35` (in-memory LRU of 8 charts only).
- Problem: cancelling also clears the cached HU and multiway solutions, and the `charts` LRU. A computed chart (≈ 17 KB as objects, about 2.7 KB encoded) disappears on reload, so the user pays 5–20 s again.
- Fix:
  - With F-1's dedicated chart worker, terminating it no longer touches the interactive caches.
  - Persist computed charts with `encodeChart` in localStorage/IndexedDB, keyed by `chartKey` plus the solver/matrix version. Cap it at about 20 entries (≈ 60 KB).

**F-3 (low): the 9-max on-demand budget headroom is thin.**
- Where: `bench/budgets.json` `nashChart.build.9max.bb` (25 s).
- Problem: measured 15.6 s before and 19.5 s after the container restart, so the budget is only 1.28x away on the slower host.
- Scenario: the UI estimate for 9-max says "≈ 16 s", but a slower laptop or phone (2–3x slower) takes 40–60 s.
- Fix: apply the parallel and/or warm-start speed-up. Also scale `estimateS` (`NashChart.tsx:57`) by the measured speed of the first grid step instead of a constant.

**F-4 (info): each hover re-renders the whole 169-cell panel.**
- Where: `NashChart.tsx:148-178`.
- What happens on each hover: `hover` state lives in `ChartPanel`, so every cell rebuilds its `describe()` title string and runs `BINS.find`.
- Cost: measured at 8.7 ms worst-case per hover (≈ 35 ms at 4x CPU throttle, still under the 50 ms long-task line), with 0 ms TBT over the sweep. No action needed now.
- If it grows (e.g. 1,326 combo grids), memoise the cell list on `[values, gaps, kind, opener]` and keep only the highlight class and info line hover-dependent.

**F-5 (info): the scale of shipped charts is fine.**
- Size: 6 charts are 4.86 KB gz in a lazy chunk, decoded on the main thread in under 1 ms (part of the 58.8 ms open).
- Growth is linear: about 0.8 KB gz per setup. All 15 standard setups would be about 12 KB gz.
- Memory: the `charts` store keeps decoded charts at about 17 KB each, bounded by the number of setups.

**F-6 (info): `pushfold.matrix.retained` dropped from 0.112 MB to 0.000 MB.**
- The "needs --expose-gc" text is only a static note.
- Possible causes: GC timing, or `loadEquityMatrix` now returns a cached object. Not investigated. Recheck next round before relying on the metric.

## Optimizations done

None. Out of scope: no `src/` changes were made in this round. The speed-ups above are proposals with measured or estimated gains. Recommended order:
1. Ship all 15 standard setups.
2. Use a dedicated chart worker pool with interleaved grid slices (3x at 4 workers, identical output).
3. Persist computed charts.
4. Warm start, behind a zero-diff test.
