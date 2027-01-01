# B-136 poker audit (push/fold with few bb, any number of callers)

**Verdict: NOT fit to ship.** P-1 is a blocker. Fix P-2 in the same pass. P-3 to P-5 can follow if the screens say so.

Method: `qa/scripts/pc13-*.mts`. Three widths (% of hands) are compared per node:
- **one** = the one-caller solver.
- **cut** = `realStrategy`: the push/fold table and charts, and the villains inside the drill.
- **drill** = share of hands with EV(action) > EV(fold) in `studyReport`.

**Settled** = 10-12 rounds of damped best responses on `manyCallers` itself (2,500 deals per node), started from the one-caller solution, without the width tables. It uses the branch's overcall rule, so it tests the ranges, not that rule. It reproduces the tables where they should hold (6 seats, 3bb, BB ante: UTG cut 36 / settled 37, BTN 58 / 61).
All tables use the 1bb BB ante unless stated. Seats are listed in action order, ending SB, BB.

## Findings

### P-1 BLOCKER: PKO / KO ranges are cut to widths without bounties
`realStrategy` never reads `game.bounty`.

App's own PKO settings, stage "mid", 8-max, all stacks 5bb (1x bounty = 5.83bb, mean 1.41x):

| Node | one | cut (table) | drill |
|---|---|---|---|
| UTG shove | 100 | 25 | 100 |
| SB call vs UTG | 100 | 33 | 100 |
| BTN shove | 100 | 52 | 100 |

- The table leaves out 33 (+4.90bb as a shove by the drill), T8s (+4.47) and A5o (+4.28). ICM mode gives the same widths.
- Drill and table contradict each other on 75 % of hands for the UTG shove.
- Settled ranges, 6 seats, 2bb bounty, UTG shove: 3bb one 100 / cut 36 / settled 94; 5bb 95 / 31 / 79; 8bb 49 / 33 / 46. HJ call vs UTG at 5bb: 95 / 20 / 79.
- The drill's EVs are wrong too, because its villains fold hands worth several bb. HJ vs UTG, 5bb, 2bb bounty: T7o -0.01bb against the cut ranges, +0.98bb against settled ones; J8s +1.04 against +3.02.
- For the push/fold table this is a regression: the cut in the worker's `pushfoldMulti` branch is new in this diff.
- Small bounties hide it: final-table preset (1x = 0.16bb), UTG cut 25, drill 30.

Fix: do not apply the chip width tables when a bounty is in play. The one-caller ranges are much closer to settled there. Better: settle the ranges by best responses. Add a test that table and drill agree in PKO.

### P-2 MAJOR: a deep caller behind a 10bb+ shove is not cut
Stacks 5, 12, 3, 25, 6, 9. HJ shoves 12bb (cut 33 %).

| Caller | one | cut (table) | drill | settled |
|---|---|---|---|---|
| BTN 25bb | 53 | 53 | 17 | 18 |
| BB 9bb | 69 | 69 | 33 | 34 |

- The table tells BTN to call Q4o (-3.5bb), K2o (-3.0) and J7o (-3.1). A strong player folds all three at once.
- The one-caller range answers an 82 % shove. The shove is then cut to 33 %, but the call is not.
- Cause: `CALL_OF_SHOVE` rises to 1.3x at 10bb and 10x at 12bb; `SB_CALL` is 100 from 10bb and `BB_CALL` 100 from 9bb ("no cut").
- The error was there before this branch. The branch now says on screen that the ranges were reduced to real widths.

Fix: whenever the shover's range was cut, recompute each call range against the cut shove, at every depth.

### P-3 MAJOR: deep shoves over short stacks: table and drill disagree

| Stacks | Node | cut (table) | drill | settled |
|---|---|---|---|---|
| 20, 20, 20, 3, 20, 20 | CO shove | 37 | 23 | 29 |
| same | HJ shove | 27 | 15 | 18 |
| 12, 12, 12, 12, 2.5, 3 | UTG shove | 25 | 13 | 17 |
| same | CO shove | 40 | 28 | 31 |

