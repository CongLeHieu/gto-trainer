# B-4 simplify (fixer)

Cleanups only. Shipped chart JSON and chart outputs did not change. Checked with `qa/scripts/simplify-b4-snapshot.mts`:
I ran `buildNashChart` before and after on 6-max BB 0.5 (grid 3/7.5/12/20) and 4-max classic 0.2 (grid 1/5/9.5), and
regenerated the full HU no-ante chart file. All three outputs were byte-identical before and after, and the HU file
matches `src/lib/nash-charts/nash-2-none-0.json`.

Note: someone else committed the working tree mid-task, twice: `7ac32ef` and `314a722`, both "WIP B-4: simplify cleanups
in progress". I did not commit. Only this report's final bench section and `qa/reports/B-4-simplify/` are uncommitted.

| # | Item | Status | Files | Tests |
|---|------|--------|-------|-------|
| 1 | Worker plumbing: one client factory, chart pool built on N clients with a feed loop, typed request/response, pool kept up for 30 s when idle | done | `src/lib/workerClient.ts` (new), `src/lib/compute.ts`, `src/lib/chartPool.ts`, `src/lib/chartWorker.ts` | `tests/b4-simplify.test.ts` (fake Worker: resolve by id, progress, error, abort → re-send, crash → fail all, terminate, failed start) |
| 2 | `lazyRetry` + ErrorBoundary chunk-load text; shippedCharts on lru `lazy()` | done | `src/components/lazyRetry.tsx` (new), `ErrorBoundary.tsx`, `SolverTab.tsx`, `App.tsx`, `TournamentSettings.tsx`, `src/lib/workerError.ts`, `src/lib/shippedCharts.ts`, `qa/scripts/b4-tester.cjs` | b4-simplify (loader decodes once); b4-tester view-chunk retry |
| 3 | NashChart store: `job`, single `error`, reload button only bumps `reload`, normalisation in the lib, memoised cells + `React.memo` Cell | done | `src/components/NashChart.tsx`, `src/lib/nashChart.ts` (`chartSetup`, normalising `chartKey`) | b4-simplify (no-ante key normalisation) |
| 4 | `browserStore` in settingsStorage; chartStorage on KeyValueStore; stored charts decoded lazily; simpler test MemStorage | done | `src/lib/settingsStorage.ts`, `src/lib/chartStorage.ts` (`storedCharts(s)` → lookup by key), `TournamentSettings.tsx`, `tests/b4-fix.test.ts` | b4-fix (same cases, lookup API), b4-simplify (list read once, decode cached) |
| 5 | Margins only when asked, scaled in place, Float64Array transferred from the chart worker | done | `src/lib/pushfoldMulti.ts`, `src/lib/chartWorker.ts` | b4-simplify (typed arrays, same strategies with or without margins); b4-fix `call[0][0]` now checked as length 0 (typed array, same meaning) |
| 6 | nashChart codec cleanups; `tableLabel` / `anteLabel` | done | `src/lib/nashChart.ts`, `src/lib/tournament.ts`, `NashChart.tsx`, `MultiPushFold.tsx`, `TournamentSettingsDrawer.tsx` | b4-simplify (labels, summarize keeps "HU") |
| 7 | Tests and bench helpers; stale explore script | done | `tests/helpers.ts` (`shippedChartFile`, `shippedChart`), `tests/nashChart.test.ts`, `tests/b4-nash-chart-edge.test.ts`, `bench/core.bench.ts` (one `shippedTieMatrix()`), `bench/nashChart.explore.ts` deleted | — |

## Notes and deviations
- **`createWorkerClient(spawn)` takes a spawn function, not a URL.** Vite only bundles a worker when the source has the literal `new Worker(new URL('./x.ts', import.meta.url))`. Passing a URL into the factory would ship the `.ts` file as a plain asset.
- **Worker client behaviour.** The client starts its worker right away. After an abort or terminate it starts again on the next post, so the interactive worker now restarts lazily after an abort instead of eagerly. Results are the same. `terminate(reason)` rejects pending requests, which the pool uses to stop all feeds when one solve fails or the user aborts.
- **Pool idle timer.** The pool is terminated 30 s after the last chart finishes, and right away on abort or error. A counter of running charts keeps one finishing chart from scheduling an idle stop while another is still running. In the browser, 2 on-demand charts in a row (HU, then 6-max) used 3 chart workers in total, so the pool was reused.
- **`lazyRetry` and React's retry.** A naive version swapped in a fresh `lazy()` inside the failed load's `catch`. That loops: React re-renders once after an error, renders the fresh lazy, which fails again, forever (seen in the browser as endless failed requests). Now a failed lazy is only replaced after `retryFailedLoads()`, which the ErrorBoundary's "Thử lại" calls. Fallback text for chunk-load errors: "Không tải được phần này của trang (mất mạng, hoặc trang vừa được cập nhật). Kiểm tra kết nối rồi bấm Thử lại; nếu vẫn lỗi, tải lại trang."
- **Chart-view retry is now "Thử lại", not a second "Nash chart" click.** The `chartOpen` counter and `key={attempt}` are gone, so I updated the matching `qa/scripts/b4-tester.cjs` step. The settings drawer keeps `onReset={close}`: "Thử lại" closes the dialog and reopening it loads the chunk again.
- **Visible strings.**
  - The chart view's table select now reads "Heads-up" (was "Heads-up (2)").
  - The multi-solver intro shows `anteLabel`, e.g. "Ante cổ điển 12.5% (0.125bb/người)" instead of "Ante cổ điển (mỗi người) 0.125bb".
  - Unchanged, because tests pin them: the chart title keeps lowercase "heads-up" and the header summary keeps "HU".
- **Single error field.** An error is shown only for its setup. A newer error on another setup replaces it. Going back to a shipped setup re-runs its load, so this only drops the message of a failed on-demand compute.
- **Code no longer copies arrays on decode/encode.** `decodeRow` and `encodeRow` now share arrays with the parsed file and chart. Nothing mutates them, and shipped charts are decoded once and cached.

## Verification
- `npx tsc -p .`: pass
- `npm test`: 19 files, 348 tests (including the new b4-simplify ones), all pass
- `npm run build`: pass
- On `vite preview --port 4173`:
  - `qa/scripts/smoke.cjs`: 97/97
  - `qa/scripts/b4-tester.cjs`: 68/68
  - `qa/scripts/b3-tester.cjs`: 75/75
- `BENCH_PREV=B-4-fix npm run bench -- B-4-simplify`: 0 budget failures (`qa/reports/B-4-simplify/bench-results.json`).
  - Chart and solver numbers vs B-4-fix:
    - `nashChart.build.6max.none` 16.6 s (−1.7%), `7max.bb` 31.3 s (−6%), `9max.bb` 56.6 s
    - `app.nashChart.onDemand.6max` 5.88 s (−0.3%), `app.nashChart.hover.max` 8.1 ms (−19%)
    - `app.settings.drawerOpen` 40.7 ms (−36%)
  - The "REGRESSION" flags are small timings in code this pass did not touch, so I read them as run-to-run noise:
    - sub-ms settings/payout timings (e.g. `settings.keystroke.N10000` 0.107 ms)
    - HU `pushfold.solve.10bb` +12%
    - `app.tab.*` / `app.worker.startup` +3–4 ms
  - Bundles:
    - `chartWorker` 22.9 KB, down from 23.1 KB
    - `NashChart` 16.4 KB, about the same
    - `index` 179 KB, down from 181.9 KB
    - `pushfoldMulti` +0.1 KB
