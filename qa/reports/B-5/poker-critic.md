# Poker-critic — round B-5 (Study tab: `src/lib/study.ts`, `evs` in `pushfoldMulti.ts`)

Scripts (run with `npx vite-node <file>` from the worktree):
`qa/scripts/pc-B5-study-hu.ts`, `pc-B5-study-icm.ts`, `pc-B5-study-mtt.ts`, `pc-B5-study-consistency.ts`, `pc-B5-study-mixed.ts`, `pc-B5-study-pko.ts`.

## Verdict

The core numbers are right. I recomputed them independently and they match to 1e-3 or better:
- **chipEV EVs.** HU 10bb SB shove: AA 12.976, K2o 9.622, 72o 9.011. Recomputing `(1−a)·11 + a·20·eq` against the BB call range gives the same numbers. EV(fold) is 9.5. BB EV(call) = 20·eq, for example A2o 9.982 vs 9.982.
- **ICM EVs.** On an SNG bubble (4 left, 50/30/20; BTN 12, SB 8, BB 20, BB ante 1, one 15bb player in the field) I built the final stacks by hand (win 32.5, lose 7, tie 19.75, fold 18) and ran them through `icm()`. EV(call) for AA, AJo, A8o, KQo, 88, 55 and KTs matches `evs` to 5 decimals.
- **Card removal.** Study equity vs a range matches Monte Carlo (`calcEquity`, 300k samples): AA 85.74 vs 85.79, K2o 36.02 vs 36.15, 72o 29.34 vs 29.36.
- **Conditioned opener range.** The range after intermediate folds is applied, using the solver's own formula. 3-handed: K9o 47.22% vs 47.43% against the raw range. 9-max UTG→BB: AA keeps 60% of its weight after the folds, A5s 54%.
- **P(called) and open-node equity.** Both are consistent with the solver.

What a student actually sees has four problems, in order of weight. "Mixed" hands are mostly convergence noise. Unreachable call nodes show an empty table. The bubble factor / risk premium box is easy to misread. "≈ bb" in ICM mode uses a table-average chip value that can be off by 3× for the hero.

It is credible as an MTT push/fold study tool once P-1 and P-2 are fixed.

## Findings

### P-1 (major): mixed frequencies at the default target are mostly solver noise, and the tool presents them as strategy
Evidence (`pc-B5-study-consistency.ts`, `pc-B5-study-mixed.ts`):
- **Clearly +EV hands shown as mixes.** At the default target of 0.002bb, clearly profitable hands come out as mixed strategies:
  - HU 10bb BB: Q7s calls 94% with +0.154bb.
  - HU 10bb SB: 95s shoves 95% with +0.075bb, and T4s 75% with +0.026bb.
  - 9-max 10bb BB vs BTN: Q7s 89% with +0.106bb.
  - Stars bubble, ICM, BB vs BTN: A7o 96% with +0.11bb-eq.
- **Too many mixed classes.** `rangeSummary` reports these counts:

  | Spot | Mixed classes at 0.002bb | Mixed classes at 0.0002bb |
  |---|---|---|
  | HU 10bb SB | 34 | 15 |
  | 9-max BB vs BTN | 25 | 3 |
  | 9-max UTG | 18 | 6 |

  A push/fold equilibrium is almost pure, with about one indifferent class per decision.
- **Range % barely moves.** Tightening the target changes it by less than 0.5pp (58.7 vs 58.3). The overall result is right; the per-hand frequencies are what is noisy.
- **Cost of tightening.** 9-max 10bb: 590 → 1371 ms for UTG, 426 → 1540 ms for BB vs BTN. HU is unchanged (about 70 ms).

The tool's whole point is per-hand study, and it says "T4s: shove 75%, +0.03bb". A student will learn fake mixing, and the "mixed" counter in the summary misleads.

Fix (either one):
- Solve Study spots at a tighter target, e.g. `target: 0.0002`, or adaptively for nodes with small reach.
- Or display a purified strategy: action = sign(diff), with |diff| < about 0.05bb (ICM: bb-eq) labelled "gần như hoà EV / indifferent" instead of a percentage. Count "mixed" in `rangeSummary` from that band, not from `freq`.

