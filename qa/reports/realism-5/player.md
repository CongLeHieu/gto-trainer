# Realism round 5: player

Production, 2026-12-31, desktop. Main c659162.

**Played by hand:** 21 preflop drill decisions (14 at 15-30bb, 7 at 40-60bb) and 26 tournament-run turns (3 runs: 165 left at 20bb, 500 left at 15bb, 151 left at 10bb).
**Not by hand:** 21 imported hands I wrote myself (PokerStars format, `qa/scripts/player-r5-hands.cjs`), Study lookups read through a helper script, and one volume script on the bubble start.
**Not covered:** phone, postflop, PKO, satellites, GGPoker files. No early-level hands: the run has none (P-5).
"Right at a real table" below is my judgement as a player plus the equity checks shown. I had no commercial solver to compare with.

## Findings

### P-1 (high) Standard 3-bets with AQs, KQs, AJs are graded "Sai"
- **Steps:** Soi hand, 8-max, everyone 40bb. LJ opens 2bb, HJ makes it 6bb. Also UTG+1 over UTG.
- **Screen:** nên chơi Call. AQs −0.53bb, KQs −0.73bb, AJs −0.39bb, all "Sai". UTG+1 AQs over UTG −0.53bb, "Sai".
- **Study, HJ vs LJ 40bb:** 3-bet 2.2% in total. KK, QQ, AQs call 100%, while 54o 3-bets about 80%. No yellow note on this screen (`hj-vs-lj-40bb.png`). UTG+1 vs UTG at 40bb: 3-bet 0.3%, AA calls 84%; at 60bb the yellow note is there.
- **Right:** AQs is a normal 3-bet here, KQs and AJs a common mix. Calling is fine too, so the grade should be "Ổn" for both.
- **Why it matters:** the "always ổn" rule covers only AA-QQ and AK. The player learns to stop 3-betting hands he should 3-bet.
- The 54o / 65o part is known (R-11). The flat of KK / QQ without a note and the "Sai" on AQs are new.

### P-2 (high) Folding AJs to a 30bb squeeze shove is "Sai nặng −4.21bb"
- **Steps:** Soi hand. HJ opens 2bb, hero BTN calls AJs (40bb), SB shoves 30bb, HJ folds, hero folds.
- **Screen:** nên chơi Call, −4.21bb. At 25bb −4.32bb.
- **Cause seen in Study:** SB at 30bb shoves 14% and squeezes small 0.2%. The shoves include T9s, J9s, Q9s, 44 (`sb-squeeze-30bb.png`). Study says small 3-bets are missing here; the import says nothing beside the grade.
- **Check:** call 28bb to win 36bb, 44% needed.

| SB shoves | AJs equity | EV of call at 30bb |
|---|---|---|
| TT+, AQs+, AKo | 32% | −7.5bb |
| 88+, AJs+, KQs, AQo+ | 36% | −4.7bb |
| 66+, ATs+, A5s-A4s, KTs+, QTs+, AJo+, KQo | 47% | +2.0bb |

- **Right:** a close decision that turns on the range; against most players a fold. It cannot be a 4bb blunder. TT is a call against the last two ranges.
- **Suggestion:** do not grade a squeeze shove this deep, or grade it against a tighter range too. The app already refuses at 40bb with that reason.

### P-3 (medium) The same fold is not graded when SB has 20 or 22bb
- **Steps:** same hand, SB 20bb or 22bb, hero folds AJs or TT.
- **Screen:** "Lời giải không vào tình huống này với tay bài đó, nên không có số liệu để chấm". One line above, the AJs call of the open is "Chuẩn".
- **But:** at SB 15bb the fold costs 4.63bb (AJs) and 7.39bb (TT); at 25bb 4.32 and 9.04. Study at 20bb shows AJs Call +4.86bb.
- **Probable cause:** the two decisions of one hand use two solutions. At 40bb AJs calls; at 20bb it shoves (call 1%), so the second one "never gets here".
- **Right:** the price is known (22bb: call 20 to win 28, 41% needed). TT calls even against 88+, AJs+, AQo+ (48%). A leak of several bb is missed, and the message contradicts Study.

