# realism-2: drills played by hand (player)

Build at http://localhost:4181, 2026-12-25. 63 hands, each decided by me from the screen (4 of them left to time out on purpose).
- Desktop 1280 wide: push/fold drill, 24 hands (Cấp 1, 2, 4: 8 each).
- Phone: preflop drill, 36 hands (Cấp 1-4: 8 each, Tự chọn: 4); drill builder, 3 hands; hand import; glossary. The phone screenshots came out about 500px wide, not 390, so nothing here is evidence about 390px layout.
- A script redealt until I held AA/KK in the BB; it never pressed an action.
- Not played: Cấp 3 push/fold, ICM in the preflop drill, GGPoker import, chart screens (opened twice to check numbers).
- Range comparisons marked (*) are from my own poker knowledge, not checked against a solver in this round.

## Critical

### D-1 Push/fold clock: time out, and the app shoves for you
- Steps: push/fold, Cấp 4 (10s clock), HJ 6bb, K8o, folded to me, let the clock run out.
- Screen: "Hơi lệch K8o: hết giờ, tính **shove**; tốt nhất là fold — mất ... ≈ 0.29bb" and "Hết giờ: tính như hành động tệ hơn (theo EV): shove."
- Real poker: a timeout is a fold (or a check if free), never an all-in. This also breaks the project rule against an automatic all-in, and charges the player for a shove he did not make.
- The preflop drill does it right: "Hết giờ, tự fold ... hết giờ thì chấm ít nhất Hơi lệch."
- Fix: same rule in push/fold. Timeout = fold, at least "Hơi lệch". Correct the sentence in Cấu hình too.
- Screenshot: player/d5-timeout.png

## Major

### D-2 Facing a shove with players behind: no re-shove, nothing says so, and the grade ignores them
- HJ 13.5bb, AQo, LJ shoves 11bb, four players behind: buttons "Call (C)" / "Fold (F)" only. A real player re-shoves 13.5bb to isolate. First-in spots have a "Bàn thật còn..." note; these spots have none.
- LJ 13.5bb, KJs, UTG shoves 6bb, five players behind: my fold was "Hơi lệch ... tốt nhất là call" (+0.10bb). The only hint that nobody behind can wake up is the generic footer "một người call tối đa".
- Fix: offer all-in when hero has more than the shove, or say beside the buttons that call and re-shove are treated the same and players behind are assumed to fold. Do not mark a close fold wrong with players behind.

### D-3 SB "Không shove" is graded as a fold
- Builder drill, SB 12bb, Q4o, "Không shove": "Sai ... tốt nhất là shove — ≈ 0.49bb". The table under it compares "EV shove" with "EV fold".
- The button and note tell the player that not shoving may mean limping, but limp EV is never counted. Someone who would limp gets "Sai".
- The note sends him to "luyện limp ở drill preflop 15–60bb". The deals here are 8-13bb, a depth that drill does not have, so the limp cannot be practised anywhere in these drills.
- Fix: say in the verdict "so với fold; limp chưa được tính", and do not grade "Không shove" as wrong when shove beats fold by a small margin. Better: solve SB limp at 8-15bb.

### D-4 Preflop drill grades spots its own notes call unreliable, without a warning on the hand
The BB-after-limp spot shows a good warning beside the buttons. These do not:
- SB opens 3bb, BB jams 49bb, KQo: fold = "Hơi lệch; tốt nhất là Call" (86%). Calling 46bb more with KQo is a bad lesson; real 50bb jams are far stronger (*).
- BTN 50bb, BB 3-bets to 8bb, KJs: call = "Hơi lệch; tốt nhất là All-in 50bb" (87%). In position a real player calls (*).
- BTN 50bb, K3o: fold = "Hơi lệch", raise = "Chuẩn". The chart page itself says weak Kx/Qx opens are "ngược với các bảng tham khảo".
- Fix: show the limp-style warning on these nodes and cap or skip the grade.

