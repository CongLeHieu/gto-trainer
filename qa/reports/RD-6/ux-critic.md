# RD-6 UX review: Tra cứu and Soi hand

Build at localhost:4182, Chromium, 360x640, 390x844, 1280x800. Screenshots: `qa/reports/RD-6/ux/`.
Verdict: the folding is the right direction and the fold line is readable, but fix D-1 and D-2 before shipping.

## Findings

### D-1 (High) Push/fold does not say that ICM and bounty are left out
Settings PKO + Bubble, then Lời giải > Push/fold. The page says "PKO (Progressive KO), Bubble" at the top, and shows a plain chipEV grid: 43.6 % shove for BTN 10bb, the same as for a mid-stage freezeout. The only hint is the word "chipEV" in the fold line and title. The bounty note and the switch are now inside the closed fold. The Preflop view does warn in the same case. Bảng push/fold, which now solves by itself, keeps its bounty note and EV model in view but says nothing about the stage.
Screenshots: `bubble-pko-pushfold-390.png`, `bubble-pko-preflop-390.png`, `bubble-nash-390.png`.
Where: `StudyTab.tsx:120` (no notice after it), `StudyTab.tsx:224` (fold line); model to copy: `Notices` in `PreflopStudy.tsx`.
Fix: show the same `warn` line above the fold, outside it: "Bubble: đang tính theo chip, chưa tính ICM. Range call thật phải chặt hơn. [Tính ICM]" and "PKO: chưa tính bounty. [Nhập stack từng ghế]". The buttons should change the setting directly. Add the stage line to `MultiPushFold.tsx` too.

### D-2 (High) Bottom-bar labels still overlap at real 200 % text
The 3.4vw cap works only when the font tokens are doubled. Browser text zoom multiplies the computed size, including vw. With `text-size-adjust: 200%` at 390px, "Luyện tập" is 118px wide in a 76px button and "Hôm nay" 104px; four of the five labels overflow and run into each other or off the screen. No page scroll appears, so a scroll-width check does not catch it.
Screenshot: `text-size-adjust-200-390.png`. Emulated in Chromium, not tried on a real phone.
Where: `styles.css:82`.
Fix: on `.main-nav`, set `-webkit-text-size-adjust: 100%; text-size-adjust: 100%`, keep the cap and the icons. Test with `text-size-adjust: 200%` on `html`, and compare each label's width with its button.

### D-3 (Medium) The answer is still below the first phone screen
Top of the grid, in px from the top of the page:

| View | 390x844 | 1280x800 |
|---|---|---|
| Push/fold, first visit (intro shown) | 913 | 647 |
| Push/fold, intro dismissed | 783 | 580 |
| Preflop, intro dismissed, fold closed | 924 | 685 |

The phone's bottom bar starts at 787. At 360x640, a first visit to Push/fold ends at the Hero select, with the grid at 983. A newcomer sees a form, not an answer.
Screenshots: `study-360.png`, `study-390.png`, `preflop-390.png`.
Fix, in this order: (a) remove the empty space (D-4); (b) put the two choices "Open shove / Gặp shove" in one segmented row; (c) put Hero and stack in one row; (d) drop the "→ BTN shove khi được fold tới" line, which the result title repeats; (e) move the filter row and the long summary under the grid, keeping "43.6% tay shove" above it.

### D-4 (Medium) Empty space left by the folding
Preflop keeps about 70px of blank panel under "Cách tính", reserved for a status line that is usually empty. Push/fold has a blank band above its first line, because the hidden h2 is now the panel's first child and the paragraph keeps its top margin.
Screenshots: `preflop-1280.png`, `study-1280-full.png`.
Where: `preflop.css:24` (`.pf-statusrow`), `styles.css:181`, `StudyTab.tsx:118`.
Fix: move the solve status into the result panel's title row, or overlay it, and drop the min-height. Add `.panel > h2.sr-only + p { margin-top: 0 }`.

### D-5 (Medium) Fold lines use words a newcomer does not know
"Cách tính: chipEV, mọi người cùng stack" does not say what chipEV leaves out. While comparing it reads "Cách tính: So sánh chipEV ↔ ICM, …", which is an action, not a setting. In Preflop, four closed lines look alike, though three choose the situation and one chooses the model. "Stack khác" (any stack from the grid range) is a spot choice, yet it is hidden in "Cách tính".
Screenshots: `preflop-390.png`, `study-cmp-390.png`.
Where: `More.tsx:13`, `StudyTab.tsx:224`, `PreflopStudy.tsx` (`Controls`).
Fix: write "Cách tính: theo chip (chưa tính ICM), mọi người cùng stack" and "đang so chipEV với ICM". Merge the three situation folds into one, "Tình huống khác (18): bị raise lại, cold call, SB limp". Put "Stack khác" back next to the stack buttons.

