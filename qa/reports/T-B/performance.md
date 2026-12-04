# Performance review: T-B (RNG mode, timebank, levels 3–4)

- **Branch and worktree:** `feat/T-B-rng-timebank` in `/home/user/wt-T-B`, HEAD `1961bf6`.
- **Date:** 2026-12-03.
- **Host:** the QA container (4 vCPU Xeon 2.1 GHz, Node 22, headless Chromium). Preview ran on port 4176.
- **Command:** `BENCH_PREV=T-A npm run bench -- T-B-perf`. Results are in `qa/reports/T-B-perf/bench-results.json`.
- **Compared with:** T-A (`qa/reports/T-A/bench-results.json`) and the developer's run (`qa/reports/T-B/bench-results.json`).
- **Extra probes:** these were scratch scripts outside the repo. They covered:
  - CPU noise, measured against a control loop.
  - React commits per timer tick, through a devtools-hook fiber walk.
  - Main-thread cost of the countdown, from CDP `Performance.getMetrics`.
  - A 120-hand Cấp 4 session, checking heap and live intervals.
  - Chunk request order.
  - First-load TTI A/B against an `origin/main` build, interleaved and 12 loads × 2 per build.
- **Source changes:** none. `src/` was not edited.

## Summary

- **Budget failures:** 1. This is `drill.spot.9max.icm.pko.bubble.p90` at 13,441 ms against a limit of 8,000 ms. It is the known B-22 (F-2), and T-B does not change it.
- **CPU throughput floors:** the developer's run failed three floors. In this run all three pass, and they pass again in an isolated re-run. The cause is host noise, not code (F-1).
- **Regression flags vs T-A (about 60 rows):** these include code that T-B does not touch:
  - settings: +42–75 %
  - payouts: +13–37 %
  - ICM: +15–117 %
  - Nash chart builds: +32–42 %

  T-A was measured on a fast host (it holds the highest evaluator result of all 21 recorded rounds). Every CPU-bound row moved by about the same factor. None of these flags is a T-B regression.
- **T-B-specific metrics:** all within budget.
  - `drill.rng.hand` takes 8 µs against 1 ms.
  - Timer TBT is 0 ms.
  - Each timer tick commits exactly one component (the bar).
  - No interval leaks.
  - New lazy chunks are within budget.
- **Main open items:**
  - DrillTab chunk headroom (F-3): a structural split is proposed.
  - The timer bar's CSS `width` transition forces layout on every frame (F-4): 3.4× the main-thread cost of the ticks alone.

## Benchmark table (selected rows; the full table is in the bench log and `qa/reports/T-B-perf/bench-results.json`)

