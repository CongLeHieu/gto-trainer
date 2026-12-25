# realism-2 — player, "Chơi cả giải", played by hand

Build at http://localhost:4181/, 2026-12-25. Every hand was decided one at a time through `table.cjs` (port 9342, viewport re-applied per command, see "Tool note"). Screenshots: `player-run/`.

| Run | Screen | Settings | Decisions | Graded | Result |
|---|---|---|---|---|---|
| 1 | phone 390x844 | final table, 8-max PKO, 1000 players, avg 10bb, hyper | 17 (20 hands) | 13 | won, 77.5 buy-in |
| 2 | phone | bubble, 8-max PKO, 5000 players, avg 15bb, hyper | 15 (15 hands) | 1 | 464th, 1.01 buy-in |
| 3 | desktop 1280x800 | final-table bubble, 6-max freezeout, 1000 players, avg 20bb, hyper | 10 (11 hands) | 1 | 4th, 46.21 buy-in |
| 4, 5 | phone | final table, avg 10bb; layout checks only | 2 | 2 | 8th / closed |

Total 44 decisions, 17 graded. Odd plays: shove 86o and J3o, all-in with 73o over a shove and a caller, overcalls with K6o and K4s, call T6o, 25bb jam with QTo, 27bb call with 63s.

## Critical
None.

## Major

**R-1. Graded first-in decisions do not say that the small raise / limp is missing.**
- Steps: runs 1, 4 and 5, folded to you with an effective stack of 12bb or less. Example: run 4 hand 1, LJ 10bb, J3o. Also SB: run 1 hand 14, SB QTo against a 9.9bb BB.
- On screen: "Fold tới bạn ở LJ. Pot 2.5bb." then only "All-in 10bb" and "Fold". No note by the buttons, and the answer is graded. The limit is stated only on the setup page and, for "shove hoặc fold", in the collapsed "Cách chấm điểm và giới hạn mô hình".
- Real poker: at 8–12bb a player can min-raise, and the SB can limp or complete. The project rule asks for the missing option to be named beside the buttons.
- Fix: one short line under the buttons on every first-in turn, e.g. "Bàn thật còn min-raise (SB: limp); ở đây chỉ so shove với fold."
- Screenshot: `player-run/p3-1.png`.

**R-2. At 15bb and 20bb average almost nothing is graded, and the setup does not warn about how much.**
- Steps: run 2 (15bb) and run 3 (20bb), start to bust.
- Seen: 1 of 15 and 1 of 10 decisions graded. The setup says turns deeper than 12–15bb are asked but not graded, without saying that this is most of the run.
- Effect: the learner plays a whole run at those depths and gets almost no feedback.
- Fix: beside the 15bb/20bb choice, say that most turns will not be graded; longer term, use the shipped preflop solutions for first-in turns at these depths.

**R-3. The final summary leaves out the mistake that ended the run.**
- Steps: run 3 hand 11, BTN, call 26.9bb with 63s against a CO shove; bust 4th.
- On screen: "Bạn tự quyết định 10 tay, trong đó 1 tay được chấm (accuracy 0.0/100); EV mất 1.03bb · 1.074 buy-in". The 1.03bb is the T6o call in hand 4. Nothing refers to the 63s call.
- Run 2 is the reverse: "accuracy 100.0/100 … EV mất 0.00bb" from one graded hand, after a 52o shove and overcalls with K6o and K4s.
- Real poker: the 27bb call is the first hand a coach would review.
- Fix: hide accuracy below a minimum sample; list ungraded decisions in the hand table marked "không chấm"; for an ungraded call, show at least the required equity against the hand's equity.
- Screenshots: `player-run/d11.png`, `player-run/p2-end.png`.

## Minor

- **R-4. No in-the-money or final-table message.** Run 2 went from 751 to 728 left with 750 paid; the only text was "23 người bị loại ở bàn khác (còn 728)". Run 3 reached the final table the same way. Fix: "Bạn đã vào tiền" / "Bàn cuối", with the current guaranteed prize.
- **R-5. Price is missing when the turn is not graded.** Graded calls say afterwards "cần khoảng 44% equity"; ungraded ones show only the pot and the amount (run 2 hand 14: 15.5 to win 29, so 35%). Fix: show the % for every call.
- **R-6. Wrong reason text when you are the big stack.** Run 1 hand 11: "stack > 20bb: ngoài đời thường raise nhỏ hoặc limp", but the largest other stack was 13.1bb. Hands 8 and 9, at 39.9bb and 41.9bb, were graded. Fix: name the effective stack.
- **R-7. Walks are skipped without being shown.** In run 1, "Ván tiếp" went from hand 11 to 13, 15 to 17 and 18 to 20; in run 3, from 8 to 10. Only the log explains it ("Ván 12: fold tới Bạn (BB), BB ăn blind"), and on the phone the log is below the screen. Fix: a one-line notice on the next hand.
- **R-8. A caller's second decision is not logged.** Run 1 hand 7: UTG shoves 9bb, BTN (20bb) calls, you go all-in for 15.7bb. The chips show BTN called the extra; the log says only "BTN call → Bạn (BB) all-in lại 15.7bb → UTG … vs BTN …". Fix: add "BTN call thêm".
- **R-9. Phone: the last board is hidden when you bust.** The result box sits above the table, so the board and the hand line are below the screen (`player-run/p3-2.png`). Fix: put the board in the result box.

## Checked by hand and right
- **Pots and prices:** e.g. 13.4+2.5 = 15.9, winnable 12.5 with 10bb behind; 16.5+10+0.5+2 = 29. Equity needed 44/42/35/31/37% all match. "bạn thắng được tối đa" was right each time it appeared.
- **Side pots:** run 2 hand 8, main 26.9 to CO and side 8.8 to LJ. Run 1 hand 7, three-way all-in, 39.9bb to the winner.
- **Stacks after the hand:** right in the hands I recomputed, within 0.1bb of rounding, including walks, a split pot (13.7→14.2, 8.6→8.1) and rescaling at a new level.
- **Blinds:** 1.000/2.000, 1.250/2.500, 1.500/3.000, 2.000/4.000, whole numbers; hyper levels lasted 6 hands.
- **Placing:** three out in one hand ordered by starting stack (465/464/463); final table 8th to 2nd. 77.5 buy-in for first = 15.5% of the non-bounty half of the pool.
- **Showdowns:** the winners I checked were right, including KK77 counterfeiting 66 and a 4–8 straight.
- **Buttons facing a shove:** Call and All-in lại appear when someone behind can still be raised; only Call when nobody can. The missing side-pot betting is stated beside them.
- **Phone:** action buttons were on the screen in every shot taken before acting. "Ván tiếp" was visible without scrolling in the one result view shot at 390x844 that I kept, a showdown with a board (`player-run/p4-1.png`).
- **Freezeout** drops the bounty sentence; PKO shows it.
- The missing dead button is stated in the limits text, so it is not reported.

## Tool note
`table.cjs` loses the phone viewport after `open`: later commands ran at about 500x644, so its "(below the screen)" marks and shots are wrong for a phone. I used a temporary copy that sets the size on each command (now deleted). It also dismisses the "Bỏ giải này" confirm, so that button looks dead through the tool.
