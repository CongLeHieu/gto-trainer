# Realism check, round realism-10 (2027-01-01)

Branch `claude/project-thread-i4who4` at 066f54e, desktop 1280 px, port 4177. About 25 decisions were thought through by hand with `table.cjs` / `realism9-hand.cjs`; obvious junk preflop folds at the final table were made by a small helper.
Played: Đấu bot 6 hands (1 a replay), Chơi cả giải 11 hands on the bubble (30bb) and a final table to 5th place (21 hands), Giải tay đôi 2, Gặp shove và call 2 answered, satellite drill 5, one import with 2 hands in all three grading modes, one ICM flop (first two decisions).

**Verdict:** no wrong rule, pot, price, stack or order found. One major gap: post-flop grades without the numbers behind them. The rest is wording.

## Decision types

| Decision | At a real table | In the app | Verdict |
|---|---|---|---|
| Đấu bot, preflop | fold, call, limp, any raise, all-in | fixed 3-bet / open size; no limp outside the SB, said beside the buttons | acceptable, stated |
| Đấu bot, after the flop | check, any bet, lead, any raise, all-in | all; free size from 1bb or the minimum raise to the shorter stack; flop free size said to be ungraded | matches |
| Giải tay đôi | the same, SB on the button acts first preflop | the same | matches |
| Chơi cả giải, preflop | fold, limp, any raise, all-in | all, ungraded ones named | matches |
| Chơi cả giải, flop to river, two players, ICM | everything | all offered; graded | options match; **R-1** |
| Chơi cả giải, three or more | everything | all offered, "không chấm" beside the buttons | matches |
| Gặp shove và call | fold, call, all-in over when chips behind can call | fold and call in the 2 spots answered (the hero was short, so that is right) | matches |
| Push/fold drill, facing a shove | the same | "All-in lại" in 2 of 5 spots; absent when the BB closes the action | matches |
| Soi hand | the same hand judged by chip, bounty, ICM | three modes, ungraded ones with a reason | matches |

## Findings

### R-1, major: "Sai" after the flop without saying what was right (Chơi cả giải)
- **Steps:** Bubble, 30bb. Hand 10: open 65o from the LJ, call a 3-bet to 6bb, flop 7 6 5, check, he bets 4.8, raise to 16.8, he folds.
- **Seen:** "Flop, pot 19.3bb Raise 16.8bb · Sai · mất 1.67bb" and nothing else: no options, no best action, no EV per option. The footer still explains "trong ngoặc là EV mất". Screenshot `realism/r1-no-alternatives.png`. Hand 8 (A7o called, bet twice) shows two bare "Chuẩn" in the same way.
- **Cause:** `RunTable.tsx` `Decisions` prints the options only when `d.freq` exists. `playHand` gives `freq: null` when the hero's hand is outside the solver's range there, while `d.loss` is filled. So the numbers are lost after any loose open or call, the lines a learner most needs explained.
- **Check:** `r10-realism-run.mts 400 bubble 30 7 260 30`: all 3 graded two-player decisions had EVs in the data and no `freq` (small sample). With hands the solution opens (`r10-realism-inrange.mts`), `freq` is present.
- **Fix:** print the options when `share || (d.grade && d.loss)`, leaving out the % when there is none, and reuse the sentence of `PlayTable.tsx`: "Solver không tới đây với tay này. Điểm vẫn dùng được…". Đấu bot already does this.

### R-2, minor: the setup page promises more grades than the game gives
- **Seen:** "Pot hai người thì mọi street đều được chấm". In the same hand 10 the first flop decision said "Lượt này không chấm: chưa có lời giải cho bet trước người raise preflop". This is every flop where the hero called before the flop and acts first, so most BB defences. Typed flop sizes are not graded either.
- **Fix:** add "trừ lượt đầu ở flop khi bạn đi trước người raise, và cỡ tự nhập ở flop".

### R-3, minor: frequencies shown as the solution's where the range is a guess
- **Steps:** bubble hand 4: limp K♣3♣ UTG, A♣ 4♥ 4♦ 6♣ 7♠, two bets, river all-in for his last 3bb into 20.8.
- **Seen:** "All-in 3bb không chấm: range trước flop ở đây chỉ là ước lượng", then "Check 73% · All-in 3bb 27%" with "Số % là tần suất của lời giải". It reads as advice to check a king-high flush behind against 3bb.
- **Cause:** in `tableHand.ts` the `why` path keeps `d.freq` for guessed ranges; the priced path already clears it.
- **Fix:** clear `freq` when the reason is GUESSED.