| benchmark | T-B-perf | budget | dev T-B | T-A (prev) | delta vs T-A | status |
|---|---|---|---|---|---|---|
| host.cpu.control (new, F-1; separate core run) | 157 ms | n/a | — | — | — | — |
| evaluator.7card | 5,554,494 ops/s | ≥ 4,500,000 | 4,080,171 | 8,059,847 | -31.1% (host) | ok |
| equity.2way.hand-vs-range | 1,281,304 ops/s | ≥ 1,000,000 | 958,525 | 2,147,304 | -40.3% (host) | ok |
| equity.6way.ranges | 229,433 ops/s | ≥ 180,000 | 167,053 | 318,031 | -27.9% (host) | ok |
| pushfold.solve.10bb | 1,170 ms | ≤ 1,400 | 1,150 | 738 | +58.6% (host) | ok |
| multiway.solve.9max.chipEV | 482 ms | ≤ 3,000 | 605 | 366 | +31.7% (host) | ok |
| icm.tableField.N9.left5000 | 42.96 ms | ≤ 45.00 | 33.91 | 22.17 | +93.8% (host) | ok (95 % of budget) |
| settings.keystroke.N10000 | 0.137 ms | ≤ 1.00 | 0.052 | 0.078 | +75.0% (host) | ok |
| nashChart.build.9max.bb | 65,502 ms | ≤ 80,000 | 65,917 | 49,600 | +32.1% (host) | ok |
| drill.generate.9max.icm.pko.bubble | 0.585 ms | ≤ 2.00 | 0.567 | 0.438 | +33.7% (host) | ok |
| drill.spot.8max.chipEV.early | 1,397 ms | ≤ 3,000 | 1,544 | 1,510 | -7.5% | ok |
| drill.spot.9max.icm.pko.bubble | 5,818 ms | ≤ 8,000 | 6,186 | 4,787 | +21.5% (host) | ok |
| drill.spot.9max.icm.pko.bubble.p90 | 13,441 ms | ≤ 8,000 | 13,097 | 9,564 | +40.5% (host) | **FAIL** (known, B-22) |
| drill.rng.hand | 0.008 ms | ≤ 1.00 | 0.012 | — | new | ok |
| drill.report.1000 | 2.07 ms | ≤ 10.00 | 3.22 | 1.61 | +28.7% | ok |
| drill.replay.rebuild10 | 1.25 ms | ≤ 10.00 | 2.12 | 1.3 (T-A perf) | — | ok |
| bundle.index.js.raw / gzip | 181.5 / 60.80 KB | ≤ 200 / 65 | same | 181.1 / 60.67 | +0.2% | ok |
| bundle.index.css.raw | 8.72 KB | ≤ 9.50 | 8.72 | 8.25 | +5.7% | ok |
| bundle.DrillTab.js.raw | 36.91 KB | ≤ 37.10 | 36.91 | 32.47 | +13.7% | ok (**0.19 KB headroom**, F-3) |
| bundle.DrillTab.js.gzip | 14.18 KB | ≤ 14.40 | 14.18 | 12.55 | +13.0% | ok (0.22 KB headroom) |
| bundle.DrillModes.js.raw / gzip | 2.78 / 1.43 KB | ≤ 3.2 / 1.65 | same | — | new | ok |
| bundle.drillTimebank.js.raw / gzip | 2.14 / 1.19 KB | ≤ 2.45 / 1.35 | same | — | new | ok |
| bundle.DrillFeedback.js.raw / gzip | 4.59 / 2.19 KB | ≤ 4.85 / 2.35 | same | 4.24 / 2.06 (T-A simplify) | +8% | ok |
| bundle.SessionReport.js.raw / gzip | 10.07 / 4.38 KB | ≤ 11.3 / 4.8 | same | 9.90 / 4.31 (T-A simplify) | +1.7% | ok |
| bundle.display.js.raw | 0.21 KB | n/a | 0.21 | 0.08 | +0.13 KB | — (F-8) |
| app.firstLoad.tti | 146 ms | ≤ 300 | 116 | 98.4 | +48% (host; A/B in F-5: no difference vs main) | ok |
| app.tab.Trainer.tti / tbt | 42.3 / 0 ms | ≤ 150 / 50 | 37.3 / 0 | 43.0 / 0 | -1.6% | ok |
| app.drill.firstSpot / tbt | 1,337 / 0 ms | ≤ 3,000 / 50 | 1,331 / 0 | 1,334 / 0 | +0.2% | ok |
| app.drill.next | 16.1 ms | ≤ 500 | 12.2 | 11.6 | +38.8% (+4.5 ms) | ok |
| app.drill.next.icm | 22.6 ms | ≤ 500 | 17.7 | 13.1 | +72.5% (+9.5 ms) | ok |
| app.drill.report.open | 62.4 ms | ≤ 300 | 60.5 | 61.1 | +2.1% | ok |
| app.drill.timer.tbt | 0 ms | ≤ 50 | 0 | — | new | ok |
| app.drill.timer.outsideMutations | 0 | ≤ 0 | 0 | — | new | ok (method limit, F-6) |
| app.nashChart.hover.max | 24.9 ms | ≤ 25 | 8.4 | 9.1 | +174% (host; hover code unchanged) | ok (99.6 % of budget, F-7) |
| app.worker.startup | 10.2 ms | ≤ 50 | 9.8 | 9.4 | +8.5% | ok |

