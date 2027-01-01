# RD-5 ux-critic: oval table on all practice screens

Method: Playwright against http://localhost:4181, bounding-box overlap check plus a look at the main screenshots (`/tmp/ux5/`, script `/tmp/ux5/r.cjs`).
Run at 360x640, 390x844, 1280x800: preflop drill, "Stack lệch" (PKO), Đấu bot, Chơi cả giải (push/fold and small raises); 768x1024: all but Stack lệch and push/fold.
"Giải tay đôi" only at 390x844. 150 % text: 390 only, simulated by scaling the `--fs-*` tokens (not real browser zoom), without Stack lệch and Giải tay đôi. 200 % not run.

## High

**D-1 Sticky buttons cover the player's own cards on a small phone (Đấu bot, 360x640).** `.pb-do` covers 40-76px of the bottom of the table: the seat pill with position and stack is gone, on flop and river only the top third of the hole cards shows. It stays covered while the bot thinks and in the run-out, when there are no buttons. In "Chơi cả giải" it cuts 10-29px off the pill. Evidence: `bot-360-ask31.png`, `bot-360-ask51.png`, `bot-360-runout01.png`, `run-360-ask01.png`.
Fix: `playBot.css` `@media (max-width:560px)`: sticky only when there are buttons (`.pb-do:has(.dr-actions)`), and bring the table to the top on the player's turn in `HandTable` as `RunTable` does (163px above the plate are free to scroll away). Under 700px height use a smaller plate (`--plate: 230px`) and put the log below the buttons.

**D-2 Heads-up, all-in before the flop: the chips are printed over the stack / "all-in".** "39" on "1bb", "2" on "all-in": both unreadable. Every width measured (360, 390, 768), every preflop all-in with open cards. Evidence: `bot-390-runout01.png`, `hu-390-runout02.png`, `bot-360-runout01.png`.
Fix: `seatOval.css`: `.ov-few:has(.ov-open) .ov-bet { display: none }`; the pot and the log already say it.

## Medium

**D-3 Heads-up showdown: the board cuts the bot's stack, the bot's name lies on the petals.** Wide plate (768, 1280): the stack is 7px under the board, "43.7bb" is half hidden. At 360-1280 "Bot · BTN" is drawn on the rim. At 360 the name row is on the petals already before the flop, because name and stack share one 150px row. Evidence: `bot-1280-done51.png`, `bot-390-done51.png`, `bot-360-ask01.png`.
Fix: `.ov-few .ov-open .ov-stack { display: none }` as on the full table, then lower the open seat by about 12px; for the non-open seat in `.ov-few` force the stack onto its own line.

**D-4 Full table at 360: side seats run into the board.** "86.2bb" and "Bet 1.8bb" are cut by the first board card; the BTN label sits under the fifth slot; open cards overlap board and pot by 6px. Evidence: `run-360-ask32.png`, `run-360-runout4o11.png`, `runpf-360-xdone5o4g1.png`.
Fix: container query `max-width: 300px`: `.ov-board .card { width: 24px; height: 34px }`, gap 2px; `.ov-street { --rx: 35% }`.

**D-5 The page moves between hands.** Preflop drill: scroll 383 > 448 > 477 > 490 at 360x640, 0 > 104 > 123 at 1280x800, Stack lệch 0 > 81 > 140. At 360 the table ends 82-117px above the screen: the top seats, in one case the shover's chips, are hidden while the player decides. On the first hand at 1280x800 the buttons end at 820, below the fold. Chơi cả giải at 1280: 78 > 238 in a run-out, plate cut at the top. Evidence: `pf-360-ask1.png`, `pf-360-ans1.png`, `uneven-360-ask5.png`, `run-1280-runout4o21.png`.
Fix: on a new spot align the top of `.ov` with the top of the screen if table and buttons fit, otherwise the buttons; on an answer do not scroll if "Tiếp" is visible. Cut the 150px `.ov-do` only on short screens; move `dr-price` below the buttons on a phone.

**D-6 The pot on the plate contradicts the text (Stack lệch).** Plate "69.5bb", text "Pot 29.5bb, call thêm 23bb": the plate counts 65bb of a shove against a 25bb stack. A learner who works out the price from the plate gets it wrong. Evidence: `uneven-360-ask5.png`.
Fix: count and draw only the part the player can win, or write beside the text "(phần bạn có thể thắng)" as `RunTable` does.

**D-7 150 % text breaks the table.** Seats, chips and pot overlap preflop (LJ "Raise 2bb" on "2", "26.5bb" on a chip), card ranks run out of the cards, the bot's stack lies under the board; in the preflop drill the player's cards are off screen on the first hand. Evidence: `run-390-z1.5-ask01.png`, `run-390-z1.5-runout3o31.png`, `pf-390-z1.5-ask1.png`.
Fix: size the text inside `.ov` in `cqw` with a px ceiling (as `HandGrid` does), and hide `.dr-act` at seats with chips in front. Confirm with real browser zoom.

## Low

**D-8 The same thing differs by screen.**
- Next button: "Tiếp" 48px, full width on a phone; "Ván tiếp" 40px, left (`PlayTable`, `RunTable`, `TourneyRun`). Use `.dr-next` everywhere.
- All-in key: "S" in push/fold hands of the run, "A" elsewhere (`TourneyRun.tsx:570`). Accept both, show A.
- Words: button "All-in", verdict "tốt nhất là shove"; verdict starts in lower case ("fold là lựa chọn…"). Use the button's word, capital first.
- Verdict: large in both drills and push/fold hands, small badges in the review in Đấu bot and small-raise hands. Acceptable for hands of several decisions; note it in DESIGN-TOKENS.

**D-9 The player's pill repeats itself:** "all-in All-in 39bb". Hide `act` when `allIn`.

**D-10 "all-in" at a seat is pink** (`--act-allin-ink`), while DESIGN-TOKENS keeps action colours for grids and legends. Use `--text`, weight 600.

**D-11 Chips close to or on seat text with bounties** ("KO 15.5bb" and "65", 2-10px at 360 and 390). Pull `.ov-bet` in to `--rh: .5` when a seat has a bounty.

**D-12 Screen reader:** the player's cards are read straight after the pot ("2.5bb K♣ T♠") with no label. Add `role="group" aria-label="Bài của bạn"` to `.hand`.

## What works
- Checked in Đấu bot at 1280: Tab reaches the buttons with a clear 2px outline, F folds, focus goes to "Ván tiếp".
- No horizontal scroll in any run. No overlap measured at 1280 on the full table in the run, or at 768 in the run and the preflop drill.
- Decision buttons all look alike, so none hints at the answer. Contrast was not measured anew; text on the petals (D-3) is the visible failure.

## Top 5 design improvements
1. Player's cards and stack always visible with the buttons (D-1).
2. No chips or board over the bot's stack heads-up (D-2, D-3).
3. Smaller board on narrow plates (D-4).
4. A fixed table position between hands (D-5).
5. One pot number on plate and in text (D-6).
