# Poker-critic: B-58 "Bàn của tôi" package (B-58, B-60, B-61, B-65a)

- **Worktree:** `/home/user/wt-B-58`, branch `feat/B-58-my-table`, at 434964a. Nothing outside `qa/` was edited.
- **Scripts** (`npx vite-node qa/scripts/<name>`). Unless noted otherwise, all use the shipped matrix and `STUDY_SOLVE`.
  - `pc-B58-table.mts [u1|nob|mid]`: plans the U-1 table across all 8 button rotations and solves each one. For every node it reports play %, AA, degenerate / premium / rare / forced, reach, whether `ownAvg` applies, and the worst loss. It also solves the AC-4 deep-BTN fixture. Runs in 6 s.
  - `pc-B58-unit.mts [n] [maxBb]`: grades 21 random bubble / ITM / FT ICM drill spots (GG MTT) with the shipped scoring and again with the old marginal unit, then compares. Runs in 53 s.
  - `pc-B58-unit-table.mts [stacks] [heroSeat]`: the same comparison on the U-1 table (MTT FT, ICM), all rotations.
  - `pc-B58-sat.mts [n]`: adapted from `pc-dog-sat.mts`. Part 1 is pure: 3,000 `generateDrillSpot` draws giving players left, buckets and hero stacks. Part 2 solves 30 scenario spots, picks the node with `skipDegenerate` and reports AA, premium-node status, "% ghế", the bounded unit, and the PC example. Runs in 115 s.
  - `pc-B58-sat-safe.mts [medium] [tiny]`: solves only safe-bucket designated call nodes and records how often AA folds. Runs in 70 s.
  - `pc-B58-sat-fix.mts [n]`: a prototype of the fix proposed in P-1. Runs in 25 s.
  - `pc-B58-prem.mts [n]`: premium dealing outside satellites (GG MTT bubble / ITM / FT, ICM, 12 spots each). Runs in 94 s.
  - `pc-B58-pko.mts`: adapted from `pc-dog-pko.mts`. Covers uniform PKO being off, default units by stage, the ratio line, and the mixed table.
  - `pc-B58-explain.mts`: checks the B-65(a) verdict against equity vs break-even on every class of every U-1 call node (ICM and chipEV).

## Sign-off (spec "Poker-critic sign-off points")

| # | Point | Result |
|---|---|---|
| 1 | Node validity on U-1 and rotations; BTN / SB deep-hero exception | **Pass** (minor note in P-6) |
| 2 | Degenerate rule; no kept node is a non-decision | **Pass** |
| 3 | Satellite scenarios | **Fail on the main lesson** (P-1). Shares, gradient, tiny-shover AA call and safe steals pass. |
| 4 | Bounded unit: PC example, worst trash call, 0.3 threshold side effect | PC example **pass**. Cap **pass**. Threshold **fail** (P-2). |
| 5 | Premium dealing frequency and the Cấp 2 gate | **Fail** (P-3) |
| 6 | PKO defaults, ratio line, uniform PKO gone | **Pass**, with minor P-4 and P-5 |
| 7 | B-65(a) tie wording | **Pass** |
| 8 | Copy honesty (static stacks, deep seats, chipEV at mid) | **Pass**, with minor P-7 |

**Recommendation:** fix P-2 (critical, grading) before merge. P-1 and P-3 change the content of the satellite lesson. They should either land in this package or the B-60 user story should be re-worded; do not ship it while it promises "fold AA" spots. P-4 to P-7 are polish.

---

## P-1 (major): the satellite "safe seat" scenario almost never produces the fold-AA lesson

**Evidence:**
- `pc-B58-sat.mts 30`: across 24 drilled call nodes, AA folds in **1** of them (an 11bb LJ, which is not a safe stack). AA calls in the other 23. By comparison, the dogfood run on main (everything capped at 20bb) had 10 of 18.
- `pc-B58-sat-safe.mts`: designated safe-bucket call nodes.
  - Medium shover: AA folds in **1 of 10**, and that one was hero 38.5bb vs a 20bb shover.
  - Tiny shover: AA calls in 6 of 6, which is correct.
  - Typical medium spot: hero 54 to 79bb vs a 14 to 18.5bb shover. Calling AA here is right: after a loss the hero still has 35 to 64bb. The node calls only 0.5 to 2% (AA, sometimes KK), and a wrong AA answer costs 0.01 to 0.13% of a seat, which grades "Correct".