**`app.drill.next` / `.icm`:** the +4 to +10 ms is small in absolute terms. `show()` now also runs `M.dealModes`, which measures 8 µs per hand on its own, so most of the increase is host noise. It is far below the 500 ms budget.

## Findings

### F-1 (info; resolved): the three CPU throughput floors that failed in the developer's run are host noise

- **Code:** `src/lib/evaluator.ts`, `equity.ts`, `cards.ts` and `hands.ts` are byte-identical to `origin/main` (`git diff --quiet origin/main HEAD` passes).
- **Correlated slowdown in the developer's run:** every CPU-bound benchmark in that run slowed by a similar factor, including code T-B does not touch:

  | | dev T-B | T-A |
  |---|---|---|
  | evaluator | 4.08 M | 8.06 M |
  | pushfold.solve.10bb | 1,150 ms | 738 ms |
  | multiway chipEV | 605 ms | 366 ms |
  | Nash 9-max build | 65.9 s | 49.6 s |
  | tableField 5000 | 33.9 ms | 22.2 ms |

  A code regression in the evaluator would not slow the ICM table-field DP or the settings validators.
- **This run:** all three floors pass (5.55 M / 1.28 M / 229 k).
- **Isolated re-run:** 6 rounds, each with a control loop that uses no project code:

  | benchmark | range | floor | margin above floor |
  |---|---|---|---|
  | evaluator | 5.82–6.53 M/s | 4.5 M | 29–45 % |
  | equity 2-way | 1.29–1.78 M/s | 1.0 M | 29–78 % |
  | equity 6-way | 207–245 k/s | 180 k | 15–36 % |

  The control loop took 145–160 ms in those rounds.
- **History over 21 recorded rounds:** the evaluator ranged from 5.04 M (B-4-fix) to 8.22 M (B-3). The developer's 4.08 M is an outlier from a contended host.
- **Done (bench only):** `bench/core.bench.ts` now records `host.cpu.control`. It is a fixed 20M-step integer loop that uses no project code, about 150–157 ms on this container, and has no budget. The `bench/budgets.json` `_doc` explains how to use it: if the floors fail together with a slower control and slower unchanged solvers, the cause is the host.
- **Recommendation:** keep the floors. A floor failure is only actionable when the control loop is near its usual value. If it is not, re-run `npm run bench`.

### F-2 (high, known, B-22): the first ICM drill spot's p90 is 13.4 s against the 8 s spec limit

- **Benchmark:** `drill.spot.9max.icm.pko.bubble.p90`.
  - This run: 13,441 ms.
  - Developer run: 13,097 ms.
  - T-A: 9,564 ms.
  - T-A perf review: 14,012 ms.
- **T-B impact:** none. T-B does not touch the solver path (`pushfoldMulti.ts`, `icm.ts`, `study.ts` and the worker are unchanged; `drill.ts` changes only records and stats). The higher value tracks the host slowdown in F-1. The single-seed `drill.spot.9max.icm.pko.bubble` is 5.8 s, within 8 s.
- **Scenario:** a 9-max PKO bubble with random stacks of 5–15bb. The first spot of a session, or a "next" when the user answers faster than the pre-solve, waits 10–14 s.
- **Fix:** unchanged. Use the B-22 options: parallel ICM payoffs across the chart worker pool, or a runtime spot pool in IndexedDB.

### F-3 (medium): DrillTab chunk headroom is 0.19 KB raw / 0.22 KB gz, so the next drill change fails the budget

