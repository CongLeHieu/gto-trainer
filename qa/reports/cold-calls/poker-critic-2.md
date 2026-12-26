# Poker critic, round 2: grid 9c409b3253 and the drill grading

8-max, BB ante 1bb, open 2bb, chipEV, SB raise-only unless said. Grades come from `scorePreflop` on hands the drill deals. "Real play" is
my knowledge of published MTT solutions; no chart was downloaded, so reference percentages are from memory.
Scripts: round 1's, plus `qa/scripts/cc-critic-{soft,blind,round2}.mts`. Bot game and duel flops not audited.

**Verdict: keep the solver and the grid. One critical finding (P2-1), in what the drill and Study show; it needs no grid rebuild and no new
flop solves.** The bot spots where the SB opens use the limp tree at 25bb or heads-up (`play/spots.ts`), not the tree that is wrong here.

## Critical

### P2-1. BB against an SB who only raises, 50-60bb: folding trash is a Mistake or Blunder, and trash is named a 3-bet
| Hand | 60bb, open 2 (SB 3bb): equity / share of the pot when calling | Best | Fold graded |
|---|---|---|---|
| 43o | 33% / 39% | 3-bet +1.01 | **Blunder 1.01** |
| 32o | 31% / 36% | 3-bet +0.91 | **Mistake 0.91** |
| 53o, 52o, 42o | - | 3-bet +0.90, +0.71, +0.82 | **Mistake** |
| 72o | 31% / 29% | 3-bet +0.27 | Inaccuracy |
| 32s | 34% / **50%** | call +1.53 | **Blunder 1.53** |