### P-4 (medium) Early-position openers are told to fold 99 to a squeeze because the caller slow-plays AA
- **Steps:** Soi hand or Study, 40bb. UTG opens 99, UTG+1 calls, BB squeezes 10bb, hero calls.
- **Screen:** "Sai −0.58bb, nên Fold" (`99-vs-squeeze-40bb.png`). With BTN as the caller the same 99 call is **+0.73bb**. AJs −0.39 against +1.00.
- At 60bb, QTs: −3.20bb with UTG+1 as caller, −0.32bb with BTN.
- **Cause (inferred):** in the model UTG+1 flats AA 75-92% and KK about 98%, so a caller behind is the strongest player in the hand. Real callers mostly 3-bet those.
- **Check:** 99 needs 34% and has 44% against the BB's squeezing range.
- The same flaw probably narrows the BB: 20bb, UTG open, HJ call, the BB defends 39%; with BTN as caller 56%; heads-up 66%. 87o goes from +0.14 to −0.12.
- **Right:** 99 is a reasonable call or a close fold. No note says that the grade rests on slow-played aces.

### P-5 (medium) The "Bubble" start lasts one hand
- **Steps:** Chơi cả giải, Bubble, 10bb, Bắt đầu giải.
- **Screen:** 151 left, 150 paid. After hand 1: "Vào tiền", 139-149 left. This happened in **every one of about 110 starts**. By hand I saw 151 to 144.
- From "Gần bubble" (165 left, 20bb) the money came after 6 hands, with 1-5 out on the other tables per hand.
- **Right:** a real bubble goes hand-for-hand, players tighten, and it usually lasts several hands. That is where ICM folds are practised. Here the player gets one decision.
- **Suggestion:** a much lower rate of busts within a few places of the money.

### P-6 (medium) No early or middle levels in the run, and half the turns are not graded
- The earliest start is "Giữa giải": 500 of 1,000 left, average stack 20bb at most. The app's own settings give that stage a 40bb average.
- 13 of my 26 turns were "không chấm". Real spots with no real option: A3s UTG+1 20bb, KQo HJ 17.5bb (min-raise missing), QQ in the SB against a 30bb CO shove with T8s.
- The screen says all of this honestly. The cause (no small raises) is R-3; the missing deep start is not listed there.

### P-7 (medium) From an imported mistake there is no way into the lookup
- The result table has no link, button or clickable row. I had to choose stack, situation, hero, opener, caller and hand again by hand.
- R-11 asks for this link from the bot screen only.

### P-8 (low) Three answers for one hand
- Drill, 77 SB vs HJ open, 30bb, Call: "tốt nhất là 3-bet 8bb". The table under it: All-in 97%, 3-bet 3%, and all-in has the higher EV (+1.64 against +1.63).
- Same family as R-11 (U-4), but without RNG mode.

### P-9 (low) Study: trash 3-bets are "tốt nhất" at an ICM final table
- Stacks from BTN: 35, 12, 60, 20, 8, 45, 28, 15. ICM, BB (60) vs BTN (35).
- J2o, Q3o, Q4o, T2o, A2o are (nearly) pure 3-bets to 8bb, while 95o and 96o fold (`ft-bb-vs-btn-icm.png`).
- More pressure from the chip leader is right; J2o and T2o are not the hands a player would pick.

### P-10 (low) Small things
- Study, SB vs CO 20bb, K5o: 3-bet −0.23bb is "cũng ổn", Call −0.21bb is not marked.
- Import: "Bạn chơi" is red for moves graded "Ổn" (QQ 3-bet, 54s call).
- Drill: after a click on "Cấu hình", Space opens or closes that panel instead of dealing the next hand.

## What was right
- Every pot, price and stack I recalculated: antes, blinds, side pots, a three-way all-in (37.6bb main, 18.8bb side), short all-ins, the covered part of a shove, positions after the button moved.
- Drill grades I agree with: AQs shoves over a squeeze at 25bb, ATs call against a squeeze at 40bb, KQo and QJs fold to shoves, J8o call in the BB at 60bb after open and call, QTs call against a 3-bet at 25bb.
- Missing sizes were named beside the buttons wherever I noticed one missing.
- Tournament run: a turn after a shove and a call is graded with its price (SB J3o, 17.7bb). Table stacks are not biased: 10 fresh tables averaged 20.4bb for a stated 20bb.
- Study with a stack per seat: seats and stacks landed in the right places. ICM moved the ranges the right way: SB 12bb stops flatting, CO 15bb defends 13.9% to 9.0%, BTN opens 42% to 37%. A solve took up to 13 s, and the old result is marked as old meanwhile.
- Import: positions, antes and actions of all 21 hands were read correctly. A cold call and a resteal are both recognised.