### D-5 "Tốt nhất" names the all-in when the solver mostly makes a small 3-bet
- BB vs BTN, 40bb, QQ: "tốt nhất là **All-in 39bb**", button marked "✓ tốt nhất". Table: 3-bet 8bb 92% (+7.36bb), All-in 8% (+7.36bb).
- A learner takes away "jam QQ for 39bb". Fix: on equal EV, name the most frequent action, or both. Screenshot: player/p3.png shows the chart, where QQ is mostly 3-bet.

### D-6 Hand import does not grade the fold to a 3-bet
- Two pasted PokerStars hands: AJo HJ open, CO 3-bets, I fold; KQo LJ open, BB 3-bets, I fold. Both opens graded; both folds: "Gặp 3-bet trở lên: phần nhập ván chưa chấm được."
- Honest, but the BB 3-bet case is a node the preflop drill already grades. The row also does not show what I did (fold) or the 3-bet size.
- For the CO 3-bet, "luyện ở drill preflop" is wrong: that drill only deals 3-bets from the BB.
- Fix: show the action and size on ungraded rows; grade the BB 3-bet case; reword the hint when the 3-bettor is not the BB.

## Minor

- D-7 First-in price line is meaningless. BTN: "Pot 2.5bb, call thêm 1bb: cần khoảng 29% equity", yet nobody has bet and there is no limp button. Same in the preflop drill for UTG+1, HJ, BTN. Keep the pot, drop the call price unless a call is offered.
- D-8 No open limp outside the SB. The preflop drill says nothing; the push/fold note mentions only "raise nhỏ (min-raise)".
- D-9 At 15-20bb the BB has Fold / Call / All-in only. A small 3-bet exists at a real table; no note says it is missing.
- D-10 BB vs shove: "đối thủ **call** rộng hơn vì bounty trên đầu BB". Here the opponent shoved; it should say he shoves wider.
- D-11 HJ 25bb, 66 vs 3-bet: solver column All-in 13%, Call 42%, but EV −0.36 and −0.23, and all-in is graded "Sai". The app says "tần suất solver chưa hội tụ", then grades anyway.
- D-12 AA flat in the BB at 20bb: "Raise vẫn tốt hơn". The capped penalty is good, but the claim is too sure; flatting AA there is a normal play (*).
- D-13 Cấp 1 push/fold is narrow: 6 of 8 hands were SB. It uses ICM + PKO, and in all 8 the solver said I was called 100% of the time, so a beginner never sees fold equity.
- D-14 The builder has no "opponent opens 2bb, I shove" (resteal), a main 12-20bb spot. Its SB summary still says "shove hay fold".
- D-15 Why seats other than BB are never dealt facing an open is explained only inside Cấu hình, not beside the drill.
- D-16 Solver frequencies can add to 101% ("call 73% / fold 28%").
- D-17 (*) Ranges look tight: BB defends 39-46% vs UTG/UTG+1 2bb opens at 25-60bb; BTN opens 41% at 25bb. I would expect clearly wider in both. For poker-critic to check.

## What looked right
- Price arithmetic: every shove / 3-bet price I worked out matched. BB 10.5bb vs shove: 0.5+1+1+9.5 = 12, call 8.5, 41%. SB vs 49bb jam: 53, call 46, 46%. HJ vs 3-bet: 11.5, call 6, 34%. BB vs 4-bet jam: 58.5, call 41, 41%. BB ante and uncalled excess handled correctly.
- QJo +2.54bb shove (Cấp 1) agrees with my own estimate; 72o, QJo equities are the known values.
- A short stack facing a bigger shove: Call / Fold is the full real choice.
- Flatting QQ, KK, AA in the BB is offered, capped at "Hơi lệch", with the reason given.
- Facing a small 3-bet at 50-60bb: fold, call, 4-bet and all-in all offered. BB can check after an SB limp.
- Bubble and final-table folds (KQs, JJ, A6s) are explained with needed vs actual equity.
- Import: positions, stacks in bb and the BB ante read correctly; limits stated plainly.
- Glossary "Lối chơi" (Limp, 3-bet/4-bet, Flat, Squeeze, C-bet, Donk bet, Float, SPR, Pot odds): all correct, pot-odds example correct. Could add: min-raise, resteal, check-raise, overbet.
