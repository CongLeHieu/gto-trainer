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

# Second look (HEAD 33771f4)

**Verdict: NOT fit to ship for PKO from about 8bb (S-1, one line to change). Chips, ICM and satellite nodes in the drill, Study and the table are fit.** S-2 should be fixed or its calls left ungraded. S-3 and S-4 can wait.

Scripts: `qa/scripts/pc13b-*.mts`. `pc13b-many.mts` is a copy of `manyCallers.ts` with the overcall line changed, used for S-1 only.

## Status of the first findings
| Finding | Status |
|---|---|
| P-1 | Fixed up to 5bb. The same settings now give 100 % in the table and the drill. From 8bb see S-1 |
| P-2 | Fixed: BTN 25bb call 53 -> 16 (best response 15), BB 69 -> 32 (34) |
| P-3 | Fixed: CO 27 (best response 31), HJ 18 (22), UTG over short blinds 16 (14) |
| P-4 | Fixed in table, drill and Study: HJ call 11, SB 27, BTN shove 48. Still open in the tournament run: S-2 |
| P-5 | Fixed: 8-max UTG drill 25 / 23 / 23 / 20 / 22 / 20 at 5 / 6 / 6.5 / 7 / 7.5 / 8bb |
| P-6 | Fixed |

## Open

### S-1 MAJOR: with bounties, villains behind a shove and a call fold hands worth several bb
The overcall rule turns tight once the price is over 0.29 (about 8bb): 55+, two cards from the ten up, A9s. A bounty makes far more hands worth it. BTN behind a UTG shove and a HJ call, 8-max, equal stacks:

| Game | price | calls one shove | rule | right | rule loses |
|---|---|---|---|---|---|
| 2bb bounty, 5bb | 0.286 | 80 | 80 | 86 | 0.005bb |
| 2bb bounty, 8bb | 0.302 | 45 | 17 | 40 | 0.18bb |
| PKO "mid" preset, ICM, 8bb | 0.302 | 100 | 17 | 100 | 3.8bb |
| PKO "mid" preset, chips, 12bb | 0.312 | 92 | 17 | 91 | 3.3bb |

"Right" = share of hands whose overcall beats folding; "loses" is the average over all hands. In the third row the rule folds A8s at +10.1bb.

Effect on the hero's UTG node, rule against "a second caller plays his first-call range":
- **2bb bounty, 8bb:** shove 39 against 47. HJ call 40 against 48 (first caller UTG+1 36 against 45). EVs 0.47bb off on average; 13 classes change sides with a gap over 0.3bb (J9o -0.14 / +0.58).
- **PKO "mid", chips, 12bb:** EVs 3.3bb off on average, AA +32.9 against +47.7; the shove range stays 87. The best action rarely changes there, but the EV shown is wrong.

Fix: with a bounty in play, a second caller plays his first-call range (`u < freq`) at any price. It matches "right" within 5 points in rows 2 to 4 and 6 in row 1. I did not measure third callers. Add a test at 8bb; 5bb does not show the error.

### S-2 MAJOR: the tournament run still plays and grades crowded prize-money nodes with the one-caller solution
The cut hardly acts under ICM, and `off` stays false, so `canPlayOut` never plays these turns out. Spot of P-4 (6 seats, 36 left, 30 paid):

| Node | run villains | settled | run report | drill | classes with opposite advice by > 0.15bb |
|---|---|---|---|---|---|
| 3bb, HJ call vs UTG | 25 | 11 | 29 | 11 | 27 |
| 3bb, SB call vs UTG | 46 | 27 | 46 | 31 | 19 |
| 3bb, SB call vs BTN | 68 | 39 | 67 | 38 | 34 |
| 3bb, BTN shove | 58 | 48 | 57 | 51 | 0 |
| 4bb, HJ call vs UTG | 15 | 9 | 15 | 9 | 7 |

- HJ with A2o at 3bb: the run report says call +0.18bb, the drill says -0.64bb. The same hand gets opposite advice in two parts of the app.
- Shoves are mostly fine; the calls are the problem.

Fix: use `shortStrategy` for the opener in the hero's turn (1-3 s, while he thinks), or treat `crowd` under ICM like `off`. Until then, do not grade calls there.

### S-3 MINOR: step where settling switches on
Callers behind jump when `crowd` goes off:
- Chips, 8 seats, UTG+1 call vs UTG at 7.5bb: one-caller 16 in use, settled 11.
- ICM 5bb, HJ call: 13 in use, settled 9.
- PKO with a 2bb bounty, 11bb, UTG+1 call: 18 in use, settled 12.

