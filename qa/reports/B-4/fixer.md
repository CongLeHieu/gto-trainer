# B-4 fixer report (feat/B-4-nash-chart)

Inputs: `qa/reports/B-4/{tester,poker-critic,reviewer,performance}.md`. Nothing committed; all changes are in the working tree of `/home/user/wt-B-4`.

## Duplicates merged
- T-1 = R-2 (sticky error, no retry of the shipped chart).
- T-3 = R-4 (custom ante option disappears, no way back to "follow settings").
- F-1 ≈ R-3, second half (the chart blocked the single worker).
- P-5 (second half: wrong comment about which hands have gaps) is part of the P-2 fix.

## Findings

| ID | Sev | Status | Files changed | Test added / updated |
|---|---|---|---|---|
| P-1 chart not converged; frequency ≥ 0.5 reads solver noise | major | fixed | `src/lib/pushfoldMulti.ts` (new `margins` option: EV(shove)−EV(fold) and EV(call)−EV(fold) against the final average strategies; forced caller = +∞), `src/lib/nashChart.ts` (classification by EV margin, `CHART_EPS` = 0.01bb indifference band, `CHART_TARGET` = 0.0002, `CHART_MAX_ITERATIONS` = 3000, used by shipped and on-demand charts), `src/components/NashChart.tsx` + `src/styles.css` (hatched `.nc-mixed` cells, legend swatch "≈ hoà EV"), regenerated `src/lib/nash-charts/*.json` | `tests/nashChart.test.ts`: 4 stability tests compare shipped charts with a 4× tighter solve (0.00005, converged) at 16bb 9-max no ante (the A3s/99 region), 10bb 9-max BB ante, 4.5bb 8-max no ante and 17bb 7-max classic. ≤ 0.5% of checked cells may differ (measured: 3–8 of 7,436 cells per stack flip, all within 0.008bb of the band edge; the old rule moved ~10%). Also a test that pins UTG A3s as a shove at 16bb and 99 as a fold. Margin unit tests are in `tests/b4-fix.test.ts`. |
| P-2 "largest stack" hides fold bands; "20+*" contradicts itself | major | fixed | `nashChart.ts` (value = lowest unbroken stack, so "played at every stack ≤ S" always holds; deeper played stacks are stored as ranges per class; header comment corrected: gaps also hit pairs and broadways), `NashChart.tsx` (tooltip "ở mọi stack ≤ Sbb; còn chơi ở 9–20+bb — không đơn điệu (*)"; footnote under the grid lists every * hand, e.g. "A5s: ≤5, 6, 9–20+"). A 20+ value can no longer have a *. | `chartRow` range tests in `tests/nashChart.test.ts` and `tests/b4-nash-chart-edge.test.ts`; shipped invariants (ranges above the value, ordered, disjoint). `b4-tester.cjs`: footnote count = * cells. |
| P-3 no warning that open-raise/limp beats shoving above ~12–15bb | minor | fixed | `NashChart.tsx` ("Cách đọc" item) | smoke / b4-tester render |
| P-4 one-caller model vs HRC/ICMIZER at early seats | minor | fixed | `NashChart.tsx` (note: differs mostly at UTG–LJ) | — |
| P-5 8-max = 9-max without UTG (no / BB ante); comment | minor | fixed | `NashChart.tsx` (note), `nashChart.ts` (comment) | the 9-max k+1 = 8-max k identity test is kept (now also for every caller) |
| P-6 only a BB call chart | minor | fixed | `nashChart.ts` (`call[k][j]` for every caller j > k, same solves), `NashChart.tsx` ("Call vs shove" + "Người call" select, title "SB call khi BTN all-in") | `tests/b4-nash-chart-edge.test.ts` (SB vs BTN, BTN vs CO exist; BB calls a BTN shove wider than the SB), `tests/nashChart.test.ts` (call rows null for j ≤ k); smoke + b4-tester check SB-vs-BTN against the JSON |
| F-1 chart build monopolises the single worker | medium | fixed | new `src/lib/chartWorker.ts` (one grid stack per request), `src/lib/chartPool.ts` (`chartPoolSize` = clamp(cores − 1, 2, 4) workers, each pulls the next stack; the pool exists only while a chart is computed), `src/lib/matrices.ts` (matrix loaders shared by both workers), `src/lib/worker.ts` (no `nashChart` kind any more) | `tests/b4-fix.test.ts` (pool size); b4-tester: the HU solver answers while a chart computes |
| F-2 cancel drops worker caches; charts lost on reload | medium | fixed | `chartPool.ts` (cancel terminates only the chart workers), new `src/lib/chartStorage.ts` (encoded chart files in localStorage `gto.nashCharts.v2`, last 6, try/catch, stale parameters dropped) | `tests/b4-fix.test.ts` (round trip, cap, quota error, malformed / stale / mismatched entries); b4-tester: computed chart survives a reload |
| F-3 thin headroom; constant time estimate | low | fixed | `NashChart.tsx` (estimate before start from the bench rate per table size ÷ pool size; while running "còn ≈ X giây" from the measured pace, i.e. from the first solved stack on) | b4-tester: progress shows the remaining time |
| Ship all standard setups | — | done | `SHIPPED_SETUPS` = 2/6/7/8/9-max × none / BB 1bb / classic 12.5% + HU classic 10% (16 files), one lazy chunk each via `import.meta.glob` (`src/lib/shippedCharts.ts`); biggest is 9-max at 4.4 KB gz; old `src/lib/nash-charts.json` deleted; `qa/scripts/gen-nash-charts.ts` writes one file per setup (≈ 2 min with `xargs -P 4`) | `tests/nashChart.test.ts`: file set = SHIPPED_SETUPS, parameters current, lazy loader finds every setup |
| Warm start | — | deferred (skipped) | — | Not implemented. Your rule: only if a test proves classification identical to a cold solve. Seeding CFR+ regrets from a neighbouring stack changes the averaged strategy at a fixed target, so equality is not expected. The pool already gives the planned parallel speed-up. |
| R-1 failed chart chunk breaks the whole tab | major | fixed | `SolverTab.tsx` (own `ErrorBoundary` around the chart view; a failed import replaces the `React.lazy` with a fresh one; every "Nash chart" click remounts the boundary, i.e. retries; "Thử lại" goes back to the multi view), `ErrorBoundary.tsx` (optional `format`, used with `workerErrorMessage`) | b4-tester: block `NashChart-*.js` → error inside the tab, selector still there, the next click loads the view |
| R-2 / T-1 sticky global error, no retry of the shipped chart | major / minor | fixed | `NashChart.tsx` (error stored as `{ key, msg }` and shown only for that setup; cleared when a load starts; the load effect depends on the key and on a `reload` counter; "Tải lại chart" button), `shippedCharts.ts` (one automatic retry after 600 ms) | b4-tester: block the chunk → error + "Tải lại chart"; unblock + click → chart loads and the error is gone; 7→9 path also clears it |
| T-2 error text says "Solve" | minor | fixed | `workerError.ts` (`workerErrorMessage(message, action = 'Solve')`), chart view passes "Tải lại chart" / "Tính chart", the view boundary passes "Nash chart" | `tests/b4-fix.test.ts`; existing B-3 texts unchanged (`tests/b3-fix.test.ts` green) |
| R-3 progress / cancel hidden when another setup is shown | minor | fixed | `NashChart.tsx` (status row with "Đang tính chart khác (7-max, BB ante 0.5bb) — Stack n/39, còn ≈ X giây" and "Huỷ" whenever a chart is computing) | b4-tester: visible on a shipped 9-max while 7-max computes |
| R-4 / T-3 cannot get back to the settings' ante / size | minor | fixed | `NashChart.tsx` (options = standard antes + settings ante + current ante; "Theo thiết lập giải (…)" option resets n / ante to follow the settings) | b4-tester custom-ante page check |
| R-5 unchecked decoded values | minor | fixed | `nashChart.ts`: `decodeChartFile` checks grid / eps / target; `decodeChart` checks n, ante, row counts, null rows, characters in 0 / 1..20.5, mixed classes, ranges. `encodeValues` throws on values that are not multiples of 0.5. `chartColor` (moved to lib) falls back to the last bin. | `tests/b4-nash-chart-edge.test.ts` (each rejection case, `chartColor` out of range / NaN) |
| F-4 hover re-renders 169 cells | info | not changed | — | hover.max 10.0 ms (≤ 25) |
| F-5 / F-6 | info | no action | — | — |
| Ideas (drill mode, ICM/PKO overlays, unequal stacks) | — | not in scope | — | — |

