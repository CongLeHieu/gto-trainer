# realism-2: poker-critic

Scope: poker content of `git diff origin/main...HEAD -- src/lib` at 21f249f. Shipped grid 169d65aee2, 8-max, BB ante 1bb, open 2bb, chipEV, read with throwaway scripts in `/tmp/critic2/`.
Marks: **[M]** measured here; **[R]** reference in `qa/reports/realism-1/research.md`; **[K]** my own tournament knowledge, no chart in the repo to cite.
Grades: < 0.05bb Ổn, < 0.3 Hơi lệch, < 1 Sai, above Sai nặng.

## Findings

### P-1 (critical) The open tolerance is upside down: 76s is "Sai", J2s under the gun is "Ổn"
`blurredWith` tolerates by margin (0.35bb), but the model's error is largest on connected suited hands, so those fall outside the band and trash falls inside.
- [M] Raise graded **Sai**, hand dealt: HJ 25bb 76s (-0.37), 65s, 54s; CO 25bb 65s (-0.38), 54s; BTN 25bb 54s (-0.36), 64s; LJ 40bb 76s (-0.36); HJ 40bb 76s (-0.35), 65s (-0.41); CO 40bb 65s (-0.37), 54s (-0.42).
- [M] Raise graded **Ổn**, loss set to 0: UTG 25bb J2s (-0.30), T3s, 95s, Q2s; UTG 40bb J2s, T4s, Q2s. The drill does not deal these, but hand import does grade them (checked in `hhAnalysis.scorePreflop`), and the bot game uses the same `pfLosses`.
- [K] 76s and 65s from HJ/CO at 40bb are normal opens; J2s UTG never is.
- Fix: decide by hand, not by margin. If best = fold and the hand is in the seat's list, neither deal it nor charge the raise; otherwise use the model's normal grade.
  - UTG, UTG+1: QTs, Q9s, JTs, J9s, T9s, 98s, 87s, 76s
  - LJ, HJ: + Q8s, J8s, T8s, 97s, 86s, 65s
  - CO: + Q7s-Q5s, J7s, T7s, 96s, 75s, 54s
  - BTN: + Q4s-Q2s, J6s-J4s, T6s, 95s, 85s, 74s, 64s, 53s, 43s

### P-2 (critical) Deep all-in calls: `JAM_DEALT_MAX` misses two kinds and hand import ignores it
There is no entry for `vs4betJam` or `vsLimpRaise`, so both are dealt to 60bb.
- [M] BB 3-bets, BTN 4-bet jams 40bb (5.9% of his opens): folding 55 (-2.93), 66, 77, KJs (-1.70), ATs, A9s is **Sai nặng**. At 50bb folding ATs, KQs, AQo is Sai.
- [M] Needed equity at 40bb is about 41%. Against a normal jam range (TT+, AQs+, AKo, A2s-A5s) 55 has 40%, A9s 37.5%, KJs 34%; against QQ+/AK/A5s-A4s ATs has 36%, KQs 29%.
- [M] SB limps, BB raises, SB jams 50bb: folding K9s (-0.65) is Sai, KTs (-2.18) Sai nặng; at 40bb K9s and KQo are Sai nặng.
- [M] Hand import grades `vs3betJam` at any depth. BTN 40bb, where the model's BB jams 0.6%: folding KJs, ATs, 88 is Sai nặng, JTs and KQo Sai. The only warning is "EV kém tin cậy".
- Fix: add `vs4betJam: 30, vsLimpRaise: 25`. Export the limit and use it in `planSpot`: above it, return "không chấm" with the price and the hand's equity. In `scorePreflop` return no grade when `r.rare || r.narrow`.

### P-3 (major) At 25-30bb the BTN is taught to call off too wide
- [M] The model's BB jams 18.3% over a BTN open at 25bb. A reference BB jams 16.5% at **15bb** [R], and jams shrink with depth.
- [M] So BTN 25bb must call KJo (fold -0.41, Sai), K9s (-0.62), JTs (-0.59), A7s (-0.80), 55. Needed: about 44%. Against an 11.6% jam range (22-TT, A2s-AJs, KTs+, QTs+, JTs, AJo+): KJo 42.3%, K9s 42.0%, QJo 41.6%, JTs 43.7%, A7s 43.7%. All are folds or break-even; 55 (50%) is a call.
- Fix: for `vs3betJam` from 25bb, when best = call and the margin is < 1bb, do not deal the hand and do not charge a fold. This keeps 66+, ATs+, KQs, AJo+ from the BTN.

