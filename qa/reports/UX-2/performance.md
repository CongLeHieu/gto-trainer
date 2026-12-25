# UX-2 performance review

Branch `claude/project-thread-t0edzx` at a02d170, base origin/main 94b77a6. Container: 4 vCPU shared with other agents, headless Chromium, port 4176. Scope: bundle sizes and hand-grid interaction only; no solver code changed, so the core, solver and full app benches were not run. `dist/` is byte-identical to a fresh build of HEAD.

**Verdict: one budget fails because of this change (first-load JS, F-1). The hand grids stay well under one frame per step; keyboard focus and Ranges painting cost about twice as much as on origin/main, which is not visible to a user.**

## Bundles (KB raw / gzip)

| chunk | HEAD | budget | origin/main | gz delta | status |
|---|---|---|---|---|---|
| index.js | 198.76 / 66.71 | 200 / 66 | 195.65 / 65.56 | +1.8% | **FAIL** (gz) |
| index.js, production env | 206.52 / 69.18 | 205 / 68.4 | 203.42 / 67.97 | +1.8% | **FAIL** (raw and gz) |
| index.css | 44.91 / 14.14 | 47 / 14.8 (was 13 / 3.8) | 43.38 / 13.77 | +2.7% | ok, re-based |
| TourneyRun.css | 0.90 / 0.42 | 1.05 / 0.5 (was 0.45 / 0.3) | 0.85 / 0.40 | +3.6% | ok, re-based |
| GradeBadge.js (was drill.js) | 13.69 / 6.33 | 15.7 / 7.3 (new) | 12.77 / 5.86 | +8% | ok |
| NashChart.js | 9.99 / 4.46 | 11.8 / 5.2 | 10.23 / 4.49 | -0.7% | ok |
| NashChart.css | 0.59 / 0.33 | 0.72 / 0.45 | 0.62 / 0.39 | -15.5% | ok |
| StudyTab.js | 25.02 / 8.90 | 28.8 / 10.8 | 25.23 / 8.89 | +0.1% | ok |
| PreflopStudy.js | 20.50 / 7.76 | 23.9 / 9 | 20.88 / 7.83 | -0.9% | ok |
| PreflopStudy.css | 2.81 / 1.03 | 3.9 / 1.37 | 3.29 / 1.19 | -13.4% | ok |
| all JS + CSS | 1,019.3 / 401.9 | n/a | 1,014.4 / 400.0 | +0.5% | info |

Every other chunk is within budget and moved by 3% gz or less in either direction (LabPage.css -3.2%). TourneyRun.js (11.35 of 11.6) and pushfoldMulti.js (5.96 of 6) are near their budgets, unchanged by this branch.

The written reasons for the re-basing are in `_doc_ux2` of `bench/budgets.json`. Both re-based budgets were already exceeded on origin/main. Five more chunk files that had no budget got a first one at 1.15x: HandsTab.js, CustomDrills.js, CustomDrills.css, TournamentSettingsDrawer.js, drillFilter.js.

## Hand grids: cost per cell

Method: `bench/handGrid.app.cjs` steps through all 169 cells with dispatched events in both builds, alternating which goes first, with one warm-up round. "ms" is event to React commit plus forced style and layout (no paint or compositing): median cell, then worst cell, each the median over rounds. 6 rounds at normal speed.

| step | HEAD median / max | origin/main median / max | cells whose DOM changes (HEAD) |
|---|---|---|---|
| Nash hover | 0.9 / 4.7 | 0.9 / 4.3 | 2 |
| Study hover | 1.2 / 4.8 | 0.8 / 4.6 | 2 |
| Preflop hover | 1.4 / 5.4 | 1.2 / 7.9 | 2 |
| Ranges hover (new detail line) | 0.4 / 2.6 | 0.1 / 0.3 | 0 |
| Nash focus | 1.8 / 5.9 | 0.9 / 5.9 | 2 |
| Study focus | 1.7 / 7.3 | 1.2 / 6.5 | 2 |
| Preflop focus | 2.1 / 9.4 | 1.2 / 5.7 | 2 |
| Nash arrow key | 1.3 / 6.6 | not available | 2 |
| Study arrow key | 1.7 / 6.1 | not available | 2 |
| Preflop arrow key | 2.3 / 10.0 | not available | 2 |
| Ranges arrow key | 0.8 / 3.8 | not available | 2 |
| Ranges paint drag | 1.8 / 6.2 | 0.8 / 3.7 | 1 |

With a 4x CPU slowdown (1 to 2 rounds, only Nash and Ranges, noisy):

| step | HEAD median / max | origin/main median / max |
|---|---|---|
| Nash hover | 4.1 / 13.2 | 3.4 / 13.6 |
| Nash focus | 11.1 / 36.4 | 3.4 / 13.4 |
| Nash arrow key | 7.6 / 21.3 | not available |
| Ranges paint drag | 8.8 / 28.4 | 4.4 / 14.6 |

- The existing hover budget is 25 ms (`app.nashChart.hover.max`). The worst hover here is 5.4 ms. This script is not the budgeted bench, so the comparison is indicative.
- Memoisation works: a hover or key press changes two cells. The parent maps 169 elements per step, a fixed cost that does not grow with players, stacks or data.
- Focus costs more because the grid also moves its tab stop (`setFocused`) and `focus()` called from a script commits blur and focus separately. An arrow key batches part of this.
- No page errors in any run.

## Findings

### F-1 (medium): first-load JS is over budget
`src/App.tsx:3`, `src/components/HandGrid.tsx`, `src/components/RangeGrid.tsx`, `src/components/RangesTab.tsx`

`RangesTab` is imported eagerly, so the new HandGrid (3.5 KB rendered), gridNav (0.7 KB) and RangeGrid / RangesTab growth (0.7 KB) land in the chunk every visitor downloads, although the Trainer tab opens first. The budget is not raised, because a small fix exists.

Fix: load `RangesTab` with `lazyRetry`, like IcmTab, StudyTab, SolverTab and HandsTab. Prototyped in a scratch copy:

| | HEAD | prototype | budget |
|---|---|---|---|
| index.js gz | 66.71 | 64.2 | 66 |
| index.js gz, production env | 69.18 | 66.6 | 68.4 |
| index.js raw, production env | 206.52 | 199.6 | 205 |
| Ranges tab, cold click to grid, 5 runs, local server | 29-35 ms | 27-33 ms | n/a |

The prototype typechecks, passes the b81, b82 and ux2 tests, and gave no page errors. On a real network the first click on Ranges also waits for about 4 KB gz of extra chunks; the local timing does not show that.

### F-2 (info): painting in Ranges rebuilds all 169 cells
`src/components/RangeGrid.tsx:28`

Each painted cell makes a new `range`, so every cell object is new and every memoised cell re-renders, although one cell changes. I prototyped reusing unchanged cell objects: 1.2 ms against 1.2 ms per cell at normal speed, 10.8 against 10.2 at 4x slowdown. No gain, so no change is recommended.

### F-3 (low): share image size
`public/og.png` is 335 KB. The app never loads it; only link-preview crawlers do. A palette PNG or JPEG would be smaller. Not measured.

## Optimizations done
None in `src/` (out of scope). F-1 is ready for the fixer.

## Not covered
Real pointer input, touch devices, paint and compositing time, Study and Preflop under CPU slowdown, time-to-interactive per tab, and the postflop lab grid.
