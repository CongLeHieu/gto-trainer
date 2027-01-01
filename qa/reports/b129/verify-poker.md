# B-129 second look (poker-critic, 2027-01-01, HEAD a00e40a)

**Verdict: fit to ship from the poker side.** P-1 to P-5 are fixed. Three new findings, all minor. B-134 (SB too wide, BTN/SB shove too much) stays open and is stated.

## First-round findings

| Finding | Status | What I measured |
| --- | --- | --- |
| P-1 all-in winner loses part of the pot | **fixed** | See below |
| P-2 Study claim about published opens | **fixed**, wording still slightly off (V-3) | The BTN and SB rows are in PREFLOP §12; every "ours, with bounties" figure reproduces. The no-bounty ones are up to 0.7 points old (V-3) |
| P-3 `sureFold` at an all-in in a bounty event | **fixed** (code read) | Skipped for every `isCallVsJam` kind; freezeouts and folds against a raise keep the shortcut |
| P-4 `covers` before the ante | **fixed** (code read) | Drill and hand review compare `preflopSizes(...).allIn`, the same stacks as the solver's `worth` |
| P-5 thin flats | **fixed** (code read, tests pass) | Flats outside the BB that lead by under 0.25bb are not dealt, in any event |
| `rareOpen` | works | 14 decisions skipped while drawing 171 PKO questions |

P-1 in detail:
- Oracle `b129-critic-zero.mts`: 8 of 8 decisions with bounties of 0 equal plain chipEV, in frequencies and in AA's EV.
- I recorded every payout `flop()` builds on a scratch copy: 96 drawn tables of 3, 6 and 8 seats, BB ante and classic ante, chip and ICM spread, 10,977 pots, 3,510 of them beside an all-in player, 26 with a side pot already in the middle.
  - Chips in = chips out within 1e-13 for every winner.
  - Every winner's mean is exactly what he can win; the all-in winner loses nothing (4e-15).
  - Side pots: the right amount goes to the right deep player. No NaN, and never fewer than two deep players.
- ICM uses the same mix on conserved stacks, so this covers freezeouts. I did not check ICM utilities separately.

Notes:
- After a short player wins the main pot, a bounty one deep player wins from the other in the side pot is not counted. Small, and on the careful side.
- "Small open and all-in are within 0.2bb" (PREFLOP §12): confirmed, largest gap 0.16bb at the BTN 37bb table. The small raise is graded Tốt nhất or Đúng for every hand the model shoves, so the excess shoves do not teach a wrong answer.

## Sampling

| Run | Tables | Questions |
| --- | --- | --- |
| PKO chip EV, 500 left | 60 | 171 |
| PKO ICM, 170 left | 20 | 51 |
| Freezeout ICM, 170 left | 25 | 70 |

- No QQ+, JJ or AK is folded anywhere. No open where the small raise is graded Sai at 20bb or more. The 10-17bb re-shoves are graded as shoves again (99, 88, 77, A9s, KQo).
- AA and KK flat slightly better than shove at 10-20bb in several tables; the shove is graded Đúng, which is fine.
- Freezeout by hand, 25/30/20/35/40/**12**/28/13:

| Decision | 400 left | 170 left |
| --- | --- | --- |
| BTN 12bb against a CO open | shoves 18 %, never flats | shoves 20 %, never flats |
| BTN 12bb opens | raise 12, all-in 29 % | raise 12, all-in 27 % |
| BB 13bb calls the BTN shove | 27 % | 11 % (55+, A8s+, ATo+ and A9o) |
| BB 13bb against a CO open | folds 31 % | folds 64 % |

  The direction is right at each step: calls shrink near the money, shoves hardly.

## New findings

### V-1 minor: below 25bb a small squeeze with JJ or TT is "Sai nặng" in a PKO
20.5/30/25.5/26/30.5/45.5/13.5/**39** (heads 1.5/1/1.5/1.75/1/1.5/1/2), UTG opens, HJ calls, BB has JJ: all-in 11.15, small squeeze 7.38, graded blunder. TT, 99 and AQs get the same.
- Without bounties the same hands trail by 0.1-0.3bb and are graded Đúng.
- The model never makes this squeeze (0.0 %), so the answers of UTG and HJ to it are not solved: their EVs there are all equal to a fold. The 3.77bb is not a measurement.
- AA, QQ and AK are already protected (`PREMIUM`). The JJ / TT / AQs rule of TRAINER §6.2 starts at 25bb, this spot is below it.
- Two other tables had the small raise with JJ graded wrong: 0.60bb against an open, and 0.57bb against an open / 0.71bb as a squeeze. Rare: about 0.02 % of the cards dealt.

**Fix:** where the small raise is (almost) never played at the node, grade it Hơi lệch at most when it beats a fold and the best answer is all-in. Or start the TRAINER §6.2 rule at 15bb in this exercise.

### V-2 minor: SB, short opener he covers, tiny BB: folding A2o is "Sai"
12.5/58.5/40/23.5/78.5/31/**70**/6, UTG 12.5bb raises: the SB calls 56 % and shoves 17 %. A2o call +0.73 and A5o +0.89: fold is "Sai". 83s is break-even.
- With a 25bb BB instead of 6bb the SB calls 22 % and A2o is worth 0.01, so the tiny BB behind is what does it. Same picture at 80/17.5/25/20.5/43.5/56.5/**37.5**/5 (call 59 %, A2o +0.78, A8o fold "Sai nặng").
- This is B-134. The new note beside the decision says a thin call may be folded, and the grade then says "Sai".
- Offsuit hands below AT / KJ taught as a flat outside the BB with the fold graded Sai or worse: 0.21 % of the cards dealt.

**Fix:** SB against a small open, best = call: fold costs Hơi lệch at most while the call leads by less than about 1bb. That makes the grade agree with the note.

### V-3 minor: sentences and figures about the published numbers
- `PreflopStudy.tsx`: "range open ở các vị trí đầu và giữa ... lệch khoảng 1 đến 3 điểm %". Measured there: 0.4 (UTG+1) and 0.5 (HJ). The 3-4 point miss is the BTN that covers both blinds (58.0 against 54.1).
- "Khi hai blind ngắn, mô hình all-in từ BTN và SB nhiều hơn họ": it also happens without short blinds. In our ICM + bounty run, the BTN with 25bb everywhere raises 15.5 % and shoves **28.0 %**; PREFLOP §12 shows only the sum, 43.5 %. The HJ with 53bb shoves 7.8 % of his 33.3 %. The published split is not in the repo, so I cannot say by how much this is off, only that the matching totals hide it.
- PREFLOP §12, the no-bounty half of "ours": now 19.3 / 11.7 / 31.5 / 63.0 / 24.8 % and BTN 18.4 %, written 19.5 / 11.8 / 32.2 / 63.7 / 25.1 and 18.7. They look like values from before the P-1 fix.

**Fix:** "lệch dưới 1 điểm % ở hai vị trí đã so (UTG+1, HJ)"; "BTN và SB, nhất là khi blind ngắn"; split raise / all-in in the three 25-40bb BTN rows of §12; refresh the six figures.

## Limits
- Published figures are those quoted in the repo; I did not reopen the articles.
- The sampling loop copies the dealing code, it does not drive the app. My scratch scripts were not kept.
- `b129-critic-tables.mts` was not rerun; my own tables cover the same ground.