**Cause:**
- The spec puts the safe hero at 1.3 to 3·A (36 to 80bb) and the medium shover at 0.5·A to 20bb, so the shover is at most about 0.55× the hero and usually about 0.3×.
- The AA fold needs a shove that can cripple the hero: roughly, shover ≥ 0.5 to 0.6 × hero. With the 20bb shover cap, that only happens when the hero is ≤ about 36bb.
- My dogfood recommendation said "medium = 0.4 to 1 × hero". The spec dropped the "× hero" part.

The ICM model itself is right. The scenario is what fails.

**Fix** (measured with `pc-B58-sat-fix.mts`: AA folds in **10 of 12**, with AA − fold between −0.02 and −0.30 table-bb):
- Split the safe bucket by node.
  - **Safe vs medium shover:** hero 1.0 to 1.3·A (28 to 36bb at A = 28), shover 0.55 to 0.75 × hero (≤ 20bb), and at least 2 stacks ≤ 0.35·A at the table. The hero is "safe" because of their rank above the short stacks, not because of absolute size.
  - **Safe vs tiny shover, and steals:** keep 1.3 to 3·A.
- Add a regression test: over 10 solved "safe-medium" spots (fixture seed), AA calls at most 30% of the time.

## P-2 (critical): the 0.3 own-average threshold fires for short stacks at a final table and changes grades by about 3×

**Evidence** (`pc-B58-unit-table.mts`, U-1 stacks, MTT FT, ICM, hero seat 4 = 8bb):
- Across the rotations, `heroChipValue / ownAvg` sits at **0.299 to 0.301**, so the unit flips between turns. It can also flip between classes of the same node, because `ownAvg` uses `evFold[h]`.
- When it flips, 130 to 133 of 169 classes change grade. Over all turns, **600 of 3,211** class grades differ from the marginal unit. Examples:
  - UTG open: folding AKs is **1.71bb Blunder** with the marginal unit and **0.51bb Mistake** with the shipped unit.
  - HJ call vs UTG+1: AKs goes from 1.95bb Blunder to 0.59bb Mistake.
  - `pc-B58-table.mts`: the worst loss at an open node is about 1.1bb in the flipped turns, against 3.8 to 4.1bb in the other turns, for the same 8bb stack.
- The FT chip leader (60bb, hero seat 5) has a ratio of **0.34**, so it is *never* bounded. The rule therefore hits the short stack, which is the opposite of the "near-locked stack" it was meant for.
- Random drill spots (`pc-B58-unit.mts`, 21 bubble / ITM / FT spots at 5 to 15bb) show 0 of 3,549 grade changes, but FT ratios sit at 0.38 to 0.43, close to the threshold.

**Cause:**
- `ownAvg = EV(fold) / stack` counts the min-cash the hero has already banked. In the money that is 35 to 53% of EV(fold) (`floorShareOfEvFold` in `pc-B58-unit.mts`).
- A short stack has a high average $ per chip because of that floor, not because extra chips are worthless.
- In a satellite bubble the floor is 0, so B-60 itself is unaffected.

**Fix:**
- Measure the at-risk average: `ownAvg = (EV(fold)[h] − floor) / stack`, where `floor` is the payout for finishing last among the players left (0 before the money).
  - With that, the U-1 short stack's ratio is 0.80 to 1.07 and the chip leader's is 0.47, so neither is bounded (measured, `hc/ownFloorFree` column).
- Decide the gate once per node, not per class: use the node's EV(fold), or its combo-weighted mean.
- Alternatively, restrict the bounded unit to `sat` spots. That is the only place it was measured to be needed.
- Regression test: U-1 FT (MTT, ICM), hero 8bb, all rotations. Grades must equal the marginal-unit grades.