### R-4, minor: the floater's weakness explains the wrong thing when he raises
- **Steps:** Giải tay đôi, hand 2: 73o in the BB, 7 6 4 6, hero bets the turn, the bot raises to 15.2, hero folds.
- **Seen:** "Sai nặng mất 10.12bb … Điểm yếu của bot: Call flop với cả tay rác, rồi bet cướp pot ở turn hoặc river khi bạn check." The hero did not check; the bot raised. It is also the top entry of "Quyết định tốn nhất".
- **Cause:** `weaknessFits` in `review.ts` accepts every `call` when the bot has `bluff`, without looking at whether he bet after a check or raised.
- **Fix:** against a raise by this bot say "range của bot ở đây có nhiều tay rác đã call flop". I did not verify the 10bb itself.

### R-5, minor: "BB không call open bằng đôi" is false for the new pair UTG – BB
- **Seen:** "Cách chấm và giới hạn của bot" says it for all tables. Tra cứu > Sau flop, UTG – BB 40bb, shows 22 to AA in the BB's range and rightly has no warning there.
- **Fix:** "Trong mô hình, trừ bàn UTG – BB, BB không call open bằng đôi".

### R-6, minor: two lines that contradict each other against a flawed bot
- **Steps:** Call quá rộng, UTG – BB, 85s in the BB, check-raise the flop to 8.8 (typed), check the turn.
- **Seen:** "GTO: Ổn mất 0.28bb", then "Không chấm: lời giải ở đây chưa đủ chính xác", then "Điểm vẫn dùng được". Only the exploit grade is missing, and no option has a number, so the better action is not visible.
- **Fix:** "Điểm khai thác không chấm: …", and show the GTO losses when there is no exploit grade.

### R-7, minor: the hero's own raise is called a raise he faces
- **Seen:** "Gặp LJ raise, BTN raise" when the hero is the LJ; "Gặp HJ raise, CO all-in, BTN call" when he is the HJ. I did not check whether main has it too.
- **Fix:** "Bạn raise, BTN raise lại".

## Checked, no finding
- **Chips.** Pots, prices, antes, uncalled bets and next-hand stacks agreed in every hand I followed, also across the blind rise. A four-way all-in with a main pot and two side pots (5 / 10.1 / 2.3bb) paid the right hands; the two busts were ranked by stack (153, 152).
- **Minimum raises.** 8.8 over a 4.4 bet; 18.9 over a 9.9 all-in with the BB at 1. Smaller sizes are refused with the allowed interval.
- **Deep jam.** 36.8bb into 5.9 on the flop: the bot folded J9 on J T 4, so it does not treat the jam as a 75 % bet. Not graded, and said so.
- **Keys** F, C, B, R, A, 3 and Space worked; stacks after the hand include the pot.
- **Replay:** same cards, not counted. The plan page counted exactly the 7 first-time hands.
- **Import:** K9o in the BB against a 10bb BTN shove: fold loses 0.85bb by chips, 6.97bb with the bounty (500 left), nothing in ICM with 160 left. The screen names the mode and players left each time.
- **Sau flop:** the missing pairs or aces of the BB are stated per spot; the ICM flop shows the chip figure beside its own.

## Seen, not confirmed as errors
- Final table, T7o in the BB for 1bb more into 6bb (11.7bb stack, two opponents): fold 100 %, call −0.16bb. At a real table this is a routine call; worth a look by poker-critic.
- Final table: the BTN (67bb) called a 9.1bb all-in with 54s, the opener still to act. One hand, no frequency measured.

## Not checked
- The equal finish when two players bust in the same hand at two tables: it did not come up; I only read `bustFinish`.
- An ICM grade of a hand inside the solver's range on screen, PKO runs, the unnamed opponent, a phone, turn and river in Sau flop, all-in over in "Gặp shove và call", the number of seats in satellite lessons as such (the spots I saw were 8-handed, 113 left for 100 seats).