- **File:** `src/components/DrillTab.tsx`, chunk `bundle.DrillTab.js`.
- **Size:** 36.91 / 14.18 KB against budgets of 37.1 / 14.4 KB.
- **History:** this budget was already raised once, in T-A fix (32.8 → 37.1 KB). Raising it again each round is a ratchet. Splitting tiny chunks just to pass the budget is what produced the perf-negative DrillHistory split that T-A simplify reverted.
- **Composition:** measured with a source-map attribution of a `--sourcemap` build. The 36.6 KB chunk contains:
  - `DrillTab.tsx`: 21.4 KB. Of this:
    - ConfigPanel: 4.24 KB
    - DrillTab component: 3.23 KB
    - SpotView: 2.70 KB
    - HistoryPanel: 1.76 KB
    - answerSpot: 1.01 KB
    - SessionPanel: 0.98 KB
    - LevelProgress: 0.79 KB
    - LevelPicker: 0.58 KB
    - run engine (produce, start, show, prepare, next, land, cancel, prefetch, errorOf, endReplay, startReplay, settle): about 3.1 KB
  - `lib/drill.ts`: 8.72 KB. Of this:
    - spot generation (generateSpot, drawStacks, drawBounties, drillSettings, drawPlayersLeft): 1.46 KB
    - drillRecord + computePrint: 1.05 KB
    - drillStats: 0.75 KB
    - scoreDecision + gradeOf: 0.54 KB
  - `lib/drillLevel.ts`: 3.19 KB
  - `DrillStatsLine.tsx`: 1.57 KB
- **Proposed sustainable fix:** fold the run engine into the existing lazy modes chunk. Rename `DrillModes` to `DrillRun` and move into it:
  - SpotView
  - answerSpot
  - prepare / produce / show / land / next / prefetch / cancel and the replay-run helpers
  - the lib code only they need: spot generation, `drillRecord`/`tourneyPrint`, `scoreDecision`, `dealForLevel`/`dealClear`, `adaptStep`

  `DrillTab` keeps the page shell, ConfigPanel, LevelPicker, SessionPanel, HistoryPanel and the stores. `start()`, the keyboard handler and "Thử lại" call `(await runReady()).start(...)`.
  - **Why it costs nothing at runtime:** the modes chunk is already fetched when DrillTab mounts (F-5). It arrives about 40 ms after DrillTab, long before anyone can click "Bắt đầu drill", and the first solve takes about 1.3 s anyway. So no request, no latency and no first-paint work is added. The shell does not need the engine to paint.
  - **Estimated effect:** −9 to −10 KB raw (about −3.5 KB gz) off DrillTab, leaving it around 27 KB, roughly 25 % under the unchanged 37.1 KB budget. `DrillRun` would be about 12 KB raw / 5 KB gz. Set its budget at 1.15× of measured with a written reason.
  - **Totals:** total bytes stay the same and the first-paint bytes of the Trainer tab shrink.
- **Process rule (budgets `_doc`):** any new drill feature that adds more than 1 KB gz to `DrillTab` lands in the run chunk or in its own lazy chunk, as T-B did with DrillModes.
  - Ask `bench/check.mjs` to print a "near budget (> 97 %)" warning, so the shortage shows one round before it fails.
  - Do not raise `bundle.DrillTab.js` a second time.
- **Rejected alternatives:**
  - Raising to 42.4 KB (1.15×): a ratchet.
  - A lazy ConfigPanel: it is on first paint, so it would add a visible pop-in.
  - Re-splitting HistoryPanel: 1.8 KB, already reverted once as perf-negative.

### F-4 (low-medium): the timer bar's CSS `width` transition forces layout and style recalc on every frame

- **Code:**
  - `src/styles.css:142`: `.dr-timer-fill { …; transition: width .1s linear; }`
  - `src/components/DrillModes.tsx:139`: the inline `width: x%`, updated every `TICK_MS = 100` ms (`DrillModes.tsx:52`).
- **What the transition does:** `width` is a layout property. While the transition runs it animates every frame, and a new tick restarts it every 100 ms, so it runs the whole time the clock is running.
- **Measurement:** 3 s windows of a running Cấp 4 countdown, CDP metrics, headless Chromium:

  | | main-thread task time | layout + style recalcs | script time |
  |---|---|---|---|
  | shipped CSS | 56.2 ms/s | 60.7 /s each | 3.4 ms/s |
  | `transition: none` injected | 16.5 ms/s | 10.3 /s each | 3.6 ms/s |

