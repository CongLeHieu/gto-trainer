# UX critic — round P4-1 (postflop lab, turn + river)

Scope: `/?lab=postflop` after the turn change (`src/components/PostflopLab.tsx`, `src/components/postflopLab.css`).
Build: fresh `npm run build`, served with `vite preview --port 4175` (server stopped afterwards). Viewports 1280x800 and 390x844 (DPR 2, touch).
Flow tested: Mẫu turn → Giải (~1.7 s) → OOP Check → IP Check (`· sang river`) → river picker → 4♠ (strategies load in ~300 ms) → breadcrumb back → another river → Gốc → OOP Bet 50% → IP All-in → OOP `Call 24 bb · all-in, chia nốt river`.
No console errors. No horizontal scroll at 390 px (scrollWidth 390). River buttons: 44x54 on desktop, 49x54 on phone (larger than the 40 px minimum). Focus ring on a river button: 2 px solid white outline (visible).

Screenshots (all in `qa/reports/P4-1/`): `ux-{desk,phone}-01-form` … `-09-allin-called`. The key ones are `-05-river-picker`, `-07-river-loading`, `-08-river-node` and `-09-allin-called`.

## Findings

### D-1 (Major) Picker is one flat 2→A list; on phone, ranks wrap across rows and a board card shifts the whole grid
`ux-phone-05-river-picker.png`, `ux-desk-05-river-picker.png`; `PostflopLab.tsx:278-283`, `postflopLab.css:378`.
The cards come out in a single `auto-fill` grid: 14 per row on desktop and 6 per row on phone. A rank therefore never lines up in a column. On phone, row 1 is `2♦ 2♥ 2♠ 3♣ 3♦ 3♥` and row 2 starts with `3♠`. Board cards are simply left out, so every card after them moves one slot. To find "the 9♥" you have to read the cards one by one. The order also runs low→high, while every 13x13 grid in the app runs A→2.
Fix: use a fixed rank × suit matrix, with board cards kept as empty, disabled slots so the layout never changes.
- Markup: loop `RANKS` from high to low (A…2). For each rank, render a row of 4 suit slots. A slot is a `<button>` when the card is in `n.cards`, otherwise `<span className="pfl-river pfl-river-dead" aria-hidden>`.
- CSS:
  ```css
  .pfl-rivers { grid-template-columns: repeat(4, minmax(44px, 1fr)); max-width: 260px; }      /* phone: 13 rank rows x 4 suits */
  @media (min-width: 700px) { .pfl-rivers { grid-auto-flow: column; grid-template-rows: repeat(4, auto);
    grid-template-columns: repeat(13, 44px); max-width: none; } }                              /* desktop: 4 suit rows x 13 ranks */
  .pfl-river-dead { visibility: hidden; }
  ```
  On phone this gives 4 columns at ~60 px each, which is a better tap size than the current 6.

### D-2 (Major) Changing the river is hidden; the river crumb links to the current node
`ux-desk-08-river-node.png`; `PostflopLab.tsx:210-216, 247-253`.
To try another river, the user has to work out that the crumb *before* "River 4♠" ("IP Check") reopens the picker. The "River 4♠" crumb looks like a link but does nothing, because it points at the current node (true for every last crumb). The dealt river on the board looks exactly like the turn cards, so nothing tells the user it can be changed.
Fix:
1. Render the last crumb as plain text, `<span aria-current="step">`, not as a `button.link`.
2. Add `<button className="link" onClick={() => setPath(path.slice(0, chanceIdx + 1))}>Đổi lá river</button>` next to the board whenever `riverCardsAlong` is not empty. Better still, make the river card itself that button.
3. Set the river card apart from the turn board, e.g. `.pfl-board .pfl-river-card { margin-left: 10px; box-shadow: 0 0 0 2px var(--lacquer), 0 2px 6px #0008; }`.
4. When you return to the picker, mark the river you came from with `aria-pressed` / `.hl` so a user comparing rivers can see which ones they have already looked at.

### D-3 (Major, a11y) Focus is lost after every navigation (river pick, action, crumb)
Playwright: after a keyboard pick of 4♠, `document.activeElement` is `BODY`. `PostflopLab.tsx:233, 258`.
The clicked button unmounts when the view switches between picker and decision view. A keyboard or screen-reader user goes back to the top of the page and has to tab through the back link, two sample links, 9 form fields and the Giải button to reach the new node. On phone, the viewport stays wherever the old content was.
Fix: put `tabIndex={-1}` and a ref on the node heading (`<h3>` at `:277` and `:305`). After `setPath`, call `headingRef.current?.focus({ preventScroll: false })` (a `useEffect` on `nodeId` in `Result` is enough). Add `h3:focus { outline: none }` or a subtle focus style so it does not flash a ring for mouse users.

### D-4 (Minor) The river loading state is far away from where the user tapped and is not tied to the tapped card
`ux-desk-07-river-loading.png`; `PostflopLab.tsx:280, 285`.
While a river loads, all 48 buttons go to 50 % opacity and "Đang tải chiến lược river…" appears *under* the grid. On phone that text is below 8 rows of cards, often off-screen. The load is short here (~300 ms), so what the user actually sees is a dim flash of the whole grid. A slow device or a bigger tree will show a frozen-looking grid with no feedback near the finger.
Fix: keep the other buttons enabled-looking. Mark only the tapped card (`aria-busy="true"`, `.pfl-river[aria-busy=true] { outline: 2px solid var(--gold-leaf); animation: pfl-pulse 1s infinite }`). Block repeat taps with a guard in `enterRiver`, not with `disabled`. Move the status line above the grid, next to the `<h3>` (e.g. `Chọn lá river · pot 12 bb — đang tải 4♠…`). Wait ~150 ms before dimming anything so fast loads don't flicker.