Shove widths agree within 2 points at all eight one-caller nodes near the threshold I tested, so this only loosens early callers. Lowering `SECOND_FULL` to about 0.2 would cover these three.

### S-4 NIT: small wobble
Borderline widths move with the draws: satellite CO shove 26, six times more deals 30, best response 32. That costs 0.006bb per hand. The 0.1bb "mixed" band absorbs most of it.

## Checked and fine
- **Convergence:** against a best response with other seeds the settled ranges leave at most 0.012bb per decision to gain, in 17 nodes: chips, 9 seats at 3 and 7bb, uneven stacks, ICM, satellite, PKO with unequal bounties. In PKO this holds under the app's own overcall rule (S-1).
- **9 seats, 3bb, chips:** UTG 25, longer run 25. 1.3 to 4.5 s per opener with two processes running.
- **Overcall rule on chips and ICM:** costs 0.01 to 0.07bb in the five spots tested, mostly by calling too wide from the SB.

## Not checked
Third callers with bounties, the run in a browser, FGS comparison, and the waiting time of a 9-seat table on a phone.

# Third look (HEAD 77a64e9)

**Verdict: fit to ship after T-1, a small fix in the tournament run.** The drill, Study, hand review and push/fold table are fit as they are. T-2 can wait.

Scripts: `qa/scripts/pc13c-*.mts`, and `pc13b-pko.mts` again.

## Status
- **S-1 fixed.** 2bb bounty at 8bb: UTG shoves 48 % (47 with my reference rule), mean EV gap 0.04bb (was 0.47). PKO "mid" chips 12bb: gap 0.29bb (was 3.3), no class changes sides by more than 0.3bb.
- **S-2 fixed**, except for T-1. ICM 3bb, run / drill: HJ A2o -0.60 / -0.62, SB K5o -0.30 / -0.27. Standard error 0.03bb.
- **S-3 fixed in the drill** for the calls up to 12bb. What is left is T-2.
- **Rank cache in `deal()`: correct.** 4.3M hands on 4,000 boards with up to 2, 3, 4 and 5 cards of a suit, 3.35M of them scored by ranks: 0 differences from `evaluate`. This tests a copy of the condition in `deal()`, not the function itself.

## Open

### T-1 MAJOR (new): in the run, a villain who has folded can come back into the pot when the hero's call is graded
`overcallEv` replays the whole hand with `resolveHand(deal, strat, act)`. Since S-2, `strat` holds the settled ranges, while the villains acted by the cut ones. A seat between the shover and the hero whose hand is in the settled range but not in the cut one folded on screen and calls in every replayed deal.

Same hero hand, only the folded seat's cards changed:

| Spot | folded seat held | grade with trash there | grade now |
|---|---|---|---|
| chips, 8 x 3bb, SB vs UTG, K5o | UTG+1 K7s | +0.11bb | -0.81bb |
| stacks 5, 12, 3, 25, 6, 9, BB vs HJ, A8o | CO 96s | +1.89bb | +1.25bb |

Share of the hero's turns where at least one folded seat comes back:

| Spot | share |
|---|---|
| chips, 8 x 3bb, BB vs UTG | 25 % |
| chips, 8 x 3bb, SB vs UTG | 15 % |
| stacks 5, 12, 3, 25, 6, 9, BB vs HJ | 9 % |
| chips, 8 x 5bb, BB vs UTG | 4 % |
| chips, 8 x 5bb, SB vs UTG | 1 % |
| ICM, 6 x 3bb, SB vs UTG | 0 % |

The grade then depends on cards the player cannot see.

Fix: before the call to `overcallEv`, set the settled call rows of the seats between the opener and the hero to 0 (nobody has called there, `others` is empty). Test: the value of the hero's call must not change with the cards of a seat that folded.

### T-2 MINOR: one-caller calls remain just past the switch, and the table switches later than the drill
- **Past 12bb:** UTG+1 vs UTG at 14bb, 8 seats, still uses one caller: 77 +0.36bb, played out -0.77; ATs +0.05 / -0.70. At 13bb only KQs is over 0.3bb off (+0.04 / -0.39). The widths hardly step: 7.8 % at 12bb, 7.8 at 13bb, 7.5 at 14bb. The drill already says there that players behind are taken as folding.
- **Table against drill, 10-12bb:** the table switches at 21 %, the drill's calls at 12 %. UTG+1 call at 10bb: table 10.4 %, drill 6.3 %. A9s is a call in the one-caller solution the table shows (+0.31bb) and -0.75bb played out.

Fix: use 0.12 for the call rows of the table too, or say under the table that calls with players behind are somewhat too wide there. For the drill, 0.09 would include 14bb.

## Not checked
The run in a browser, waiting times, and third callers with bounties against an independent reference.
