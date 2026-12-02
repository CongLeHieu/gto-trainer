# B-5 simplify — quality cleanups (branch feat/B-5-study)

Quality only. Study reports and Push/Fold results were snapshotted before and after with `qa/scripts/b5-simplify-snapshot.mts`. It covers HU open and call, a 9-max ICM bubble call node (single and chipEV ↔ ICM), a 9-max ICM UTG open, and PKO with ↔ without bounty (call and open node, per-seat stacks). It also covers the uniform-stack bounty fallback and two Push/Fold solves, which are hashed.

**Result:** all strings, bands, shown frequencies, diffs, borderline lists, rounded ranges and labels are identical, and so are the Push/Fold hashes. 197 floats differ, all at ULP level (max relative 1.5e-15), in `pCalled`, `equity`, `reach` and `nodeReach`. The cause is `a * invRowW[h]` replacing `a / rowSum[h]`, plus the summation order in `rangeWeight`. No displayed value changes. The shipped Nash charts were not regenerated: the generation path uses the same CHART_TARGET / CHART_MAX_ITERATIONS values, now defined in pushfoldMulti.ts and re-exported by nashChart.ts. The shipped-chart tests pass.

| # | Item | Status | Files |
|---|------|--------|-------|
| 1 | `studyGames` checks `bountyCompareAvailable` itself and returns the effective `compare`, `choice` (effective) and `bountyCompare`. The UI's `cmp` / `shownCompare` are gone, and the mode select is disabled based on `sp.compare`. The store keeps the raw choice and compare. Controls render from `sp.choice`. Edits go through the new `editChoice` in study.ts, which implements the "pko follows stackSource" rule and applies edits on top of the effective choice, as before (QA T-1). New study.ts helpers `effectiveStack(stacks, node)` and `settingsHeroLabel(s, sp)` replace the UI's own versions. `effectiveChoice` is now generic. | done | study.ts, pushfoldMulti.ts, StudyTab.tsx |
| 2 | `StudyReport.band[]` / `shown[]` are filled in the worker, using the exported `shownFreq(freq, diffBb)` rule (next to `evBand`). A new `reportDiff(a, b)` is `strategyDiff` of the shown frequencies, or null when a node is rare. The UI no longer recomputes any of this. | done | study.ts, StudyTab.tsx |
| 3 | Root fix (stop rounding inside `solveMultiPushFold`) **not done**. `res.reach` and the Push/Fold tab are computed from the published 3-decimal strategies, so the outputs would change, and so would tests that pin reach to `rangePercent(push)` at 1e-6. Fallback done instead: one `rangeOf(src, j)` helper with a hoisted `ALL` array, and reach computed once as `res.reach[k] * pNode`. `pNode` is kept: computing reach from `nodeReach` (unrounded) would change `reach` and break `study.test` "HU call node … reach". | fallback | study.ts |
| 4 | Range weight, matrix and solver helpers: (a) `rangeWeight` in hands.ts, with `rangePercent = rangeWeight × 100`, bit-identical; used for nodeReach, pNode, rangeSummary, strategyDiff and Villain. (b) `matrixTables` exported; `vsRange` uses `invRowW`, so `rowWeights`/`rowCache` are removed. (c) `STUDY_SOLVE` uses `CHART_TARGET`/`CHART_MAX_ITERATIONS`, and the UI text reads `STUDY_SOLVE.target`. (d) `round3` exported from pushfoldMulti. (e) `confrontationBfs` always reads a matrix, computing it if not given (`bfMatrix`). (f) New `callProb` for atNode. (g) `MultiEvs` arrays are `Float64Array`s handed over from the sub-game without copies, with one shared NaN row for forced callers and one shared empty array. | done | hands.ts, pushfoldMulti.ts, nashChart.ts, study.ts |
| 5 | `villain`/`villainRange` are null at open nodes, where `responders` already covers it, and kept at call nodes. `Villain` is memoised, and its RangeGrid renders only while the `<details>` is open. A summary click opens it synchronously; the toggle event alone arrives a task later and b5-tester counts cells right after the click. | done | study.ts, StudyTab.tsx |
| 6 | Hover and selection live in a small `focus` store, read only by `Grid` and `HandDetail` via `useFocused`. Cell data is memoised per report (`StudyGrid`/`DiffGrid` → `Grid` → memo `Cell`), so a hover re-renders the grids' cell lists and the two changed cells, not `Results`. `selected` moved from the main store to `focus`. | done | StudyTab.tsx |
| 7 | New `components/display.ts` holds `fmtBb`, `pct`, `fmtBf`, `BF_LOCKED`, `UP`/`DOWN` and `diverging()`. They are used by IcmTab (bfColor, BF matrix), MultiPushFold (fmtBb) and Study (BF table now "> 100"/"∞" like ICM; DiffGrid and legend colours). `signed()` is exported from study.ts and used for DiffGrid sub-labels. The hatched "≈ hoà EV" cell and swatch use a new `.st-tie` class (`nc-mixed`-like) instead of an inline gradient. **Deviation:** the colour helper is NOT placed next to `CHART_BINS` in nashChart.ts. Importing nashChart from IcmTab / StudyTab pulled the whole chart lib chunk (4.3 KB) and the pushfoldMulti main chunk into the ICM tab, so it lives in display.ts. | done (moved) | display.ts, IcmTab.tsx, MultiPushFold.tsx, StudyTab.tsx, styles.css |
| 8 | worker.ts has one `multiSolved` LRU (24) keyed by `gameKey`, holding `{res, ms}`; the `evs` flag is `!!res.evs`. `multiSolve()` reuses an entry when it has EVs if needed, and either has the same target or every seat is within the request's own target. A tighter solve reused for Push/Fold is posted with the request's target and `converged: true`. EVs are stripped on the pushfoldMulti post. Behaviour change: a non-converged Study solve whose seats are all ≤ 0.002 is now reused by Push/Fold, which is correct for that target. | done | worker.ts |
| 9 | Un-exported `modeLabel`, `PURE`, `NEVER`. Removed `STUDY_TARGET` and `STUDY_MAX_ITERATIONS`, which are replaced by the chart constants. Split the controls into `SpotControls`. Shared test helpers (`m`, `NO_ANTE`, `choice()`, `solve()`) moved to tests/helpers.ts. | done | study.ts, StudyTab.tsx, tests/* |

## Test changes (adaptations to the new API; none weakened)
- study.test "games of a spot": the with ↔ without bounty case now uses per-seat stacks. It adds an assertion that uniform stacks fall back to one game.
- b5-study-edge "per-seat stacks chosen but none in the settings": the bounty comparison now falls back to `none`/`['chipEV']`. The gate moved from the UI into `studyGames`, as asked in item 1.
- At open nodes, `villain` and `villainRange` are now null. The tests assert that, and also the responder position / `res.call[2][5]` equality, which is stricter than before.
- `pushRaw` is a Float64Array, so `Array.from(...)` is used before `toEqual(number[])`.
- New tests/b5-simplify.test.ts (9 tests) covers: `shownFreq` and the report's band/shown, `reportDiff`, effective choice/compare, `editChoice` (pko rule, T-1), `effectiveStack`, `settingsHeroLabel`, `rangeWeight`/`callProb`, the `STUDY_SOLVE` constants and typed / NaN EVs.

## Bench budgets
`bundle.icm.2.js` (the shared ICM-field chunk) now also contains display.ts and Rollup names it `bundle.display.js` (3.03 / 1.58 KB). Its budget keys in bench/budgets.json were renamed (3.5 / 1.8 KB) and a note was added.

## Results
- `npx tsc -p .`: OK
- `npm test`: 410/410 (24 files)
- `npm run build`: OK
- Browser runs on vite preview :4173: smoke 110/110, b5-tester 62/62, fx-B5-ui 11/11, b4-tester 68/68, b3-tester 75/75; no console errors. An extra probe checked that `.st-tie` cells show the stripes over the action colour, that the diff colours are the same rgba values, and that the BF table reads "1.04".
- `BENCH_PREV=B-5-fix npm run bench -- B-5-simplify`: **0 budget failures** (qa/reports/B-5-simplify/).
  - A first run had 1 failure on `icm.malmuthHarville.N3`: 0.053 vs 0.05 ms, on unchanged code. The rerun measured 0.030 ms.
  - `study.report.9max.icm.cached` went from 0.22 to 0.35 ms because of the band/shown arrays (budget 25 ms).
  - Bundles: StudyTab +0.2 KB, study.js +0.5 KB, total of all bundles +1 KB.

## Notes
- While this ran, the working tree was committed as "WIP B-5: simplify cleanups in progress" (800352e) by someone other than this agent. Not committed by this agent: the bench/budgets.json change, this report and qa/reports/B-5-simplify/.
- The b3-tester run rewrote qa/reports/B-3/tester-mobile-390.png, and that change went into the WIP commit. It is a screenshot artefact.
