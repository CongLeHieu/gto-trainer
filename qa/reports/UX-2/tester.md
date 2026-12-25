# UX-2 tester: exploratory browser checks

Commit a02d170, `vite preview` on 4173, headless Chromium only. Not repeated: tsc, unit tests, build, smoke (reported green by the caller).
No unit tests added (this round: write under `qa/` only).

## Summary

| Check | Result |
|---|---|
| Grid keyboard (one tab stop, arrows and clamps, Home/End, Ctrl+Home/End, Tab and Shift+Tab leave): Ranges, Push/fold multi x2, HU x2, Nash, Study, Study comparison x3, Study preflop, drill mini grid, postflop lab | pass |
| Ranges: Shift+arrows, Enter/Space, drag, release outside, right click, 50% brush, touch tap | pass |
| Push/fold drill: focus / click / arrows in the mini grid, then Space or Enter = next hand (one step); S/F/C ignored after the answer | pass |
| Preflop drill, "Chơi cả giải": Space/Enter = next hand; late F (and S in the run) ignored | pass; these views have no mini grid, so the cell-focus case does not exist there |
| Study filters (6) on the 3 comparison grids and borderline lists; preflop filters | pass |
| Nash hover info, click selection, call chart | pass except T-2 |
| "Tay sát ngưỡng" selection | T-1, T-3 |
| Settings: 21 fields shown again after Lưu; stored speed `hyper` kept through edits, reload and satellite; Escape does not save | pass |
| Beginner popover at 1280 / 360 (6 terms in the drill: in view, Esc returns focus, keys do not leak; Study) | pass |
| No page overflow, 12 views at 360 / 390 / 1100 / 1280 | pass; T-4 is inside cells |
| Page / console errors | none |

## Findings

### T-1 (minor): first mouse click on a "Tay sát ngưỡng" hand is lost after keyboard use of the grid
Repro (`ux2-probe.cjs`, 1280, 1100 and 390): fresh page, Study, focus a grid cell and press an arrow (nothing clicked yet). With the pointer not crossing the grid, press on a hand in "Tay sát ngưỡng" (e.g. 75s).
Expected: 75s outlined with its detail. Actual: nothing is selected. Mousedown blurs the cell, the detail table collapses to one line, and the link moves up 33-70px before mouseup (1280: y 441 -> 389). A second click works. No failure once a hand has been clicked, or when the pointer crosses the grid first.
Suspected: blur sets hover to -1 (`src/components/HandGrid.tsx`, `on.blur`) and `HandDetail` in `src/components/StudyTab.tsx` changes height. The blur logic existed before this commit; arrow keys make it easier to reach.

### T-2 (minor): info of the focused cell is lost when the pointer passes over the grid
Repro (`ux2-grids.cjs`, `ux2-study.cjs`): Nash chart, KK clicked earlier, focus KJo, move the pointer across the grid and out.
Expected: info returns to KJo, which still has focus. Actual: it shows KK (the clicked hand). Study does the same (focus 88, detail goes back to 54s). With no clicked hand the hover value is cleared to -1, i.e. the hint text (from the code, not run separately).
Suspected: `HandGrid.tsx` `onMouseLeave` calls `onHover(-1)` without considering focus. Same logic before this commit.

### T-3 (minor): grid tab stop does not follow a hand chosen from the list
Repro (`ux2-probe.cjs`): Study, click AA in the grid, click 75s in "Tay sát ngưỡng". 75s is outlined, but the tab stop stays on AA, so tabbing into the grid shows AA's detail. If no cell had focus before, the tab stop is 75s as expected.
Suspected: `HandGrid.tsx`, `stop = focused >= 0 ? focused : Math.max(hl, 0)`; `focused` is never reset when the selection changes from outside. New in this commit.

### T-4 (minor, cosmetic): two Nash values are 1-2px wider than their cell on phones
Repro: Nash chart, UTG 8-max BB ante, touch viewport 320-414: K9s "16.5*" and J9s "12.5*" (390: content 26px, cell 24px). Still readable in the screenshot; no page overflow.
Suspected: `.nc-cell .nc-val` font size in `src/components/NashChart.css`.

## Observations (not counted as bugs)
- Shift+End / Shift+Home paint only the start and end cells, not the cells between (from A6s: 20 and 25). The UI only promises Shift + arrows.
- A drag that leaves the grid and comes back with the button held does not resume painting.
- Phone cells in Ranges are 26.6 x 26.6px.

## Scripts
`qa/scripts/ux2-lib.cjs` (helpers), `ux2-grids.cjs`, `ux2-ranges.cjs`, `ux2-drill.cjs`, `ux2-study.cjs`, `ux2-settings.cjs`, `ux2-popover.cjs`, `ux2-layout.cjs`, `ux2-lab.cjs`, `ux2-probe.cjs`. Each ran in under a minute.
FAIL lines expected until fixed: grids 1 (T-2), study 3 (T-1, T-2, T-3), probe 3 (T-1), layout 1 (T-4).
Not covered: Firefox / Safari, screen readers, signed-in state, touch drag.