## P-3 (major): premium dealing outside satellites deals clear calls and counts them as hard decisions

**Evidence** (`pc-B58-prem.mts`, GG MTT, ICM, random drill, first 3 kept nodes per spot):
- **Bubble:** **26%** of drilled nodes are premium nodes (play ≤ 5%). At every one of them, **every PREMIUM class calls 100%**: the call range *is* AA to TT and AK. For example, an SB vs UTG call has AA +7.0, KK +4.6, QQ +3.0 and JJ +1.8bb.
- Of those premium combos, 52% are clear (|Δ| ≥ 1bb) and only 48% were already hard.
- **ITM:** 0% of nodes are premium nodes. **FT:** 6%, and 86% of their premium combos are clear.
- What this does at those nodes:
  - half the deals are premium hands and all of them are calls, so "a premium hand means call" is a free pattern;
  - each premium deal is flagged `hard = true`, so it enters the Cấp 2 to 4 hard-hand gate window. This inflates the gate with easy answers;
  - none of it is the fold-premium lesson the rule exists for.
- In satellite premium nodes, the share of premium hands dealt is **64.5%** at hardShare 0.6. That figure includes premiums that the normal hard dealing already deals near the AA/KK boundary.

**Fix:**
- Deal premiums only where the lesson exists: `premiumNode` should also require at least one PREMIUM class with freq ≤ 0.5 (a folded premium). Optionally deal from the PREMIUM classes with weight toward the folded ones, while still including AA when it calls, as the contrast.
- Set `hard = hardClasses(r).includes(cls)` for premium deals instead of forcing `true`. Alternatively, keep `prem` deals out of the level window.

## P-4 (minor): the bounty units are shown unrounded in the drill seat strip

When a table-mode PKO game has no per-seat bounties, its units are `defaultBountyUnits` with no rounding. For example, FT gives 11.180339887498949 (`pc-B58-pko.mts`).

`DrillRun.tsx:414` renders `bounty {bounties[pos]}×` raw, so a seat reads "bounty 11.180339887498949×". The plan preview already uses `fmtBb`.

**Fix:** format the value with `fmtBb` (or 2 decimals) in `SpotView`, or round the default units to 0.01 in `gameFromSettings`.

## P-5 (minor): the ratio warning misses the mixed-stack table that motivated it

**Measured** (`pc-B58-pko.mts`):

| Check | Result |
|---|---|
| Default units: mid / bubble / ITM / FT / KO | 1.414 / 2.573 / 2.975 / 11.18 / 1.000, all correct |
| Uniform PKO | off (`effectiveChoice` → `pko: false`, `game.bounty` undefined) |
| All 20bb per-seat stacks | 21.21bb, ratio 1.06×, warning shown |
| Dogfood mixed table (12, 35, 22, 60, 9, 40, 18, 28) at mid, default 1.41× | 0.76× "stack TB ở bàn", **no warning** |

On that mixed table, ICM shoves still range from 43 to 100%, and the 9bb and 12bb seats face a bounty worth 2.4× and 1.8× their stack. The ratio against the mean stack hides the short stacks, which are exactly where bounties dominate.

**Fix** (Push/Fold): also show the ratio against the shortest covered stack, e.g. "≈ 2.4× stack ngắn nhất (9bb)". Warn when that ratio is > 1, or keep the mean ratio but warn above 0.5.

Separately, `fmtBb` prints "21.21 bb"; the spec example has "21.2".

## P-6 (minor): call nodes vs UTG–CO shovers the open rule would not let shove

**Example:** on U-1 turn 0, the plan drills "call vs UTG+1 (19bb)" and "call vs HJ (15bb)". `pushFoldSkip` would exclude both seats' own open-shoves as `openDepth` (effective stack > 12bb at UTG–CO).

So the hero trains against a Nash jam range (UTG+1 19bb, node reach 8.6%) that a real 19bb UTG+1 mostly min-raises. This follows my own dogfood rule ("opener ≤ 20bb"), so it is acceptable as specified.

