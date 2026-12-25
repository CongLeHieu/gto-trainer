# UX-2: ux-critic

Build at a02d170, checked at 390x844 (touch), 1100x800 and 1280x800. No P0/P1 found.
Screenshots are in `ux/`; grids-*, trainer-drawer-* and nash-* are contact sheets of crops.

## Passed
- No horizontal page scroll: all 7 tabs at 390 and 1280; all grid views and the lab at 390, 1100 and 1280.
- Keyboard: arrows, End, Ctrl+End, Enter and Shift+arrow paint work on Ranges; arrows on the Nash chart and drill grid; Space on the drill grid deals the next hand.
- Labels on phone: 10px in 24px cells (Study, Preflop, multi, lab), 11px on HU. Readable.
- Nash ramp: lightness rises at every step; solid cells have text contrast 4.52-14.9:1.
- Grade badges: shape, word and colour; text contrast 5.6-7.7:1 on the chip.
- Settings drawer: four clear groups, sticky footer, fields at least 40px on touch.
- Share image, icon and email share the header's eggshell, lacquer-red and sign-lettering look. Email checked in Chromium only, not in mail clients.

## Findings

### D-1 (P2) Nash chart: hatched cells are hard to read
- Screenshot: `ux/nash-hatch-and-focus.png` (A8o, 22, 33, QJo, KJo).
- Cause: stripes run behind the text in its own tone (`src/components/NashChart.css:10-11`). Computed text-on-stripe contrast: 2.82:1 on #A96F50 and #875039, 3.56:1 on #683A2B, 3.97:1 on #C49373. Phone text is 8.1px (hand) and 9.7px (value).
- Fix: keep stripes off the text. Either hatch only a corner (`linear-gradient` triangle, as `.pf-moved` does), or put stripes in the opposite tone: dark on light-text cells, light on dark-ink cells. Use the same mark in the legend.

### D-2 (P2) White focus / selection ring almost vanishes on eggshell cells
- Screenshot: `ux/nash-hatch-and-focus.png`, lower half (AKs focused).
- Cause: `.cell.hl` and `--focus` are #fff; 1.25:1 on #F1E4CF, 1.82:1 on #DBBA9C (`src/styles.css`, `.cell.hl`, `.cell:focus-visible`). The ring also fills the dark gap that would have separated it.
- Fix: `.cell.hl, .cell:focus-visible { outline: 2px solid #fff; outline-offset: 0; box-shadow: inset 0 0 0 2px #17110E; }`. Give it enough specificity to win over `.st-cell.st-changed`, or combine the two shadows there.

### D-3 (P2) Push/Fold and drill grids: a tapped cell is not marked
- Repro: 390 touch, Push/Fold > HU > Giải, tap J8s. The line below says "J8s: shove 100%", but the cell has no outline and `aria-selected=false`. In the drill, the outline stays on the dealt hand while the text describes another.
- Cause: `RangeGrid.tsx:43` passes only `highlight` to `hl`; `shown` is never drawn. Study, Preflop and Nash do mark it.
- Fix: without `highlight` or `onPaint`, use `hl={shown}`. In the drill keep the dealt-hand outline and add a second, dashed mark for `shown`.

### D-4 (P2) Side-by-side grids do not line up, so rows cannot be compared across
- Screenshots: `ux/compare-1100.png`, `ux/grids-1280.png`.
- Measured tops: chipEV / ICM / diff 864 / 882 / 845 (1100 and 1280); multi shove / call 927 / 940.
- Cause: summaries wrap to different line counts above each grid (`StudyTab.tsx:268-283`, `.st-summary` min-height 2.6em); the caller select makes one heading taller (`MultiPushFold.tsx:204-213`).
- Fix: `.st-grids-3 > div { display: grid; grid-template-rows: subgrid; grid-row: span 4; }`, or move the summary below the grid. For multi, give both h3 the same min-height, 40px, with `display:flex; align-items:center`.