### P-4 (major) "Tốt nhất: All-in" where a strong player calls or raises small
`deepJam` needs call > fold and starts at 40bb; `DEEP_JAM_BB` = 30; neither covers `vsIso`. Still dealt [M]:
| Node | Hands with best = all-in |
|---|---|
| Open, BB 3-bets, 40bb | BTN 98s, CO T9s, HJ JTs, SB 22 (+0.62) |
| same, 50bb | SB 22 (+0.63); AA and KK from UTG+1, LJ, HJ, BTN |
| same, 30bb | SB J8s (+0.52), 33 (+0.66), A9o; BTN T9s, 44 |
| SB limps, BB raises (`vsIso`) 40-60bb | 65s, 22, J9s, T9s, 98s, QTs; T8s from 50bb |
| BB vs open, 25bb | vs LJ J9s, T9s, Q9s, 22; vs HJ + J8s, T8s, 98s; vs SB J2s, Q2s-Q4s, 43s, 53s, 63s |
| BB vs open, 25bb, big pairs | AA, KK, QQ vs CO/BTN, only 0.01-0.18bb over the small 3-bet |

AA at 50bb facing a 3-bet: calling is "Hơi lệch" and "All-in 50bb" is the answer. Calling or a small 4-bet is standard [K].
- Fix, four rules:
  1. `deepJam`: from 30bb, drop the call > fold condition, include `vsIso`, keep QQ+, AK and A2s-A5s as jam hands.
  2. `vs3bet` from 40bb with AA, KK, QQ: call costs 0, and the label is "Call hoặc all-in".
  3. `DEEP_JAM_BB` = 20, and for all-in vs a small raise a tie of 0.2bb instead of 0.05.
  4. BB vs an open at 20-30bb: when best = all-in, call beats fold and loses < 0.3bb, call costs 0. If the hand is SPECULATIVE, do not deal it.

### P-5 (major) SB first in at 20-25bb: all-in named best for A8o, A9o, AJo, KQo, AKo
- [M] All-in leads limp or raise by only 0.01-0.08bb, but limping AJo at 20bb is "Hơi lệch". SB jam frequency is 27.3% at 20bb and 14.4% at 25bb; heads-up 20bb 8.4%. Reference heads-up SB at 20bb: 1% [R].
- Fix: SB first in from 20bb, all-in is not named best when limp or raise is within 0.1bb, and that action costs 0. At 20bb 22 (+0.32) stays a jam, which is fine.

### P-6 (major) Hand import grades hands the model never brings to the node
- [M] BTN 40bb opens 76s (tolerated), BB 3-bets, he calls: **Sai nặng, -3.23bb**; 65s -3.99. The model never opens them (reach 0), so the EV is not a solution. The bot game already marks this `offRange`; hand import does not.
- Fix: in `hhAnalysis.scorePreflop`, no grade when `!reached(r, c)` or `!stableClass(r, c)`: "mô hình không open tay này nên chưa chấm được".
- The choice to grade only a BB 3-bet, and to refuse sizes more than 30% off, is right.

### P-7 (minor) Weak offsuit aces from early seats
- [M] A9o is raise-best from UTG (+0.12 at 25bb, +0.13 at 40bb), UTG+1 (+0.14, +0.17), LJ (+0.22, +0.26); folding is "Hơi lệch". `WEAK_OFFSUIT` stops at A8o. Folding A9o early at 8-max is standard [K].
- Fix: add A9o for UTG, UTG+1 and LJ.

### P-8 (minor) `freeDecision` equity can mislead
- For an unscored deep shove, the equity shown is against the push/fold range, the very range the app says nobody shoves at that depth. The real range is different, so "equity > price" reads as "you should have called". Not measured, read from the code.
- Fix: hide equity when the reason is depth or `report.rare`; keep the price.