## Measured after the fix
- The shipped charts were regenerated at target 0.0002 (all subgames converged). With the cap at 3,000 iterations, the worst 9-max stack needs about 500 iterations per seat. Generation: 9-max 41–62 s, 8-max 33–44 s, 7-max 27–31 s, 6-max 17–21 s, HU about 1 s, all within about 2 minutes on 4 processes.
- Mixed (hatched) cells: about 20–50 per 169-cell chart. These are the boundary hands that are worth less than 0.01bb either way.
- Non-monotone (*) cells: 29–78 per multi-way chart (all rows, including callers).
- Example (9-max no ante, UTG): A5s "5*" with the footnote "≤5, 6, 9–20+"; A3s "4.5*" with "≤4.5, 11.5–16, 19.5–20+"; 99 14.5.
- Pair order: UTG 99 is 14.5 but 88/77/66 are 16*. The tight solve agrees (99's margin at 16bb is −0.014bb), so this is an equilibrium quirk of the one-caller model, not noise. Worth a poker-critic re-check.

## Not changed / stale
- The one-off QA scripts from the B-4 round still read the old single `nash-charts.json` format: `qa/scripts/pc-B4-*.ts`, `qa/scripts/b4-tester-probe.mts` and `bench/nashChart.explore.ts` (which imports the removed `CHART_THRESHOLD`). They are not part of tsc, the tests or `npm run bench`. I left them as the round's evidence.
- My exploration script is `qa/scripts/fx-B4-margins.ts` (margins vs target for the boundary hands).
- `docs/BACKLOG.md` is owned by the PM and was not edited. `docs/PARITY.md` was updated to describe the Nash chart row as it now behaves.

## Budgets adjusted (justification in the `bench/budgets.json` `_doc`)
- `nashChart.build.{6max.none,7max.bb,9max.bb}`: 12/18/25 s → 27/46/80 s. These are sequential Node builds, now about 3.5× slower because the solve is 10× tighter (P-1). Measured 16.9 / 33.3 / 58.1 s. The browser divides this by the pool size, and all three setups are now shipped.
- `bundle.NashChart.js`: 9 / 4.2 KB → 19.7 / 7.9 KB, measured 17.05 / 6.88. The chunk now also holds the former `nashChart.js` chunk plus decode validation, ranges, every-caller charts, the pool and the localStorage store.
- Removed: `bundle.nashChart.js` and `bundle.nash-charts.js`. These chunks no longer exist.
- Added: `bundle.chartWorker.js` (22.7 / 10.0 KB) and one `bundle.nash-<n>-<ante>.js` per shipped setup (1.15× size). The largest is 13.2 KB raw / 4.4 KB gz.

## Final command results
| Command | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass: 18 files, 340 tests |
| `npm run build` | pass |
| `node qa/scripts/smoke.cjs` (vite preview :4173) | 97/97 |
| `node qa/scripts/b4-tester.cjs` (vite preview :4173) | 68/68 |
| `node qa/scripts/b3-tester.cjs` (regression) | 75/75 |
| `BENCH_PREV=B-4 npm run bench -- B-4-fix` | 0 budget failures. Results are in `qa/reports/B-4-fix/bench-results.json`. app.nashChart.onDemand.6max (6-max BB ante 0.5bb, pool) 5.9 s; open 62 ms; switch 49 ms; hover.max 10 ms; TBT 0 everywhere. The +x% REGRESSION flags are the intended changes listed above. |