Add a test that no class with |diff| > 0.05bb is shown as mixed.

### P-2 (major): call nodes that the equilibrium never reaches show a full strategy, "—" equity everywhere and a misleading villain range
Evidence (`pc-B5-study-consistency.ts`): gg PKO, mid stage, seat stacks `15/20/10/25/18/12/30/8` (action order). The BB (8bb) faces the BTN (12bb) shove after the SB (30bb) folds.
- The SB covers the BTN and calls 100% with the bounty, so `reach = 0`.
- The report still shows a BB call range of 85.5%, with EVs such as AA EV(call) 13.24 vs fold 6.0.
- All 169 equities are NaN.
- The villain range shown is the BTN's full shove range, but the actual node range is empty.

Cause:
- `studyReport` conditions on `res.call`, which `round3` has rounded to 1.000. The solver uses the unrounded value (about 0.9999), so its EVs are computed against a range of almost zero mass.
- `villainRange` is always the raw `res.push[k]`.

The same pattern appears in uniform-20bb PKO spots, where everyone before the BTN shoves 100%. There, though, the open nodes are still meaningful, because each opener sub-game is solved conditionally.

Fix:
- Compute the call-node range and equity from unrounded solver data. For example, export `pr[h]` per responder in `evs`.
- Show the conditioned (after-folds) opener range, not `res.push[k]`.
- When the call-node reach is below about 0.1%, show a warning: "Tình huống gần như không xảy ra ở cân bằng (người giữa luôn call) — chiến lược ở đây không có ý nghĩa thực tế". Alternatively, compute a best response against the opener's unconditioned range.

### P-3 (major for the ICM lesson): bubble factor / risk premium are shown as "50% + RP" with no dead money, and the node's real break-even equity is never shown
Evidence (`pc-B5-study-icm.ts`), SNG bubble, BB 20 vs BTN 12 shove:
- The panel shows BF 1.44 and RP +9.0%, which reads as "need 59%".
- The actual break-even equity at this node is 43.1% in chipEV and **53.6% in ICM**.
- The BF-implied break-even with the real pot is 52.2%.

So the *shift* (+10.5pp) roughly matches the RP, but the absolute number a student takes away (59%) is wrong for every spot with blinds and antes in the pot. The ICM-vs-chipEV lesson a coach actually teaches is "you need X% instead of Y% here."

Fix: per call node, show the break-even equity in chipEV and ICM, plus the hand's equity vs the range. The tool already has these:
- chipEV break-even = (fold − lose)/(win − lose) on the stacks.
- ICM break-even uses the same formula on `P.kw/jw/tw` utilities exported with `evs`.

Keep BF/RP as secondary information.

### P-4 (minor): the ICM "≈ bb" conversion uses the table-average chip value, not the hero's
`diffBb = Δ$EV / chipValue`, with chipValue = Σ table $EV / Σ table chips. Measured on the SNG bubble:
- Table average: 1.82e-2 pool/bb.
- BB (20bb, chip leader): marginal value 5.43e-3/bb, **3.35× lower**.
- SB (8bb): 1.38e-2/bb.

So "A8o call: −0.0016 pool (≈ −0.09bb)" is about −0.30bb of the BB's own chips. In the chipEV ↔ ICM comparison, part of the difference ("+5.21bb → ≈ +2.42bb" for AQo on the stars bubble) comes from this unit choice rather than from ICM.

Fix: label it "bb theo giá trị chip trung bình ở bàn" and consider adding the hero's marginal-chip conversion, Δ$EV / (∂$EV_hero/∂chip). Either way, compare chipEV and ICM by decision (call/fold) and break-even equity, not by bb magnitude.