### D-5 (P2) Radio and checkbox rows are still 22px high on touch
- Where at 390: Study and Push/Fold ("Mọi người cùng stack", "Open shove", "Tính bounty PKO") and three stack options in the Trainer config. The "Tay sát ngưỡng" hand links are 19px high, one per table row.
- Cause: the coarse-pointer rule (`src/styles.css`, "Every control is a 40px target") excludes checkbox/radio and `.link`; its comment overstates what it covers.
- Fix, in that media block: `label:has(> input:is([type=checkbox],[type=radio])) { min-height: var(--tap); display: inline-flex; align-items: center; gap: 6px; } .st-table .link { min-height: var(--tap); min-width: var(--tap); }`.

### D-6 (P2) Phone: results sit far below the settings
- Measured page position of the first grid at 390: Preflop 2833px (over 3 screens), lab 1596, multi 1495, Study 1394, Nash 954. Also 1249 on Preflop at 1280. Not caused by this diff.
- Fix: when a result exists, collapse the spot settings into a one-line summary ("BTN open · 25bb · chipEV · Sửa") using `<details>`.

### D-7 (P3) Comparison on phone: the action legend comes after all three grids
- The shove / fold / "hoà EV" key is rendered once after the diff grid (`StudyTab.tsx:290-297`), about 900px below the first grid.
- Fix: at 1000px and below, show the shared legend above the first grid.

### D-8 (P3) Two hints say the same thing
- Screenshot: `ux/compare-1100.png`. "Rê chuột, chạm hoặc dùng phím mũi tên…" appears in the legend and again as the empty detail text. It also shows mouse and arrow-key advice on phones, where it wraps to two lines.
- Fix: drop `GRID_HINT` from the Study legend (`StudyTab.tsx:297`). On `(hover: none)` show "Chạm một ô để xem chi tiết".

### D-9 (P3) The same action is named and cased differently
- Push/Fold, Study and drill legends: "shove", "fold". Preflop and lab: "Fold", "Raise 2bb", "All-in 25bb". Buttons: "Shove", "Fold".
- Fix: capitalise legend items in `RangeGrid.tsx:38-40` and `StudyTab.tsx:293-296`; keep lowercase only inside sentences.

### D-10 (P3) The lab was not brought to the same layout
- No `ActionLegend`; the action buttons above the grid act as the key. Detail stays below the grid at 1100 and 1280, since `.pfl-page` is 760px wide (`postflopLab.css:2`). Fold is striped here and solid elsewhere; stripes mean "hoà EV" in Study and "không đến được" in Preflop.
- Fix: solid `--act-fold` in `PostflopLab.tsx:81` and update the "Fold là ô kẻ sọc" note. Then reuse `grid-split` with a 1200px page.

### D-11 (P3) Drag-paint does nothing on touch
- Ranges at 390: dragging across 8 cells painted 0; a tap paints one. Existing mouse-only behaviour, but painting a range one 25px cell at a time is slow. The copy only mentions the mouse.
- Fix: pointer events plus `elementFromPoint`, behind a "Tô bằng ngón tay" toggle that sets `touch-action: none`, so page scroll still works.

### D-12 (P3) Small spacing faults
- The intro box touches the mode buttons in Trainer: `.intro` has `margin: -8px 0 12px`. Use `margin: 0 0 12px`. Not new.
- Drawer group titles touch their first label ("Giải đấu" / "Site preset"). Add `margin-bottom: 8px` to `.field-group legend`.
- After an answer, "Chia lại" and "Tiếp" are both eggshell primary buttons. Make "Chia lại" secondary once a hand is dealt.

## Lacquer identity
The header, primary button, Nash ramp and share image are distinctive. The weak spot is `--act-fold: #2b3642`: a cold slate that covers most of every action grid and reads as a generic dark dashboard inside warm lacquer. Try a warm neutral such as #3A3330 across all grids. Re-check it against `--cell` (#2C221C), which marks "not in range", and keep call, raise and all-in unchanged for colour-blind safety. This is a design choice for the user, not a defect.

## Top 5 design improvements
1. Nash: readable hatching and a two-tone ring (D-1, D-2).
2. Mark the tapped hand in every grid (D-3).
3. Line up compared grids (D-4).
4. 40px radio and checkbox rows on touch (D-5).
5. Collapse settings on phones once a result exists (D-6).
