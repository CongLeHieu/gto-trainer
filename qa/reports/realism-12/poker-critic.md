# Poker critic, realism 12 (commit c1ce603, B-135)

**Verdict: not fit to ship as it is.** The idea and the short-stack chipEV numbers are right. But the cut is also applied under ICM and in the blinds, where the one-caller solution was right. One condition fixes both (P-1, P-2).

Scripts: `qa/scripts/pc12-hu.mts` (solution and cut), `pc12-ref.mts` (independent any-callers CFR, uneven stacks), `pc12-br.mts` (the grade of all 169 hands at a node), `pc12-icm.mts`, `pc12-run.mts` (tables of real runs). Sizes are small (4-12M deals; 2,500-6,000 deals per hand). Eight-handed widths from `pc12-ref` are not converged and read a few points wide, so they support no finding below alone.

## Findings

### P-1 major: shoves near the money, at final tables and in satellites are cut to chipEV widths
The widths come from equal stacks in chipEV, but `realStrategy` does not look at `mode`. Under ICM callers are tight, two callers are rare, and the one-caller solution is close to right. Wide shoves by a stack that covers the table are the main lesson there.

First hand of each run, GG preset, default config (10bb average), by `pc12-run.mts`:

| Run | Seats | Shove cut by more than 5 points | of these, P(2+ callers) under 10 % |
|---|---|---|---|
| Freezeout, near the bubble (the default start) | 210 | 51 | 32 |
| Freezeout, final table | 105 | 12 | 9 |
| Satellite, near the bubble | 105 | 91 | 91 |

P(2+ callers) is computed from the solver's own call widths, seats taken as independent.

- Satellite 9/10/6/3/7/14/4/9, seat 1: shove 100 % cut to 24 %, with callers behind at 0, 2, 0, 0, 3 and 0 %. All of the removed hands are profitable by the app's own `overcallEv`.
- Freezeout 10/5/8/10/17/7/15/9, the 17bb stack: 59 % cut to 37 %, callers 13, 11 and 18 %. 76 % of the removed hands are profitable (Q2s +0.33bb).
- Not every cut is wrong: at 4/8/11/10/8/10/7/9, seat 3, only 15 % of the removed hands are profitable.

Effect: villains stop putting pressure on the bubble, and the hero learns to call and defend against ranges that are too tight. `off` also moves the hero's own shove from the ICM solution to the play-out, where anything under 0.3bb is a tie and the limits are doubled. Most of these bubble edges are under 0.3bb, so a wrong fold there is now "correct".

**Fix:** cut a seat, and set `off`, only when two callers are likely: P(2+ callers) from the raw call ranges of that opener at about 10 % or more. Equal stacks of 3-5bb in chipEV still pass, as does the 2/10/13/8/8/30/6/4 first seat (100 %). Add tests: a satellite bubble and an ICM big stack stay uncut. Clip the call rows by the same test.

### P-2 major: small blind against big blind is cut although that solution is exact
With one player left to act there can only be one caller, so the solver needs no correction. The any-callers reference agrees with the solver, not with the table:

| BB call against the SB's shove | Solver (exact) | Any-callers CFR | After the cut |
|---|---|---|---|
| 4bb heads-up | 100 | 99 | 96 |
| 5bb heads-up | 95 | 93 (multicall-nash.mts, 3M deals) | 89, `off` |
| 6bb heads-up | 83 | 84 | 74, `off` |
| 6bb, 8 seats, blind against blind | 83 | 70 (not converged) | 74, `off` |

- At 6bb the villain in the BB now folds hands worth a lot: Q3o +0.87bb, Q2o +0.84bb, J4o +0.61bb, T5o +0.50bb.
- The hero in the SB is graded against that tight BB: at 6bb the play-out calls 93 % of hands a shove, the exact answer is 83 %. 84o is marked +0.34bb for the shove (just over the tie limit); the exact value is about -0.08bb.
- This is the false `off` in the normal range: it appears at 5, 6 and 6.3bb for the SB in every table size tested, and heads-up with 12/5. At 7bb and above, equal stacks are never flagged (7, 8, 9, 10, 14bb checked), and no range there changes by more than a point.
- The SB's own push cut is small in chipEV (95 to 93, 87 to 85). Under ICM it is larger (93 to 83 at a 6bb final table; 100 to 83 in a run).