### P-5 (minor): "borderline" hands are listed even when nothing is close to the line, and noise dominates their order
- **Nothing close to the line.** PKO SB open (100% shove), the "Tay sát ngưỡng" list is 72o +2.65bb, 32o +2.68bb, and so on. These are not borderline.
- **Noise sets the order.** HU 10bb SB: the top entry is 43s +0.001bb at f=0.97, then T7o −0.003 at f=0.33. Below about 0.03bb the order is set by convergence noise (see P-1).

Fix: only list hands with |diff| ≤ a threshold (e.g. 0.25bb or 0.1 buy-in-scaled), and say "không có tay nào sát ngưỡng" otherwise. With P-1 fixed, the order becomes meaningful.

### P-6 (minor): the villain range at an open node is the BB's call range only
`villainRange` at an open node = `callRange(n − 1)`. For a UTG or CO shove the relevant callers also include the BTN and SB. The P(called) and equity columns already account for every responder, so the numbers are fine; only the grid is partial.

Fix: offer a selector by responder, or label it explicitly as "BB call (nếu mọi người khác fold)".

### P-7 (minor, settings, affects PKO study): bounties default to 1× starting at every stage
The bounty value itself is right. gg mid stage (500/1000 left, avg 40bb): 1 buy-in = 40bb, and a 1× bounty = (0.25 cash + 0.5·0.25 to-head) buy-in = 15bb.

But with half the field gone, the average bounty is about 2× starting. With `bounties` unset, every seat is 1×, which understates bounty effects in mid/late-stage PKO study. Separately, with 20bb uniform stacks a 15bb bounty makes UTG–CO shove 100% (measured), so later nodes are reached 0% of the time (see P-2).

Fix: default bounty units to the stage's average (fieldSize/playersLeft × start × progressive share). At minimum, mention it in the "Ảnh hưởng của bounty" text.

## Checked and correct (no action)
- **EV(fold).** HU SB −0.5bb; BB −1 − ante; BTN 10.0 with a BB ante. EV(fold) at an open node is hand-independent, which is the standard push/fold simplification and documented.
- **P(called).** Sequential responders with card removal against the hero only, the same as the solver. HU AA 32.1%, 72o 38.8%.
- **PKO ICM units.** The pool share excludes bounties, and the buy-in conversion round-trips (`buyIn = 1/poolBuyIns`). The EV display "% pool = buy-in" is consistent.
- **chipEV ↔ ICM direction on bubbles.**

  | Spot | chipEV | ICM |
  |---|---|---|
  | SNG bubble, SB call vs BTN | 36.6% | 9.8% |
  | SNG bubble, BB call vs BTN | 33.2% | 11.1% |
  | SNG bubble, SB open | 76.2% | 59.2% |
  | Stars 1000-runner bubble (151 left), BB 22 call vs BTN 14 | 29.2% | 16.4% |
  | Stars 1000-runner bubble, SB 9 open vs BB 22 (BF 2.15) | 74.1% | 34.4% |

  These are the right lessons, and the magnitudes are plausible.
- **Bounty direction.** Covering players widen (BB 15 covers BTN 12, K9o call +0.92 → +12.06bb). Covered players widen less (BB 8: 45.9% → 84.6%).

## Ideas
1. **"Quiz this spot" mode.** Deal hands from the node's reach distribution and score by EV loss (bb / buy-ins) against `evs` rather than by frequency match. This fits P-1: score by the regret of the chosen action.
2. **Break-even equity panel** (P-3): pot odds in chipEV, ICM requirement, hand equity, and a "call if equity ≥ X%" rule of thumb per node.
3. **Stack-depth slider with per-hand EV curves** (diff vs stack 5–20bb), the classic way to learn push/fold thresholds and compare with Nash charts.
4. **Exploit toggle.** Villain calls X% tighter or wider (non-Nash), plus a best response for the hero. In practice MTT fields under-call bubbles, which is where the money is.
5. **Hero-chip "$ per chip" readout and an "ICM tax" per decision**: chipEV diff minus ICM diff in the hero's own chip units.
6. **Export a node** (stacks, payouts, ranges) as an HRC/ICMIZER-compatible text, so students can cross-check.
