# UX critic: cold calls, squeezes (branch claude/project-thread-54tsqe)

Checked on the served build (http://localhost:4177), 1280x800 and 390x844 (touch). Dark only, by design (DESIGN-TOKENS).
Covered in the browser: Study preflop (all 9 "Có người thứ ba" situations, seat pickers, 15 / 25 / 40 / 60bb) and the preflop
drill (18 hands of the new kinds, with feedback).
Read in code only, not opened in the browser: hand-history labels, PlayBot / PlayMini texts, RangeImport, PostflopFromPreflop.
Not checked: ICM mode, 200% zoom, a screen reader. Screenshots and scripts: `qa/reports/cold-calls/ux/`.

No critical finding. No horizontal overflow at 390px, no page or console error seen in Study.

## Major

### D-1 Facing a squeeze, the small 4-bet is missing and nothing says so
- Where: drill and Study, `vsSqueeze` / `callVsSqueeze`. Example dealt: LJ called UTG+1's open, HJ squeezes to 8bb, 60bb deep: only
  Fold / Call / All-in, graded, no note. Study at 60bb: no notice either. The code comment in `src/lib/preflop.ts:13` lists it as
  left out, but the "Vì sao xấp xỉ?" list does not mention it for squeezes.
- Against the project rule: what is missing must be said beside the buttons. `pfdNotes` (`src/lib/drillPreflop.ts:578`) covers
  only `vsRaise`, `vsCall`, `rfi`.
- Fix: at stacks where a small 4-bet fits, add to `pfdNotes` and as a `.pf-notice` in Study: "Bàn thật bạn còn 4-bet nhỏ được; lời giải
  chỉ có call, all-in hoặc fold." Add the same limit to the list in `PreflopStudy.tsx` (~l.188). Whether these deep spots
  should be graded at all is for poker-critic / realism-checker.

### D-2 Choosing a folded situation loses keyboard focus
- Where: `PreflopStudy.tsx` Controls, `<details key={`${name}${chosen}`}>`. The key changes when a radio of the group is chosen, so
  React remounts the group. Measured: after Space on "Gặp open và call", `document.activeElement` is BODY, at both sizes.
- Effect: arrow keys stop working and Tab loses its place. The same happens for "SB limp".
- Fix: `key={name}`, and control `open` with state (open when chosen, otherwise the user's toggle).

### D-3 Drill table hides who put chips in
- Where: `seatTexts`, `src/lib/drillPreflop.ts:497`. Screens `hand1-1280.png`, `hand0-390.png`.
- An opener who folded to the squeeze reads only "fold", like seats that never played. The hero reads "bạn" with a full stack
  although he opened, called or squeezed 6.5bb. In a three-player pot the 2bb of dead money and the hero's own bet are then only
  in the prompt sentence.
- Fix: "open 2bb, fold", "call 2bb, fold", "bạn: call 2bb", "bạn: squeeze 8bb"; keep a seat that put chips in at normal opacity.

### D-4 Starting a drill with the settings open leaves the hand off screen on desktop
- Where: `PreflopDrill.tsx` Spot effect (~l.345): scrolling is limited to `max-width: 860px` or timebank. Screen `hand0-1280.png`:
  after "Bắt đầu drill" the page shows only checkboxes; the action buttons end at y = 1439 in an 800px window.
- The rule predates this branch, but the 8 new checkboxes make the settings much taller, and choosing them is how a player gets
  these spots.
- Fix: close `details.dr-config` on start (best), or scroll whenever the actions are below `visibleBottom()`.

### D-5 "shove" and "all-in" name the same situation differently
- Study and drill: "Open, gặp squeeze shove", "Gặp open và 3-bet shove". Hand history (`src/lib/hhAnalysis.ts:23-25`): "Open, gặp
  squeeze all-in", "Gặp open và 3-bet all-in". A player going from Soi hand to Lời giải cannot match the names.
- Fix: build `SITUATION_LABELS` from `PF_NODE_GROUPS`. Rule: "shove" for facing another player's all-in; "All-in" for the hero's
  button and column.

### D-6 On a phone the grid is far below the choices
- Measured top of the grid at 390px: 2598px for RFI, 3026px for "Gặp open và call". With "Vì sao xấp xỉ?" closed it is still
  1785px (60bb, "Open, gặp squeeze"). The 9 labels take 8 rows. Screen `node-G_p_open_v_call-390.png`.
- "Vì sao xấp xỉ?" opens by default (`whyOpen: true`, `PreflopStudy.tsx:53`), against DESIGN-TOKENS ("a closed details"). That
  default predates the branch, but it undoes the reason given in the code for folding the groups.
- Fix: `whyOpen: false` (`showWhy` still opens it), and place the panel after the results. On phones use a
  `<select>` with one `<optgroup>` per group, or two steps: "Bạn đã làm gì" then "Gặp gì".

## Minor

- **D-7** `Study, rare spot`: "CO gần như không 3-bet shove open của HJ, hoặc sau đó hiếm khi có tình huống này, ở 40bb (0.00%
  tay)" gives two possible reasons and no way out. State the one that applies and add a button to a neighbour ("Gặp open và
  3-bet" or a shorter stack), as `pf-missing` does. `preflopStudy.ts:627`.
- **D-8** `Group names`: "Có người thứ ba" does not say what is inside. Use "Có cold call / squeeze". Also "Squeeze, người open
  shove" → "Bạn squeeze, gặp người open shove"; same for "người call shove".
- **D-9** `Study, seat picker`: for "Gặp open và 3-bet shove" the label is "Người shove"; use "Người 3-bet shove".
- **D-10** `Study notices`: the "Bàn thật..." notice is muted small text under the model choice, away from the grid. Put it above the
  summary line in the results, with the `.pf-narrow` style, since it changes how the grid is read.
- **D-11** `Drill feedback`: "Bạn chọn Call; tốt nhất là Fold — EV mất 0.00bb" with the grade Chuẩn, while the table shows Call
  +0.03bb over fold (AQs, HJ squeeze, UTG shove, 30bb). For a tie write "Call và Fold ngang nhau với AQs".
- **D-12** `Drill feedback`: facing an open and a call, the equity line is only against the opener ("vs range của UTG+1"). Say "chỉ so với
  người open, chưa tính người call". For a cold shove with the opener still behind, 77 shows 45% equity with 41% needed, yet
  Fold is best; add "UTG còn ở sau nên cần nhiều hơn".
- **D-13** `Drill copy`: the note "Gặp open và call: chỉ chia khi bạn ở BB" appears twice when the settings are open
  (`PreflopDrill.tsx` l.129 and l.291). Keep the one in the settings. "nút của cây preflop" is solver jargon: "một tình huống".
- **D-14** `Touch`: the group summaries are 27px high on the phone (token `--tap` is 40px); "Vì sao xấp xỉ?" is 22px. Under
  `(pointer: coarse)` give `summary` `min-height: var(--tap)` with `align-content: center`.
- **D-15** `Spacing`: `.pf-node-group` uses `6px`, `4px` and `8.5em`; new rules should use `--sp-1` / `--sp-2`. In the desktop drill
  settings, wrapped rows sit 40px apart but groups 36px apart, so groups do not read as groups; use a smaller row gap inside.
- **D-16** `Drill table`: "squeeze 8bb" wraps to two lines on desktop seats and makes that row taller (`hand1-1280.png`).

## What works
- Action colours are the same in Study and the drill, with a legend beside or under the grid.
- Drill action buttons are 44px high on the phone, and all are visible without scrolling on the hands measured.
- Group label contrast is 6.29:1 on the panel colour.
- Seat pickers only offer legal seats and keep the chosen opener when the hero moves.
- A missing small squeeze at 15bb is explained, with a direct link to the shove situation.

## Top 5 design improvements
1. Say beside the buttons that the small 4-bet over a squeeze is missing (D-1).
2. Show every chip put in on the drill table (D-3).
3. Bring the grid closer on phones: notes closed, a compact situation picker (D-6).
4. Close the settings when the drill starts (D-4).
5. One set of situation names for Study, drill and Soi hand (D-5, D-8), and keep keyboard focus (D-2).
