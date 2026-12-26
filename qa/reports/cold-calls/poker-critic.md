# Poker critic: cold calls, squeezes, measured called pots (B-47 / B-49), grid 72c0d168d8

8-max, BB ante 1bb, open 2bb, chipEV unless said; SB raise-only (the shipped grid) unless said. Grades are those of `scorePreflop` on hands the
drill really deals (`usableReport` + `dealable`). The "real play" column is my knowledge of published MTT solutions and of
real tables: no chart was downloaded, so I quote no exact reference percentages. Bot game not looked at.
Scripts: `qa/scripts/cc-critic-{lib,dump,std,3bet,jam,more,deep,icm,inv}.mts`.

**Verdict: first-in ranges are good to use. At 50-60bb, in 3-bet pots, behind a cold caller and under ICM the drill gives
Mistake / Blunder for standard plays. P-1, P-2 and P-3 should be fixed before release.**

## Critical

### P-1. Standard 3-bets and squeezes with AA-QQ / AK are graded Mistake or Blunder
The docs say these are "noted, not graded". That holds only under 0.3bb (`UNPLAYED_RAISE_BB`); the loss is often larger.
Over an open, 38 nodes at 20-60bb grade a small 3-bet with AA, KK, QQ, AKs or AKo Mistake or worse:

| Spot (small 3-bet) | Grade, loss (model's best: call) |
|---|---|
| 60bb LJ vs UTG | KK Blunder 1.24, QQ Blunder 1.12, AA Mistake 0.69, AKo 0.52, AKs 0.48 |
| 60bb UTG1 vs UTG | KK Blunder 1.34, QQ Blunder 1.08, AA 0.76, AKs 0.58 |
| 60bb SB vs UTG | QQ 0.56, AA 0.46, AKo 0.44 |
| 50bb LJ vs UTG | QQ 0.52, KK 0.42 |
| 20bb CO vs LJ; BTN vs CO | AA 0.83; AA 0.74 |
| 60bb LJ vs HJ (3-bets 1.9%, so `raisesLittle` is off) | QQ 0.71, KK 0.55 |

BB squeezes to size are worse: 57 Mistakes and 18 Blunders at 50-60bb. AA over UTG + LJ at 60bb: **Blunder 2.13, "best: all-in"
for 60bb**; at 50bb Blunder 1.44; AA over UTG + UTG1 at 50bb Blunder 2.16.
- Real player: 3-bets or squeezes these to size. Flatting AA is a mix, never the only good play. Nobody jams 60bb.
- Cause: nobody 3-bets there in the model, so the opener's answer is fitted to an empty range.
- Fix: on `vsRaise` and `vsCall`, a small raise with AA-QQ, AKs, AKo is never worse than "ổn" at any stack where the size
  exists, whatever the loss. From 40bb never name an all-in the best answer over an open plus a call; name the raise. Regression
  test over all dealt nodes: no Mistake / Blunder for these five hands.

### P-2. Facing a 3-bet, standard 4-bets with KK / QQ / AK are graded Mistake or Blunder
61 `vs3bet` nodes are dealt at 40-60bb. Nodes where **no** 4-bet (small or jam) escapes Mistake: KK 29, QQ 29, AKo 18, AKs 17, AA 7.

| Spot | Best 4-bet loses | 3-bettor's range in the model |
|---|---|---|
| 40bb UTG vs BB | AKs 1.13, AKo 1.14 (Blunder) | 1.2% |
| 40bb LJ vs BB | AKs 1.26, AKo 1.39 (Blunder) | 5.8% |
| 40bb UTG1 vs BB | KK 1.94 (Blunder) | 3.1% |
| 60bb LJ vs HJ | KK 3.60, QQ 2.33 (Blunder) | 1.9% |
| 50bb BTN vs BB | AA 1.07 (Blunder), KK 0.81 | 15.3% |
| 40bb BTN vs BB | AKs 0.69, AKo 0.63, AA 0.77 | 10.8% |

- Real player: AK and KK all-in at 40bb over a blind's 3-bet is standard; AA / KK 4-bet or call at 50-60bb is a mix worth about the same.
  QQ 4-bet at 60bb from early position is a fair error to grade; AK / KK are not.
- Fix: do not deal `vs3bet` / `vs4bet*` when the 3-bettor's range is under about 4% (`PF_NARROW_LATER` is 1%). For AA, KK, AKs, AKo
  treat small 4-bet, jam (up to 40bb) and call as equal when they beat folding.

## Major

### P-3. BB behind an open and a call folds far too much: three-way pots are undervalued
The BB pays 1bb to win 6.5bb and needs a 13% share. Model share = (EV + 1) / 7.5; equity by Monte Carlo (12,000 deals) against the model's ranges:

| Hand | 40bb vs UTG + LJ: equity / model share / grade of call | 60bb vs UTG + LJ |
|---|---|---|
| 76s | 26% / 12% / Inaccuracy 0.13 | 26% / 9% / **Mistake 0.30** |
| 98o | 23% / 5% / **Mistake 0.59** | 22% / 4% / Mistake 0.68 |
| 87o | 24% / 5% / Mistake 0.61 | 22% / 2% / Mistake 0.82 |
| K9o | 23% / 7% / Mistake 0.49 | 23% / 8% / Mistake 0.40 |

At 60bb 86s, 75s, 64s, 54s and 43s "lose" 0.28-0.41 as well. BB folds 79% at 40bb vs UTG + LJ and 54% vs CO + BTN.
- Real player: calls every suited connector and gapper at this price; 98o / 87o are normal calls or tiny errors, not Mistakes.
- Cause: `1/3 + 0.45·Σ(f − 1/2)` (§11) was checked against all-in equity only. Low heads-up shares of an out-of-position hand are
  added up twice, which leaves 98o about a fifth of its equity.
- Fix: a floor on the three-way share as a fraction of three-way equity, about 0.6 suited / 0.5 offsuit out of position, then rebuild.
  Until then treat fold and call as equal in this node when the model's call loses less than 1bb, and say so beside the buttons.

### P-4. 60bb cold calls in position are upside down: J5s and T6s call, A5s and ATo do not
| 60bb | Graded |
|---|---|
| BTN vs UTG | call A5s Mistake 0.38, 3-bet A5s Mistake 0.47, ATo call 0.30; J5s, T6s, 94s, 62s: best = call |
| CO vs UTG | call ATo 0.44, A5s 0.51, A7s 0.31: Mistake; T6s best = call |
| BTN vs LJ | fold J6s Mistake 0.32, 86s 0.32, 97s 0.54 |
| BTN vs CO | fold Q6s 0.31, J6s 0.34, 97s 0.49 |

At 40bb the order is right (BTN vs UTG: A5s call +0.38, J5s −0.34). BTN calls 28.6% against UTG at 60bb, 18.1% at 40bb.
- Real player: BTN vs UTG folds J5s, T6s, 94s, 62s without thinking and continues A5s (call or 3-bet).
- Cause: the fitted `U` (raiser out of position, caller in position) from SPR 6 to 11: A5s +0.229 → −0.069, ATo +0.212 → −0.044, while
  J5s goes +0.149 → +0.205 and T6s +0.167 → +0.244. Only one deep scenario feeds it (`cold-btn-co-60`).
- Fix: add `cold-btn-utg-60`, `cold-co-utg-50` and one LJ spot to `realize-scenarios.ts`, regularise the SPR 11 row towards SPR 6, rebuild.
  Until then: no `vsRaise` in position at 60bb in the drill, and a note in Study.

### P-5. ICM on the bubble makes callers looser, not tighter
Default bubble (151 of 1000 left), every stack equal:

| Spot | chipEV | ICM |
|---|---|---|
| BB vs BTN 40bb | fold 9.3%, call 68.9% | fold **3.5%**, call **95.4%** |
| BB vs BTN 25bb | fold 13.3% | fold 9.4% |
| BTN vs CO 25bb, cold call | 13.3% | **29.9%** (A4o+, K9o+); this solve had not converged |
| SB vs BTN 25bb, call | 4.9% | 17.0% |

In the ICM drill at 40bb, folding J2o in the BB is Mistake 0.45, A4o 0.74, J8s Blunder 1.04. Calls against all-ins do tighten
correctly (BTN vs a BB jam at 25bb: 36.8% → 16.9%).
- Real player: opens wider and jams less on the bubble (the model does both), but does not flat 30% on the button.
- Likely cause (read in §2.4, not isolated by a test): a called pot is a lottery for the pot only, stacks behind are kept, so the
  chips still to be lost after the flop have no ICM price. Part of the change is the opener's wider range (BTN 54% → 76% at 40bb).
- Fix: price the later streets (lottery over pot plus an expected share of the stack behind). Until then the ICM drill should deal only
  open and all-in nodes, and Study should say that ICM calls are too wide.

### P-6. Folding to a 3-bet on the button: one class is worth 1.3-1.8bb more than its neighbour
BTN vs BB, EV of calling: 40bb KJo **+1.63**, KTo +0.33; 50bb KJo **+2.71**, KTo +0.95, QJo +0.96. Equity differs by 3-6 points.
Folding KJo is Blunder 1.6-2.7 at 40-60bb; folding 76s at 40bb is Blunder 1.13.
- Real player: KJo is a call or a close fold, 76s at 40bb is close. Neither fold is a Blunder.
- Fix: smooth `U` between neighbouring classes (KTo / KJo / KQo) in the 3-bet-pot SPR range. Until then cap the loss for folding at
  Inaccuracy on `vs3bet` for hands outside 99+, AQ+, AJs, KQs.

### P-7. All-in named best for hands nobody jams at 40-60bb
- SB first in at 60bb, raise-only: AJo and ATo, "best: all-in" (raising ATo is Mistake 0.33). 50bb ATo and 40bb A8o too. With the default settings (SB may
  limp) the 60bb jams are gone; the raise-only presets still show them.
- BTN vs 3-bet, 40bb: A3s best = all-in, call Mistake 0.93; 60bb: AQo and 88 best = all-in.
- BB over CO + BTN at 60bb: QJs and JTs best = all-in, squeeze to size Mistake 0.34-0.36.
- Fix: from 40bb never name an all-in best while another non-fold action is within 0.5bb; grade both "ổn". Add QJs / JTs over a caller and
  88 / AQo at 50bb+ to the not-dealt rule.

### P-8. Folding trash in the BB against the BTN is a Mistake
J2o fold: 25bb 0.31, 40bb 0.43, 50bb 0.52, 60bb 0.60. J2o is worth more than J3o and J5o (60bb: +0.60, +0.46, +0.45), which cannot
be right. T2o / T3o reach Inaccuracy 0.24-0.30. BB folds 9.3% at 40bb and 5.4% at 60bb.
- Real player: J2o is a fold or an indifferent call.
- Fix: force the kicker order in the fit; no grade below Inaccuracy for folding hands with an EV of calling under 0.6bb in the BB from 25bb.

## Minor
- **P-9.** SB vs the BTN open at 15bb: folding A7o-A2o is Mistake 0.31-0.46. Right direction, too strict: the known "15bb jams a bit too much". Widen the band to 0.5bb there.
- **P-10.** 15bb AA / KK, jam graded Mistake 0.33-0.42 in 6 of the 7 in-position spots checked. Trapping is better, a jam is not a Mistake. Same rule as P-1.
- **P-11.** 60bb UTG opens 15.9% against 20.9% at 40bb and folds A7s-A2s (A5s raise loses 0.16, A4s 0.27, Inaccuracy). A5s and A4s are normal opens. Follows from P-4.
- **P-12.** Heads-up 40bb: the BB jams 23.0% over a 2bb open (A2o+, KTo, 65s). Real jams at that depth are rare. Frequencies read in Study; drill grades not checked.
- **P-13.** Default SB (limp allowed) at 60bb: raising A4o 0.58, A2o 0.61, ATo 0.30 are Mistakes against a limp. Limping is better, but a raise is a normal play: Inaccuracy at most.

## What is right
- First in: UTG 18.9 / 20.8 / 21.3 / 20.9% at 20 / 25 / 30 / 40bb, CO 35.5-40.3% at 25-40bb, BTN 41.6 / 48.2 / 54.0% (raise). No open or fold from
  UTG, LJ, CO, BTN on my must-play lists is misgraded at 15, 20, 30, 40, 50bb; at 25bb only BTN 22-33 and A2o. 9-max UTG is 2-3 points tighter, as it should be.
- Cold calls at 20-40bb: right shape, a little wide (BTN vs UTG 18% at 30-40bb). K9s / Q9s folds vs early seats are graded a bit hard (0.3-0.5).
- BB vs one open at 20-40bb; answers to a 3-bet all-in at 20-25bb; cold calls of an all-in (55+, ATs+, AJo+ at 20bb).

## Not covered
Off-grid stacks, 2.2 / 2.5bb opens, classic antes, 6 / 7-max, PKO, final-table ICM, 9-max beyond UTG (first in, and BTN / BB answers at 40bb).

## Ideas
- Show "gần ngang" as a third state beside best / mistake, with the size of the model's doubt.
- Before each grid release run `cc-critic-std.mts` and `cc-critic-3bet.mts` as a gate: zero Mistake / Blunder for a fixed list of standard plays.
- Let a non-BB seat overcall behind a caller (22-99, suited broadways on the BTN): very common in real tournaments, still missing and only noted.