## Is anything left empty or trivial?
[M] Dealable classes per node (all 169 reach a first decision):
| Node | 25bb | 30bb | 40bb | 50bb |
|---|---|---|---|---|
| Open UTG-BTN | 132-136 | 130-136 | 132-137 | 132-141 |
| BB vs open UTG-BTN | 127-148 | 126-145 | 128-144 | 128-145 |
| Opener vs BB 3-bet, UTG-BTN | 43-56 | 45-87 | 43-86 | 39-87 |
| SB first in | 131 | 143 | 145 | 143 |
| BB vs SB limp | 100 | 97 | 95 | 101 |

- Not trivial: exactly one action is good for 91% of dealt open hands, 79% of BB-vs-open, 79% of facing a 3-bet, 40% of SB first in. All actions good: under 1% in each (pooled over 15-60bb).
- Empty: CO and BTN facing a small 3-bet at 25bb (the model's BB almost only jams). Open shove outside the blinds is dealt only at 15bb (9 of 81 nodes). Facing a 5-bet: 4 of 12 nodes, 11-15 hands; drop that kind from Cấp 4.
- P-1 and P-3 to P-5 should remove hands, not whole nodes; I did not re-count after the proposed rules. P-2 removes nodes on purpose.

## D-13: Cấp 1 push/fold, mostly SB, always called
- [M] 70 generated spots per preset, first 3 dealable nodes each:
| Preset | SB / BTN dealt | Called, mean SB / BTN | Spots called at least 95% |
|---|---|---|---|
| GG (PKO, the default) | 43 / 28 | 99% / 100% | 93% / 96% |
| Stars (no bounty) | 17 / 39 | 45% / 51% | 0 / 0 |
| WPT (no bounty) | 26 / 30 | 49% / 54% | 0 / 0 |
- Seat: the code picks BTN or SB 50/50. 61% SB in this sample is within noise (1.8 sigma), so 6 of 8 is not evidence of a bias.
- The 100% call looks like plausible maths, not a bug: by my rough estimate (not measured) the bounty is worth about as much as the shove, so a covering BB can call any two. It is a bad first lesson, because fold equity never appears.
- **Worth fixing (major, teaching).** In `stageConfig`, `pko: level >= 2 && hasBounty(...)`, `levelDesc` at Cấp 1 says "chưa tính bounty", and bounties first appear at Cấp 2. Also draw BTN 2 : SB 1: at 15bb a real SB limps 52% [R], so shove-or-fold is less natural there.

## D-17: are the ranges too tight?
- **BTN 25bb: no.** [M] 41.8% (20bb: 41.2%) vs 42.5% at 20bb in the reference [R].
- **BB vs BTN: slightly tight when short.** [M] 15bb defends 69.4% vs 76.1% [R]. Heads-up 40bb defends 80.0% vs 80% [R]: correct.
- **BB vs UTG / UTG+1: yes, too tight as a chart.** [M] 36.7-42.4% / 38.5-45.4% at 20-60bb. BB calls 1bb to win 4.5bb (18%). The model also contradicts itself: 51.7% at 15bb, 36.7% at 20bb. No public chart for this spot is in the repo; [K] solvers defend roughly 55-65%.
- The drill is already right: with `PFD_BLUR.bbCall` the accepted defence vs UTG is 56-64%. Keep 0.2bb there.
- [M] Vs BTN the same band accepts 81-87%, including 95o, 64o, 53o, J4o. Use 0.1bb for offsuit hands vs CO/BTN.
- Fix the chart, not the drill: Preflop Study should mark tolerated hands "fold hoặc call" and say "Defend 39%, thực tế khoảng 55-65%". Longer term: recalibrate realization between 15 and 20bb (B-49).

## Checked and fine
- Shove limits 12bb (UTG-CO) and 15bb (BTN, SB) match the references: 10bb mostly all-in, 15bb EP none, BTN 19.7% [R].
- `softFold` moves one step and keeps a blunder a blunder; the players-behind note is correct.
- `BEST_TIE_BB` fixes QQ in the BB at 40bb (now a small 3-bet). The capped flat with AA in the BB is a sound compromise.
- A2s, A3s, 66, 55 near the UTG line lose < 0.1bb either way.

## Ideas
- After an ungraded all-in, a slider "he jams X% of hands" with live equity against the price.
- A resteal drill (BB/SB vs BTN 2bb at 12-20bb), once cold calls exist.