- **Interpretation:** the React work is cheap: one component per commit, about 0.35 ms per tick. The transition adds about 40 ms/s, roughly 4 % of a core, for as long as a Cấp 4 or speed-mode hand is unanswered.
  - TBT is 0 because no task exceeds 50 ms, so the budget does not catch it.
  - Over a 1-hour Cấp 4 session with about half the time spent deciding, this is about 70 s of avoidable main-thread work. On a phone it means extra layout per frame and battery drain.
- **Fix:** animate `transform: scaleX(frac)` with `transform-origin: left` and `will-change: transform` instead of `width`. That runs on the compositor, with no layout and no style recalc per frame. Keep the 100 ms React ticks for the text, or drop the transition entirely; 10 Hz steps are visually fine.
- **Proof needed:** the timeout must still fire at the same `remaining()` value. It does: the clock maths is untouched and only the CSS changes. Re-measure task ms/s with the probe method.
- **Bench proposal:** add `app.drill.timer.taskMsPerSec` to `app.bench.mjs`, using a CDP `TaskDuration` delta over the existing 3 s window, with a budget of 25 ms/s.

### F-5 (low): the DrillModes / drillTimebank chunks load when DrillTab mounts, not with the first spot's solve

- **Code:** `src/components/DrillTab.tsx:473` (the `blocked` effect) and `:475` (the `visibilitychange` effect). Both call `modesReady()` immediately on mount. `ModesRow` (`:79`) does too, because ConfigPanel is open before a run.
- **Request order:** on the first page load, 10 of 10 loads fetched the files in this order (Trainer is the default tab):

  index → worker → display / pushfoldMulti / icm / study → DrillTab → DrillModes + drillTimebank

  - DrillModes and drillTimebank start about 40 ms after DrillTab finishes. Their preload list fetches the two files in parallel.
  - On drill start, only the solve chunks and DrillFeedback were requested.
- **Effect:**
  - Every visitor downloads +4.9 KB raw / +2.6 KB gz in two requests, even if they never start a drill.
  - The fetch is after first paint. A/B against an `origin/main` build, 12 cold loads each, interleaved twice: median `app.firstLoad.tti` was 127 / 133 ms on main and 121 / 138 ms on T-B. That is no measurable difference. The 146 ms in the bench row is host noise.
- **Assessment:** the eager load is actually preferable. `show()` falls back to "no modes" when `M` is not loaded yet (`DrillTab.tsx:241`). With a truly lazy load, a slow chunk on a bad network could deal a Cấp 3–4 hand without RNG or the timebank. Deferring the chunk would also require re-applying `blocked` / `document.hidden` when it arrives, because pause events before load are dropped.
- **Fix:** documentation only.
  - Keep the mount-time load.
  - Change the comments at `DrillTab.tsx` lines 15–17 and `DrillModes.tsx` line 2, and the budgets `_doc` ("loaded in parallel with the first spot's solve"), to "prefetched when the Drill view mounts; awaited by start".
  - The `Promise.all` in `start()` (`:342`) stays as the guarantee.
- **Relation to F-3:** this makes the F-3 merge free.

### F-6 (low): `app.drill.timer.outsideMutations` cannot detect re-renders that do not change the DOM

- **Limit:** a MutationObserver only sees DOM changes. If a tick re-rendered DrillTab or SpotView with identical output, the metric would stay 0 even though the main-thread cost is real.
- **Verified another way:** a probe installed a React devtools global hook and walked the committed fiber tree. It counted components with the PerformedWork flag, descending only into changed subtrees.
  - During 3 s of countdown: 30 commits (10 Hz), at most 1 component rendered per commit, 0 components outside `[role=timer]`. The timer store isolates the bar as intended.
  - At the timeout: one commit re-rendered 27 components outside the bar. That is the answer itself, which is expected.
  - With feedback idle for 5 s afterwards: 0 commits.