- BB folds 0.0% at 60bb, 3.0% at 50bb, 9.4% at 40bb. Hands under 42% equity whose fold is Mistake / Blunder: 35.9% of the deals at 60bb,
  21.4% at 50bb, 11.5% at 40bb. Open 2.2: 31.7% at 60bb. Open 2.5 (the live preset's size): 19.9%, 43o fold Mistake 0.66.
- Real play: 32o-53o and 72o are folds. Offsuit 3-bet bluffs are hands like K5o or J7o.
- Cause: the value fitted for low cards in position at SPR 6-11. The same 32s gets 29% of the pot against the BTN.
- Not covered by a note. Reached with "SB chỉ raise" (WPT and live presets). With the SB limp tree (GG and Stars presets) it is mild:
  43o fold is Inaccuracy, 2.2-3.8% of deals affected at open 2.
- Smallest fix: in `modelDoubt`, for `vsRaise` with hero BB, opener SB, from 40bb: do not deal offsuit hands with both cards 7 or lower, nor 72o, 73o,
  82o, 83o; cap folding at Inaccuracy for every hand under 42% equity. Add a Study note on that node: the BB defends too wide, trash 3-bets are a
  model error. Fix the fit in B-49b.

## Major

### P2-2. Trash 3-bets count as right, the standard A5s bluff as a Mistake (40-60bb, hero not in the BB)
- Small 3-bet graded best or correct: 54o in 45 of 63 nodes, 43o in 44, 65o in 38, 32o in 24 (UTG1 against UTG at 40bb included for 54o and 43o).
- A5s small 3-bet is Mistake in 28 of 84 nodes (hero in the BB included), A4s in 29: BTN vs UTG 60bb 0.67, 50bb 0.58; CO vs UTG 60bb 0.64.
- A5s small 4-bet is Mistake / Blunder in 43 of 63 nodes: 50bb LJ vs BTN Blunder 1.34, 40bb BTN vs SB 0.48.
- Real play: A5s / A4s are the usual bluffs; nobody 3-bets 43o over UTG.
- Fix: `deal: false` for offsuit hands with both cards 7 or lower on `vsRaise` outside the BB from 40bb; put the small raise with A5s-A2s in `soft` on
  `vsRaise` and `vs3bet` from 40bb.

### P2-3. Calling a 3-bet with AK at 15-30bb costs nothing, and the note says the options are nearly equal
- Call is free although it trails by 1bb or more: AKs 20 of 37 nodes, AKo 19 of 36. 30bb SB vs BB: AKs **6.11bb**, AKo 6.05bb.
  15-30bb outside the blinds: up to 2.97bb.
- `BLUR_NOTE` ("các lựa chọn gần như ngang nhau, chênh lệch nhỏ hơn sai số") then stands beside a 6bb gap. Over the opens, squeezes and 3-bets I
  scanned, 243 of 27,404 free answers trail by 0.55bb or more.
- Real play: AK goes all-in here. Trapping with AA / KK is fine.
- Fix: for AK and QQ up to 30bb, a call is in `ok` only within 1bb of the best; the existing cap then makes it Inaccuracy. For a free answer with a gap
  of 0.55bb or more, show another text: "Cách chơi chuẩn ngoài đời; mô hình chấm lựa chọn khác cao hơn nhưng không đáng tin ở đây".

### P2-4. `JAMS_A_LOT_TEXT` is false for BB against SB
- It says many jams beat a call "một chút", so calling A9s, A8o is normal. BB vs SB, jam minus call: 20bb A9s 1.14, A8o 1.00; 25bb 1.40, 1.10;
  30bb 1.08, 0.74. Only 39 / 62 / 67% of those jams are within 0.35bb of the next action.
- True for the other nine nodes that show it: 84-100% within 0.35bb. Against CO and BTN opens A9s / A8o gaps run from -0.28 to +0.76bb.
- Fix: leave the last sentence out when the opener is the SB.

## Minor
- **P2-5.** QQ small 4-bet: no 4-bet passes in 22 of 63 nodes. From UTG it is a fair error; LJ vs BB 50bb 0.33, HJ vs SB 60bb 0.33, HJ vs BB 60bb 0.30 are
  normal plays. Fix: cap at Inaccuracy when the opener is LJ or later.
- **P2-6.** Left in the standard-play scan: BTN 25bb raising 22 is Mistake 0.42 (best: all-in); SB folding A9o against LJ is Mistake 0.60 at 15 and 50bb, just
  over the 0.6 limit. Fix: allow `raise` as soft for pairs first in at 25bb even when it trails folding; `CLOSE_CALL_BB` 0.65.
- **P2-7.** SB against UTG is loose: folds 66.8 / 65.6 / 62.6% at 15 / 20 / 25bb and calls A7o-A2o. I would expect clearly more folds. Folding is at most
  Inaccuracy, but calling A2o is "best" at 15-20bb. Fix: one sentence in Study.
- **P2-8.** `docs/PREFLOP.md` §2.1 says the BB folds 5-9% from 40bb against a 2bb BTN open. Measured: 3.9 / 1.3 / 1.1% at 40 / 50 / 60bb. Correct the numbers.
  Folding 32s and 42s there is Mistake 0.61-0.65 at 40-60bb.
- **P2-9.** `CALL_LOW_NOTE` says "raise tốt hơn" and "bài mạnh" also when the best is all-in and the hand is A2o (BB vs SB 20-25bb).
  Fix: name the best action, drop "bài mạnh".

## Round 1 findings
| | State | Numbers now |
|---|---|---|
| P-1 | closed | small 3-bets with AA-QQ, AK graded Mistake or worse: 0 nodes (was 38); squeezes: 0 over 126 nodes |
| P-2 | closed for AA, KK, AK | nodes where no 4-bet passes: 0 (was 7-29 per hand); QQ 22 of 63, see P2-5 |
| P-3 | closed | BB vs UTG+LJ 40bb: 98o call 0.10 (was 0.59), 76s call best, share 16% (was 12%); BB folds 28.9% vs CO+BTN (was 54%) |
| P-4 | closed | 60bb BTN vs UTG: A5s and ATo best = call; J5s and T6s best = fold; 97s fold 0.13 |
| P-5 | closed for the BB, mostly for the BTN | ICM 40bb BB vs BTN folds 22.3% (chipEV 3.9%); BTN vs CO 25bb calls 21.8%, total continue 22.6% against 21.3%, converged |
| P-6 | closed | BTN vs BB 3-bet, call EV KJo / KTo: 0.60 / 0.28, 0.75 / 0.04, 1.13 / 0.51 at 40 / 50 / 60bb; folds capped |
| P-7 | closed for first raises, 3-bets and squeezes checked | left at 40bb+: QQ, AQo (BTN vs BB 3-bet 40bb), AKo, and some answers to a squeeze |
| P-8 | closed by the cap | J2o fold Inaccuracy at every stack; 72o best = fold against the BTN |
| P-9, P-10, P-13 | closed | capped at Inaccuracy |
| P-11 | closed | UTG opens 18.1% at 60bb with A2s+ |
| P-12 | open, minor | heads-up 40bb BB still jams 24.1% (was 23.0%), folds 0.9% |

## The softening rules
- `CALL_OR_JAM_BB` 0.55: fine. 51 calls over an open and 83 over an open and a call are freed with a gap of 0.3-0.55bb: AQo, AKo, small pairs, Ax, KQs.
  All are plays real players make.
- `FREE_CHECK_BB` 0.3: fine on the hands I read (15, 25, 40, 60bb): it frees checks such as A5s, ATo, 95o. AA, KK, AKo stay Inaccuracy.
- `min3bet`: fine. `RAISES_LITTLE_TEXT`: its promise holds, 0 exceptions from 20bb.

## Fine to use
First in from UTG to BTN at every stack (UTG 18.1-20.3% and BTN 39.8-55.0% raise at 25-60bb); cold calls in position; BB against UTG-BTN opens; BB overcalls;
SB limp tree.

## Not covered
Classic antes, 6 / 7-max, PKO, final-table ICM, answers to a 4-bet, off-grid stacks; 9-max only for BB vs BTN folds; opens of 2.2 and 2.5bb only for BB vs SB.