**Fix:** never cut the opener in the SB (`rest.length === 1`) or the call against him. P-1's condition does this by itself, as P(2+ callers) is 0.

### P-3 minor: blinds' call caps ignore who shoved
`SB_CALL` and `BB_CALL` depend on the stack only. 5bb, three-handed, SB against the BTN's 52 % shove: cut to 43 %, reference 52 %, best reply by `overcallEv` 48 %. The villain folds A3o (+0.75bb), K8o (+0.73bb), A2o (+0.60bb). Against UTG the same kind of cap fits (4bb, 8 seats: cap 49 %, best reply 43 %).
**Fix:** tables by the shover's width or by players behind him, at least early and late.

### P-4 minor: a short stack facing a deep tight shove
`CALL_OF_SHOVE` (0.85 of the shove width) was measured where shover and caller are equally short. 4bb BTN against a 12bb UTG shove (16 %): cut to 13 %, best reply 18 %, solver 22 %. No hand is off by more than 0.3bb.
**Fix:** use the ratio only when the shover is short too.

### P-5 minor: in a bounty event a correct fold is never graded at these spots
For an open shove `turn.stop.opener` is the hero, so `bountyInPlay` compares his stack with itself and is always true. Each fold verdict of the play-out then shows "bạn có thể loại người khác để lấy bounty", also for the shortest stack at the table, who covers nobody. Read from the code, not run on screen.
**Fix:** for `action === 'open'` test the players behind him.

### P-6 minor: the text says less than the code does
The side text says ranges are narrowed "Dưới khoảng 6bb". Measured: 10bb, 17bb and 30bb stacks are cut too. It also does not say the reference is equal stacks in chipEV. After P-1 and P-2, write "khi có stack ngắn và dễ có nhiều người call" and add "theo chip, stack đều".

## Checked and right
- **Reference solver.** Payoffs (shorter BB, side pots, folded blinds, returned excess, walk), info sets and the weighted average are sound by reading, and my own version written separately gives the same picture. 4bb, 8 seats, shove widths: mine 35/38/40/45/51/59/82, one caller 66/66/66/67/69/74/95, shipped cut 29/32/35/39/44/53/93. Three- and four-handed: 5bb BTN 54 against a cut of 52; 4-max 45/54/84 against 43/52/85. I did not repeat the 70M-deal run. The script crashes after its first output with 2 seats (the opener list holds -1).
- **Hero's grades at 3-5bb, chipEV, are good.** UTG 3bb: AA +4.36, 77 +0.74, KTo +0.38, 87s -0.03, 72o -1.16. 28 % of hands are best as a shove (cut range 32 %) and 28 % are ties. At the five equal-stack 3-5bb early and middle nodes I checked, hands the cut range plays but the grade calls a mistake are few and small (worst 64s -0.44bb); none the other way except K4o +0.32.
- **2bb:** the BB is all-in on his post, so an open is not graded. Honest.
- **Antes.** None at 4bb: nothing is cut (UTG 22 %). Classic 0.125bb at 4bb: 69 to 29 %, as with a BB ante. Classic at 8bb: unchanged.
- **Blind all-in on his post:** the BTN's 100 % shove behind a 0.5bb SB is an artefact of the one-caller model, and cutting it to 63 % is right in direction.
- **`dry`:** no bluffs into a dry side pot is standard tournament play.

No published multiway chart with any number of callers and a 1bb BB ante was at hand, so the comparison is between solvers.

## Ideas
- Show the villain's range used for the grade in the feedback (13x13), so the player sees why 72o folds at 3bb.
- On the bubble, say "stack của bạn đe dọa cả bàn" when the solver shoves over 60 % because nobody can call.

## Second look (commit e082eb8)