### D-6 (Medium) Bảng push/fold: solver report before the answer
It now has a result on the first visit, which is good. On a phone the grid starts at 1451px, after the settings, a paragraph on exploitability, CFR+ rounds and milliseconds, an 8-row table whose last column is cut off, and a second row of position buttons that repeats the table's links.
Screenshots: `nash-390-full.png`, `nash-1280-full.png`.
Where: `MultiPushFold.tsx:179`.
Fix: order as position buttons, grid, table. Move the exploitability text into "Giả định của mô hình". Fold stack source and EV model with `More`, as on Lời giải.

### D-7 (Medium) Sample hands: the result has no lesson and the button asks again
The sample works, is scored at once, and is correctly kept out of the plan. But the large blue "Phân tích 3 quyết định" stays after everything is scored, so it looks unfinished. Focus falls to the page body after the click, so keyboard and screen-reader users get no cue. At 360x640 the first hand starts at about 800px. Nothing explains why folding A8o was wrong.
Screenshots: `hands-sample-360.png`, `hands-sample-1280.png`.
Where: `HandsTab.tsx:222` and `:339`.
Fix: when all hands are scored, hide the button (show it again after the model changes). Move focus to the result heading and scroll to it. Show one line above the list: "Hand mẫu: fold A8o ở BTN với 9bb mất 1.73bb, nên shove." Make "Dùng hand của bạn" the next button.

### D-8 (Medium) ICM page: inputs and a table of equal numbers hide the point
On a phone there are six inputs and eight identical rows before the bubble factor table, which is what a player needs for a call. On desktop the table says 1.15 in 56 cells. The help text says "di chuột để xem", which a phone cannot do.
Screenshots: `icm-390-full.png`, `icm-1280-full.png`.
Where: `IcmTab.tsx:299-315`.
Fix: start with one sentence for the chosen seat: "Ghế 1 gặp all-in từ ghế 2: bubble factor 1.15, cần 53.5% equity (chưa tính dead money)". Fold unit, buy-in and off-table stacks into one line. Show the chosen seat's row first and the full matrix on request.

### D-9 (Low) Sau flop is very long and its key is scattered
4347px on a phone. Thirteen board-type rows and thirty flops are all open. The warning that the solution is by chip, without ICM, comes only under the first table.
Screenshots: `postflop-390-full.png`, `postflop-1280-full.png`.
Where: `PostflopTab.tsx`.
Fix: show "Mọi flop" and "Lá cao nhất", fold the other three groups. Show 6 flops and "Xem cả 30". Put "Tính theo chip, chưa có ICM" beside the pot and stack line.

### D-10 (Low) Small controls and empty tools
The "Cách tính" summary is 37.5px high on a phone; the project minimum is 40. The filter row scrolls with no scrollbar or fade, so "Broadway" and "Ax" are easy to miss. Equity opens with a filled example but shows "—" until "Tính equity" is pressed. Range opens on an empty grid, with the load buttons below it.
Screenshots: `study-open-390.png`, `equity-390-full.png`, `ranges-390-full.png`.
Where: `more.css:3` and `:5`, `EquityTab.tsx`, `RangesTab.tsx`.
Fix: `@media (pointer: coarse) { .lk-more > summary { min-height: var(--tap); align-content: center } }`; reuse the `.scroll-x` edge fade on `.lk-filter`; compute the Equity example on first open; put "Nạp range" above the Range grid.

## What works
- No horizontal page scroll on any of the seven views at 360, 390 and 1280.
- The fold opens with Enter and shows a clear focus ring. Its line follows the chosen model, and it stays open between the two solution views.
- Tab order on Preflop follows the screen, and the folded situations are reachable.
- Preflop warns outside the fold when the stage or bounty is not counted.
- "Bị raise lại" opens and solves, and closes again when the player returns to Open.
- Action colours and legends agree across the grids seen.

## Top 5 design improvements
1. State in plain words, outside the fold, when ICM or bounty is not counted (D-1).
2. Keep the bottom-bar labels at a fixed size under text zoom (D-2).
3. Bring the grid onto the first phone screen: less empty space, compact choices, summary below (D-3, D-4).
4. On Bảng push/fold and ICM, answer first, settings and solver details after (D-6, D-8).
5. Give the sample hands a one-sentence lesson and a clear next step (D-7).