### D-5 (Minor) Action buttons are 36 px tall on phone
Measured 36 px (`.pfl-act` rows, `ux-phone-04-ip-after-check.png`); `postflopLab.css:365`.
Below the 40 px target. On phone they also stack one per line at uneven widths (row-wrap of inline-flex), which looks ragged next to the 4-column picker.
Fix: `@media (max-width: 560px) { .pfl-act { min-height: 44px; width: 100%; justify-content: flex-start; } }`. Optionally move the percentage to the right edge (`.pfl-act b { margin-left: auto }`) so the frequencies line up.

### D-6 (Minor, copy) Two "%" side by side in bet labels; the "sang river" suffix is quiet
`ux-phone-04-ip-after-check.png`: `Bet 50% · 6 bb 29%`. `PostflopLab.tsx:82, 308, 313`.
A bet size in % pot and a frequency in % sit next to each other, separated only by bold type. With the new `· sang river` suffix, the button reads `Check 9% · sang river`, with three kinds of information on one line.
Fix: label the bet size as pot share, not percent: `Bet ½ pot · 6 bb` / `Bet 50% pot · 6 bb`. Put the frequency in a pill (`.pfl-act b { background: var(--bg); border-radius: 4px; padding: 0 6px }`). For the next-street hint, use an icon-like suffix `→ river` (with `aria-label` "sang river"), which scans faster than the muted text.

### D-7 (Minor, copy) Breadcrumb root "Gốc" and the "all-in, chia nốt river" wording
`PostflopLab.tsx:249, 315`.
- "Gốc" is solver jargon (tree root). The user thinks in streets. Use `Đầu turn` / `Đầu river` (from `streetOf(sol.board)`), which also matches "EV ở đầu turn" above.
- `· all-in, chia nốt river` is understandable but reads as an instruction. Players say "all-in rồi, chỉ còn chia river" / "run-out". Suggest `· all-in, chia river (hết hành động)`. Also give the `pfl-end` span a `title` that says equity is settled over all 48 or fewer rivers, so it's clear the EV already averages the run-out.
- `kết thúc` for Fold is fine. Consider `· hết ván` for consistency with the drill tab's wording if it uses that (check `DrillTab`).

### D-8 (Minor) The picker shows no information about each river
`ux-desk-05-river-picker.png`.
This is a study screen: the first question after check-check is "which rivers are good for whom". Right now 48 identical white cards offer nothing to compare, and the user has to open them one by one (with a load each time).
Fix (when the data is cheap: chance children have reach + EV once loaded, or EV per river from the solver if it is exposed): add a 3–4 px bar under each card, `background: color-mix(in srgb, var(--act-call) X%, var(--act-raise))`, or a small OOP EV number. Until then, add one line of copy under the `<h3>`: "Mỗi lá mở ra chiến lược river riêng; bấm Đổi lá river để so sánh." This should come with D-2.

### D-9 (Polish, brand) The picker's dark button frames add noise; the "Giải" button is small
`ux-desk-05-river-picker.png`, `ux-desk-01-form.png`; `postflopLab.css:379-380`.
Each river is a white card inside a dark bordered button. That makes 48 double frames, which feels busier than the lacquer/gold-leaf look elsewhere in the app. Suggest `.pfl-river { background: none; border-color: transparent; padding: 2px } .pfl-river:hover:not(:disabled) .card { box-shadow: 0 0 0 2px var(--gold-leaf) }`, so the card face is the target and the hover/selected state is gold-leaf, a brand colour no action uses. Also give the primary `Giải` button a minimum width (`min-width: 96px`) so the main action on the page is not the smallest button on it.

### D-10 (Polish, code hygiene) Stale CSS header and unused selector
`postflopLab.css:1-2`: the comment points to `src/postflop/LabPage.tsx` (the file is `src/components/PostflopLab.tsx`), and `.pfl-page` seems unused (the root is `.pfl-lab`). `.pfl-back` and its link are fine.

## What works
- New copy is clear and honest: "Board (4 lá = turn, 5 lá = river)", "Mẫu turn · Mẫu river", and the intro states the model is simplified and chip-based.
- Ending actions (`Fold · kết thúc`, `Call · all-in, chia nốt river`) render as non-button pills at full strength, so it's clear you can't click into them (`ux-desk-09-allin-called.png`).
- The 4-colour deck (♣ green, ♦ blue) makes suits easy to tell apart, including for colour-blind users. River tap targets meet 40 px. No overflow at 390 px.
- The board grows to 5 cards, and the crumb `River 4♠` records where you are.

## Top 5 design improvements
1. D-1: rank × suit matrix for the river picker (A→2, fixed slots for board cards; 4 columns on phone, 4x13 on desktop).
2. D-2: explicit "Đổi lá river" (clickable river card), a non-link current crumb, a visually distinct river card, and the last-visited river marked.
3. D-3: move focus to the node heading after every navigation.
4. D-4: loading state on the tapped card plus a status line next to the heading, delayed to avoid flicker.
5. D-5/D-6: 44 px full-width action buttons on phone with the frequency in a pill and bet size written as "% pot", so size and frequency are not confused.