**Verdict: fit to ship.** Both majors are closed. What is left are villain errors of up to about 0.5bb (0.6bb in P-3) on part of a range. S-1 and S-2 are worth fixing soon; each is a small change.

New scripts: `pc12-limit.mts` (hands removed just above the 10 % limit), `pc12-jump.mts` (one stack moved in small steps). `tests/short-ranges.test.ts` passes (6). I did not run the rest of the checks or look at the screen.

| Finding | State | Evidence |
|---|---|---|
| P-1 ICM, bubble, satellite | **closed** | Shoves cut with P(2+ callers) under 10 %: freezeout near bubble 32 -> 0, final table 9 -> 0, satellite 91 -> 0 (nothing cut, nothing `off`). Cuts just above the limit: S-1 |
| P-2 SB against BB | **closed** | Heads-up 2-10bb, chipEV and ICM: nothing cut, never `off`. 8 seats at 5.5, 6, 6.3 and 7bb: never `off` |
| P-3 blinds' calls ignore the shover | **mostly closed**, minor rest | 5bb three-handed, SB vs BTN: cut 43 -> 47, best reply 50. 4bb, SB vs UTG: 44 against 43. 4bb, SB vs BTN: 54 against 60. Hands still folded wrongly: A2o +0.60/+0.65bb, K6o about +0.5bb. New side effect: S-2 |
| P-4 short stack against a deep shove | **closed for the BTN, open for the SB** | 4bb BTN vs 12bb UTG: 17, best reply 18. The SB got worse: S-2 |
| P-5 bounty on an own shove | **closed** (by reading) | Only players behind him, or already in, whom he covers count |
| P-6 text | **closed** | Names big stacks in front of short ones, and the model (equal stacks, chipEV) |

Equal stacks of 3-5bb: the hero's grades for an UTG shove are still right at 5bb (AA +6.32, KTo +0.36, 72o -1.91). Worst clash between cut range and grade at the nodes re-run: 22 at -0.39bb (UTG 5bb), -0.48bb (UTG 14bb over 5bb stacks).

### S-1 minor: the cut is all or nothing at the 10 % limit
Final table 7/18/10/8/4/x/4/8, BTN shoves:

| BTN stack | P(2+ callers) | Shove before -> after |
|---|---|---|
| 12bb | 9.0 % | 73 -> 73 |
| 14bb | 9.5 % | 76 -> 76 |
| 17bb | 10.1 % | 79 -> 64, `off` |
| 21bb | 10.8 % | 83 -> 64, `off` |

A bigger stack suddenly shoves less, the reverse of what ICM teaches. In the 210-seat sample 19 shoves are still cut by more than 5 points; 17 have P(2+ callers) between 10 and 33 %. Of the hands removed there, 12 to 88 % are profitable by `overcallEv` (about half on average), by at most 0.51bb. So the right width lies between the two. The hero's own grade is fine here: it comes from the play-out with ICM.
**Fix:** blend instead of switching: cap = raw width - t x (raw width - table cap), with t going from 0 at 10 % to 1 at about 35 %.

### S-2 minor: a tight deep shove now lowers the call caps of a very short blind too far
`BLIND_PER_SHOVE x (shove - 30)` is negative against a tight shover. The short blind has the best price at the table, so his call hardly depends on it.
- **BB 3bb against a 10bb UTG shove (12 %):** solver 100 %, best reply 100 %, now 92 % (was 100 % before this commit). He folds 72o (+0.36bb) and T2o (+0.48bb). It also sets `off` for UTG at a 10bb table with a BB of 2.5-4bb, so the hero's normal 10bb shove gets the wider play-out limits although his own range is not cut. That is a new false `off` in the normal range.
- **SB 3bb against a 14bb UTG shove (17 %):** best reply 64 %, now 48 % (was 58 %). Every error is under 0.3bb. Against the 13bb shover in seat 4: 60 % against a best reply of 84 %, K5o +0.60bb.

**Fix:** never let the term go below 0 for the BB. Leave the call of a blind uncut when his live stack is about 3bb or less and under 0.7 of the shover's.
