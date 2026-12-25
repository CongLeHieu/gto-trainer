# UX-2 reviewer

Scope: `git diff origin/main...HEAD` (a02d170). No critical or major finding. Five minor ones.
Probes: `qa/scripts/ux2-reviewer-probe{,2,3}.cjs`, run against the existing `dist/` (not rebuilt; its timestamp is 5 minutes before the commit). The full test suite was not run.

## R-1 minor, CONFIRMED: "Đăng xuất" and "Thử lại" lose their 40px touch target
`src/styles.css:166` (coarse pointer rule). The old `header button { min-height: 40px }` covered `.link` buttons in the header; the new rule excludes every `.link`.
Scenario: signed-in user on a phone: "Đăng xuất" is 19px high (40px with the old rule; measured with injected `.hdr-user` markup). Same rule covers "Thử lại" / "Tải lại trang" after a failed session restore (`Auth.tsx:35-36`), not measured.
Fix: add `header button.link { min-height: var(--tap); }` in the coarse block.

## R-2 minor, CONFIRMED: the Ranges grid says a tap shows details, but a tap paints
`src/components/RangeGrid.tsx:48`. `GRID_HINT` ("Rê chuột, chạm hoặc dùng phím mũi tên để xem chi tiết") is also shown when `onPaint` is set.
Scenario: a phone user loads a range, taps AKs to read its frequency as the hint says, and AKs is overwritten with the brush (100% by default). There is no undo.
Fix: another hint when `onPaint` is set ("Chạm hoặc kéo để tô").

## R-3 minor, CONFIRMED: Shift+Home / Shift+End paint only the two ends
`src/components/HandGrid.tsx:60`. `onPaint(stop); onPaint(to)` assumes adjacent cells, but `gridMove` also returns row ends and grid corners.
Scenario: Ranges, focus 22, Shift+Home: 22 and A2o become 100%, 32o and 42o stay 0%. Ctrl+Shift+Home likewise changes AA far away.
Fix: paint only for arrow keys, or paint every cell between along the row.

## R-4 minor, PLAUSIBLE: the Preflop ICM grid can be named "chipEV"
`src/components/PreflopStudy.tsx:439`. The accessible name uses `moved ? 'ICM' : 'chipEV'`, but `moved` is null whenever `cmp` is null, including an ICM answer whose chipEV solution lacks the node (`:129-132`).
Scenario: an ICM node with no chipEV counterpart (e.g. a later node): the heading says ICM, a screen reader announces the grid as chipEV. No concrete spot was found.
Fix: pass `res.icm ? 'ICM' : 'chipEV'` to `Grid`, as the heading does (`:374`).

## R-5 minor, PLAUSIBLE: arrow keys are read twice by screen readers
`src/components/RangeGrid.tsx:48`, `src/components/NashChart.tsx` (`.nc-info`). Focus announces the cell's `aria-label`, and the `aria-live="polite"` line then changes to exactly the same string.
Scenario: NVDA / VoiceOver user moving through a Nash chart hears each long sentence twice. Not tested with a screen reader.
Fix: drop `aria-live` on these lines; the focused cell already says it.

## Checked, no finding
- Pointer: drag paints every crossed cell and stops on release; a tap paints once (no double paint from `click`); right button ignored.
- Keyboard: one tab stop per grid. After arrows on the drill mini grid, Space and Enter deal the next push/fold hand and focus returns to the spot. The only grid mounted with a drill listener is that mini grid, so the `isNative` change does not affect Study.
- `HandGrid` handlers read current props through a ref; `RangesTab` paints from the store, so no stale brush or lost cells.
- PostflopLab: the new `useMemo` is before the early return, returns [] for non-decision nodes; Enter opens, Space closes the detail.
- `container-type`: no grid collapsed in Ranges, Study, comparison, Preflop, Nash or the lab at 390 / 1120-1280px. At 390px two Nash labels ("16.5*", "12.5*") exceed their cell slightly.
- Settings drawer: by diff, every field is kept except "Tốc độ". The value stays in the settings and is still the default of the tournament run, which has its own select.
- Email templates: only `{{ .ConfirmationURL }}`, no script or secret. They still have to be pasted into Supabase (B-75a).
- No schema or RLS change.