**Suggestion:** label it in the plan preview ("đối thủ shove 15–20bb từ vị trí đầu: range Nash, thực tế hay min-raise"). Alternatively, apply `openShoveOk` to the shover of call nodes when B-48 brings raise/fold trees.

**AC-4 deep-BTN exception:** accepted. 45bb BTN vs 12 / 8 blinds:

| Model | BTN shoves | SB calls | BB calls |
|---|---|---|---|
| chipEV | 41.7% | 29.1% | 44.5% |
| ICM | 63.5% | 11.4% | 35.4% |

These are sane 12bb-effective jam / call ranges.

## P-7 (minor): Vietnamese copy

- The plan preview says "không drill node shove của ghế này", which is English-heavy. Suggested: "không luyện tình huống ghế này shove".
- The satellite feedback reads "mất ≈ 6.2% một ghế (≈ 2.00bb theo giá trị chip trung bình của bạn)" and "Bạn có ≈ 87.2% một ghế nếu fold; call ≈ 81.0%." Both are clear and correct for an equal-seat satellite.
- The honest notes are present:
  - "Stack không đổi giữa các ván";
  - deep seats "mô hình push/fold, xấp xỉ";
  - "chipEV ở đầu / giữa giải (ICM giữa giải sẽ xét sau)";
  - "bounty TB … (ước lượng theo số người còn lại)".
- The PKO texts in Push/Fold and Study and the "Giả định" bullets now match the model (stage mean bounty, uniform stacks → no bounty).

---

## Verified correct (no action needed)

- **U-1 plan:**
  - Turn 0: hero BB 8bb; calls vs UTG+1 19, HJ 15, BTN 12; seats 5, 7, 1, 3 skipped as `deep`; stacks `[60, 19, 33, 15, 45, 12, 28, 8]`; units `[5, 1.5, 2, 1, 3, 1, 2, 1]`; ICM; 8 payouts.
  - Turn 1: open SB plus calls vs s6, s8, s2.
  - Turn 2: open BTN plus calls vs s8, s2.
  - Turns 3 to 7: valid and non-degenerate.
  - All 19 nodes are kept, with play shares from 3.8 to 54.2%. ICM solves take 0.4 to 0.7 s.
- **Degenerate rule:** 12 degenerate candidates were skipped across 30 satellite spots. No kept node in the satellite or table runs is a non-decision.
- **Satellite players left:** 11 / 12 / 13 = 48.9% / 24.5% / 26.6%.
- **Satellite buckets:** safe 33%, average 36%, short 31%. Hero > 20bb in 68% of spots; hero > A in 51%; hero p10 / p50 / p90 = 7 / 29 / 67.5bb.
- **Tiny-shover AA call:** 6 of 6 spots.
- **Safe steals:** BTN 43bb shoves 77.5%, 54bb shoves 51%, 30bb shoves 29%.
- **Bounded unit:**
  - PC example: 11.7% of a seat, 2.06bb, Blunder.
  - The worst loss divided by the hero's stack is at most 0.64 over 30 spots; the largest is 8.26bb on a 25.5bb hero, against tens of bb before.
- **B-65(a):** 0 contradictions between the verdict and equity vs break-even across 2 × 2,028 call-node classes; 16 (ICM) and 43 (chipEV) are in the tie band. The tests cover the three spec cases. The dogfood 55-vs-UTG spot itself is not in the repo, so that exact spot was not re-run.
- **PKO conversion at FT:** 1× = 0.18bb and the mean is ≈ 2bb, about 0.07× the average stack. This is consistent: at a final table the bounties are small next to the ICM pool.

## Ideas

1. Once P-1 is fixed, use the satellite seat-equity line as the AA-fold explanation, for example: "fold giữ 97% ghế; call AA: thắng → 100%, thua → 70%".
2. Show the hero's chip-value regime in feedback. In FT spots, add "chip của bạn đáng ≈ 0.66× chip TB (ICM)", so students see why a short stack's AKs fold is costly.
3. Add a table-mode toggle that redraws the off-table field. Today only the button moves.