- The table shoves J9o from the CO (drill -1.46bb) and A7o from the UTG (-0.71bb). The drill grades both as errors.
- Settled lies between the two, nearer the drill.

Fix: cut deep shoves when `crowd` is true, or build the table from the played-out node.

### P-4 MAJOR: near the money, callers stay about twice as wide as they should in crowded nodes
6 seats with 3bb each, 36 left, 30 paid (linear payouts), 30 others with 20bb.

| Node | one | cut (table) | drill | settled |
|---|---|---|---|---|
| UTG shove | 33 | 33 | 18 | 28 |
| BTN shove | 59 | 58 | 41 | 48 |
| HJ call vs UTG | 30 | 25 | not run | 11 |
| SB call vs UTG | 46 | 46 | 30 | 27 |

- The drill is 7-10 points too tight for the shover and the table 5-10 points too loose.
- The table's cut is chipEV-based, so it hardly acts here.
- Ordinary bubble and final-table spots are fine: 4bb each, 6 left / 5 left with 4 paid / 3-seat satellite agree within 2 points.

Fix: settle the ranges under the prize money, or mark crowded ICM nodes as rough and grade them one step milder.

### P-5 MINOR: 6-7bb UTG, drill too tight and against the chart
8 seats, UTG shove by stack:

| Stack | 5 | 6 | 6.5 | 7 | 7.5 | 8 |
|---|---|---|---|---|---|---|
| chart | 25 | 24 | 24 | 23 | 21 | 20 |
| drill | 20 | 17 | 15 | 15 | 22 | 20 |

- The drill jumps 7 points between 7 and 7.5bb, where `crowd` switches off. Settled at 7bb is 22, so the chart is right.
- At 7bb the chart shoves A7o. The drill says -0.24bb; against settled ranges it is -0.07. A2s: -0.11 against +0.07.
- Cause: the early callers in `real.call` are too wide (UTG+1 14 / settled 11, HJ 16 / 12).

Fix: tighten `CALL_OF_SHOVE` at 6-8bb and blend played-out and solver EVs across the `crowd` threshold.

### P-6 MINOR: sentences that claim too much
- `StudyTab.tsx`: "Sai số khoảng 0.05bb" covers only the noise of the draws. The guessed ranges add up to about 0.2bb at 7bb (P-5) and 1-2bb in PKO (P-1). Say "nhiễu do chia bài khoảng 0.05bb; range đối thủ là ước lượng nên có thể lệch nhiều hơn".
- The same sentence says side pots, ICM and bounties are in. True for the payouts, not for the villains' ranges. Say so until P-1 and P-4 are fixed.
- "Dưới khoảng 6bb" (Study, custom drills, table): the played-out node also runs for a 12bb UTG and a 20bb CO with short stacks behind (P-3). Add "hoặc khi có stack ngắn phía sau".

## Checked and fine
- **ChipEV, equal stacks, 2-5bb, 3-8 seats, all three antes:** table and drill agree within 5 points for shoves.
- **Blind against blind:** 3bb SB shoves 100 %, BB calls 100 %; 8bb SB 78 %. Solver numbers are kept.
- **Short shover into big stacks (3bb UTG, others 20bb):** cut 36, drill 39.
- **Fold played out under ICM:** differs from the solver's fold by 0 to 0.06bb and repeats within 0.01bb between seeds.
- **Sub-game solves (`fromSeat` 2 and 3):** same EVs as full solves, difference 0.0000bb. The ICM game tested did not trigger the played-out path.
- **Shipped charts (8-max with three antes, 6-max BB ante):** no jump over 2 points in the shove rows sampled between 5 and 6.5bb. A few one-step islands remain on borderline hands (A4o UTG only at 6.5bb, K7o HJ only at 6bb).

## Not checked
- 9-seat played-out nodes with few bb, other than one uneven ICM final table.
- PKO with unequal bounties beyond the final-table preset.
- FGS comparison in Study.
- The overcall rule itself against an independent solver. A 2M-deal run of `multicall-nash.mts` was too noisy to use.
- The screens in a browser; sentences were read in the source.