- **Proposal:** add the hook-based count to `app.bench.mjs` as `app.drill.timer.rendersOutside`, with a budget of 0. Install it only in the context of the timer measurement, so the other metrics are not perturbed. I did not add it in this review because it changes the bench page setup that is shared by all app metrics.

### F-7 (info): two unchanged code paths sit at 95–99.6 % of budget on this slow host

- `app.nashChart.hover.max`: 24.9 ms against 25 ms. The developer measured 8.4 ms and T-A 9.1 ms. The NashChart code is unchanged.
- `icm.tableField.N9.left5000`: 42.96 ms against 45 ms. T-A measured 22.2 ms. `icm.ts` is unchanged.
- **Cause:** host noise, as in F-1, not T-B. These two will be the first false failures on a slow host.
- **Recommendation:** if they fail together with a slow `host.cpu.control`, re-run rather than act.

### F-8 (info): the `bundle.display.js` chunk (0.21 KB, 0.19 KB gz) has no budget

- **What it is:** a Rollup shared chunk containing the rgba helper and `dateText`. It grew from 0.08 KB as Rollup's chunking shifted; `display.ts` itself is not in the T-B diff.
- **Cost:** it is a separate request on every first load.
- **Recommendation:** add a budget of 0.3 / 0.3 KB so further growth is tracked. Alternatively, let `manualChunks` merge it into `index`. That costs about 0.2 KB on index, which has 18.5 KB of headroom, and saves one request.

### F-9 (info): long session, ticker lifetime and storage growth

- **Ticker:**
  - Exactly one live `setInterval` during each of 120 Cấp 4 hands.
  - 0 live intervals after a timeout and while feedback is shown.
  - Stopwatch mode (no timebank) runs no ticker.
  - The ticker also stops while the page is hidden or the settings dialog is open (`sync()` / `clockPause`).
- **Clock retention:** the clock keeps only the current hand's `Prepared` object.
- **Heap:** after GC, 4.00 → 5.44 MB over 120 hands, about 12 KB per hand. This comes from the session array of records and stats, which existed before T-B. With 40 hands the heap grew 3.61 → 4.65 MB, so the per-hand rate is slowing, not accelerating.
- **Record size:** JSON of a 9-max PKO bubble record.

  | record | size |
  |---|---|
  | T-A, Cấp 2 | 467 B |
  | with `ms` (every answer) | 477 B (+2 %) |
  | Cấp 4 with `rng` + `tb` | 539 B (+15 %) |
  | Cấp 4 timeout | 554 B (+19 %) |

  - localStorage history is capped at 500 records, so the worst case is about +40 KB.
  - On Supabase (500 MB), Cấp 4 rows are about 0.07 KB larger. That is not material.
  - Optional: store `rng` as `[roll, t, mixed, followed]` to save about 40 B per RNG row. Not needed now.
- **Main-thread compute per RNG hand:** `drill.rng.hand` takes 8–12 µs. `mixedClasses` is O(169) per deal, which is negligible.

## Optimizations done

- **None in `src/`:** the brief said not to edit it. The fixes for F-3, F-4 and F-5 are for the developer or fixer.
- **Bench:**
  - `bench/core.bench.ts`: new informational `host.cpu.control`. It measured 157 ms on a separate core run. It does not change any existing metric; it runs before the evaluator block and allocates nothing that persists.
  - `bench/budgets.json`: a `_doc` sentence explaining the metric. No budget values were changed.
- **Before/after:** not applicable. No output changed.
- **Scratch files:** all probe scripts and scratch builds lived in the session scratchpad, outside the repo, and were deleted. I created no scratch files under `bench/`.
- **Generated report:** `qa/reports/T-B-perf/bench-results.json` was written by the requested `npm run bench -- T-B-perf`.
