# Reviewer: QA round B-4 (feat/B-4-nash-chart)

Scope: `git diff origin/main...HEAD`. I found no bugs in `nashChart.ts`. The grid has 39 stacks (1 to 20 in steps of 0.5). A class counts as played when its frequency is at least 0.5. `chartRow` picks the largest grid stack at or above that threshold, returns `CHART_PLUS` when that is the last stack, and flags a class (`gaps`) if any smaller grid stack falls below the threshold. `bbCall[k] = call[k][n-1]` matches the `call[k][j]` layout in `pushfoldMulti.ts:81`. The encoding round-trip is exact: values are multiples of 0.5, and the largest one, 20.5, encodes to index 41 of a 62-character alphabet. The shipped target (0.002) equals the solver's `DEFAULT_TARGET`, so the worker's on-demand charts match the shipped ones. The worker cache, progress and abort reuse the B-3 `compute.ts` paths: abort terminates the worker, progress from superseded requests is dropped, and `onDone` writes to the `key` captured in the closure, so a chart computed while the user looks at another setup is stored under the right key.

## R-1 (major): a failed Nash chart chunk load breaks the whole Push/Fold tab until the page is reloaded (CONFIRMED)
`src/components/SolverTab.tsx:15,31`. `React.lazy` caches a rejected import for good. The Suspense has no error boundary of its own, so the nearest boundary is App's per-tab `ErrorBoundary`, which replaces the whole `SolverTab`, including the multi/HU/chart buttons. "Thử lại" renders the same lazy component again, and it throws the same error at once. `viewStore` keeps `view: 'chart'`, so switching tabs and coming back does not help either. The same pattern exists for the tabs, but this branch adds a sub-view whose failure takes down the views that still work.
Scenario: the tab is open, a new deploy replaces the hashed chunk (or the user is offline), and the user clicks "Nash chart". From then on the error panel is all the user sees in that tab.
Repro: `qa/scripts/review-b4-lazy-reject.cjs` shows the factory is called once and every later render throws the cached error.
Fix: give the chart view its own `ErrorBoundary` inside `SolverTab`, with `onReset` doing `setView('multi')` so the selector stays usable. Build a retrying lazy (a new `React.lazy(...)` instance on reset), or wrap the import in `lib/lru.lazy`, which already retries. Show the message through `workerErrorMessage`.

## R-2 (minor): `err` is global and sticky, and a failed load of a shipped chart is never retried (CONFIRMED by reading)
`src/components/NashChart.tsx:37,72-80,143-144`.
- If `loadShipped()` fails, `err` is set and "Đang tải chart…" is hidden. The effect deps `[chart, shipped]` do not change, so nothing retries. The message tells the user to "Bấm Solve để thử lại", but shipped setups have no Solve or "Tính chart" button.
- `err` is only cleared by `compute()`. A compute error for setup A therefore stays on screen next to the chart of setup B. Likewise, after a shipped load fails and later succeeds (the user switches to a non-shipped setup and back, and `lru.lazy` retries), the chart and the stale error appear together.
Fix: store the error per key (`err: { key, msg }`) and show it only when `key` matches. Clear it at the start of the load effect. Add a "Thử lại" button for shipped-load errors that clears `err` and re-runs the effect, for example via a `retry` counter in the deps. Use chart-specific wording ("Tính chart" or "Thử lại") instead of "Solve".

## R-3 (minor): during a chart computation the user can neither cancel it nor run anything else in the worker (PLAUSIBLE)
`src/components/NashChart.tsx:130-142`, `src/lib/worker.ts:60-69`.
- The progress and "Huỷ" controls only render when `!chart && !shipped`. If the user switches to a shipped setup, or to a non-shipped one that is already computed, while a computation runs, no cancel control is visible.
- The worker computes synchronously (39 solves, about 10–16 s for 7- to 9-max) and keeps going after the view unmounts. Every other worker request waits behind it, from the equity tab and the multiway solver, for example. Those UIs then appear frozen with no hint why.
Fix: show the busy/progress/cancel row whenever `busy` is true, whatever setup is selected. Optionally mention the running chart in other tabs, or cancel it when the chart view unmounts (the result would be lost, so this is a trade-off).

## R-4 (minor): once the user picks a table size or ante, the "follow settings" default cannot be restored (CONFIRMED by reading)
`src/components/NashChart.tsx:62-63,96,108,113`. `st.n` and `st.ante` change from `null` to a value on the first pick and never go back. With a non-standard settings ante such as BB ante 1.5bb, the extra option exists only while `setup.ante` is that value. After the user picks a standard ante, that option leaves the dropdown, so the settings' ante cannot be chosen again and later changes to the settings are ignored for the rest of the session.
Fix: build the option list from `STANDARD_ANTES` plus `settings.ante` (not `setup.ante`). Add a "Theo thiết lập giải" option that sets `ante`/`n` back to `null`.

## R-5 (minor): unchecked decoded values (PLAUSIBLE, only reachable through a malformed or regenerated JSON)
`src/components/NashChart.tsx:54`, `src/lib/nashChart.ts:148-166`.
- `chartColor` calls `BINS.find(...)!.color`. Any decoded value above `CHART_PLUS` is possible: the alphabet decodes up to 30.5. Such a value makes `find` return undefined, and the render crashes.
- `decodeChart` ignores the file's `grid`/`threshold` and does not check `push.length === n-1`.
- `encodeRow` silently rounds stacks that are not multiples of 0.5 when a custom `grid` is used.
The tests guard the shipped file, so none of this can happen today. Fix: clamp in `chartColor`. In `decodeChart`/`loadShipped`, check `file.grid` against `CHART_MIN/MAX/STEP` and the row counts. Throw in `encodeRow` when `v / CHART_STEP` is not an integer.

## Checked, no issue found
- Monotonicity flagging and the `20+` / `—` semantics, including the gap check below `top` only.
- The `opener` clamp when `n` shrinks.
- `ante.type === 'none'` is normalised to amount 0 before `chartKey`, so the cache and the shipped lookup agree.
- The `live` guard in the load effect.
- The cache-hit path in the worker posts no progress, which is fine.
- `lru.lazy` retries `loadShipped` and the worker's dynamic import.
- An abort while `getTieMatrix` is loading is safe because the worker is terminated.
