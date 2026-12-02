# B-3 poker-critic: multiway push/fold (`src/lib/pushfoldMulti.ts`)

Scripts (run with `npx vite-node <file> [chip|icm|pko]`): `qa/scripts/pc-B3-multi.ts`, `qa/scripts/pc-B3-utg.ts`, `qa/scripts/pc-B3-field.ts`. All numbers below were measured with the shipped equity matrix and default solver options (target 0.002bb per opening seat). Every solve converged; overall exploitability was 0.002–0.010 bb per hand.

## Verified correct (no action)
- **Heads-up matches the HU solver and the published HU Nash numbers.** At 10bb with no ante the multiway solver gives SB push 58.7% / BB call 37.3%. `solvePushFold` gives 58.3% / 37.3%, and the published HU Nash chart is about 58% / 37%. At 15bb the multiway solver gives 46.2% / 28.4% and the HU solver 45.6% / 28.5%.
- **Backward induction is consistent.** The BTN result at a 9-handed 10bb table (32.6% push, BB call 23.6%) is identical to the 3-handed result, as it should be.
- **Blinds, antes and side pots are posted correctly.**
  - The blind is posted before the ante, which matches TDA rules.
  - With a BB ante, the BB's live stack is 9bb. Facing an SB shove the BB needs 8/19 = 42.1% equity, which matches the code's payoff.
  - With classic antes, every player's live stack is S − ante.
  - The uncontested excess is returned. Only two players are ever all-in, so there are no multiway side pots to model.
- **The bounty is paid only when the winner covers the loser** (`final[loser] ≤ 0`). Example: with every stack at 10bb and a BB ante, the BB (live stack 9bb) cannot bust a 10bb shover.
- **9-max 10bb chipEV numbers (push %, UTG→SB):**

| ante | UTG | UTG+1 | UTG+2 | LJ | HJ | CO | BTN | SB | BB call vs SB |
|---|---|---|---|---|---|---|---|---|---|
| none | 9.2 | 10.8 | 12.7 | 15.3 | 19.5 | 25.2 | 32.6 | 58.7 | 37.3 |
| classic 12.5% | 15.3 | 18.1 | 20.7 | 25.2 | 30.3 | 34.3 | 44.6 | 73.4 | 55.4 |
| BB ante 1bb | 15.0 | 16.7 | 19.5 | 23.5 | 29.3 | 33.6 | 43.6 | 74.1 | 56.9 |

  The UTG range at a classic ante is 33+, A7s+ (A5s mixed), ATo+, K9s+, KQo, Q9s+, J9s+, T9s. This is in line with the multiway HRC-style Nash charts I know (UTG about 13–16%, BTN about 40–45%, SB about 70–75%, BB calling about 55% vs the SB). I could not fetch an online chart to confirm the multiway numbers, so treat them as checked from memory, not exactly. Only the HU numbers were checked exactly.

## Findings

**P-1 (major): ICM field merging collapses the bubble field to one average stack, which badly changes bubble ranges.**
- Setup: Stars preset, freezeout, bubble (151 left, 150 paid, average 28bb), 9 players at 10bb.
- `realisticField(142, 28)` gives 43×10.2bb, 63×23.5bb and 36×57.1bb.
- `solverField` merges this down to a single group of 142×28bb, because the 2-group variant needs about 1.8M DP states and the budget is 524k.
- The single group removes every short stack from the field. The table's 10bb players then look like the shortest stacks in the tournament, which is exactly what drives ICM pressure on the bubble.

| field model | UTG / CO / BTN / SB push | BB call vs SB | BB call vs BTN |
|---|---|---|---|
| app (1 group 142×28bb) | 14.2 / 54.3 / 75.9 / 99.9 | 17.3 | 13.2 |
| unmerged realistic 3 groups | 16.6 / 68.4 / 92.2 / 99.9 | **9.8** | 10.4 |

The app's BB calling range is almost twice as wide as it should be (17.3% vs 9.8%), and its BTN push is 16 points too tight.

Fix: keep the short-stack tier when merging. Merge the two groups whose stacks are closest, or merge the big groups first and always keep the shortest group. If the budget still blocks that, raise it for this case: the unmerged solve finished in seconds in vite-node. Also show a "field simplified" note in the UI when groups are merged.

**P-2 (major, UX/defaults): PKO is on by default, and with uniform stacks the output becomes "everyone shoves 100%".**
- The conversion itself is correct, using the standard convention ($ per chip = non-bounty pool / chips in play).
  - bb per buy-in = playersLeft × avgStack / (field × (1 − share)) = 500×40/500 = 40bb.
  - The cash part of a 1× bounty is 0.5 × 0.5 = 0.25 buy-in = **10bb**.
  - That is half of a starting stack expressed in current bb (chips are conserved: 500×40/1000 = 20bb). This matches the usual "a starting bounty ≈ one starting stack, half of it paid in cash" rule. `startingStackBb` is correctly not used directly, because blinds have grown since level 1.
- Measured results:
  - 8 players at 10bb, GG mid stage: every seat shoves 100%. The BB calls 78.6% (75.9% vs the SB) and the SB calls 100%.
  - Early stage gives the same result with an absurd 40bb bounty.
  - ICM mode gives the same result (BTN 99.6%).
- This output is consistent with the model. With callers calling about 75–100% and +10bb bounty on a 10bb stack, even 72o has a positive shove EV. The input is what's unrealistic: every player at the table has 10bb, all of them cover each other, and the bounty is about 100% of the effective stack.
- The realistic shorty spot gives sensible PKO behaviour (BTN at 10bb, everyone else at 40bb, GG mid):
  - BTN push 64.2% with PKO vs 43.6% without.
  - BB and SB call 100% vs the BTN's shove with PKO, vs 34.8% / 32.2% without.
  - So covering players call any two against a short stack whose bounty is worth about its whole stack. That matches what published PKO solver work shows.
- **Recommendation: PKO default OFF in uniform-stack mode.**
  - Default it ON only when stacks come from the settings, so cover relations are real.
  - Always show "Bounty ≈ X bb (= Y% stack hiệu dụng)" next to the toggle.
  - Warn when the bounty cash is ≥ 50% of the effective stack.

**P-3 (minor): PKO bounty value is understated in two ways.** Both push ranges further toward "wider".
- (a) The `toHead` half of a won bounty is valued at 0. Solver tools usually credit part of it, for example by deriving the future value of your own bounty. Suggested fix: count it at a factor (default about 0.5–0.75).
- (b) Each seat defaults to 1× bounty. At mid stage the average head left in a PKO is larger than the starting bounty (progressive growth), so 1× understates the bounty.
- Document both in the UI note.

**P-4 (minor): Bias from allowing only one caller.** I did not measure it, because the code has no overcall model to compare against. The direction is clear: early callers ignore players behind who would overcall, so cold-call ranges are slightly too wide, and shovers never face 3-way pots, so early-position shoves are slightly too wide. Late callers are unaffected (the BB acts last). The effect should be small at 9-max 10bb, where overcall ranges are only about the top 3%, but the UI should say "1 người call (đơn giản hoá)". Possible fix: allow one overcall by the BB with a fixed premium range as a sanity check.

**P-5 (minor): ICM direction on the bubble is right.** This answers the question asked.
- Compared with chipEV (BB ante 1bb, 9×10bb), bubble ICM tightens calls: BB vs SB 56.9% → 17.3%, BB vs BTN 37.2% → 13.2%.
- It widens late shoves: BTN 43.6% → 75.9%, SB 74.1% → 99.9%. UTG is about the same (15.0% → 14.2%).
- Wider shoves are correct here. Everyone at the table is equally short, so a caller risks busting just like the shover, and callers tighten more than the shover's own risk premium grows. That raises fold equity, especially in late position.
- Mid stage (500 left) is almost chipEV (SB 74.3%, BB call 54.3%), which is expected far from the money.
- FT bubble and final table are in between (SB about 85%).
- The magnitude is affected by P-1.

## Ideas
- Add a "hero stack vs table" preset (hero short, others at the average stack) as the default for PKO and ICM. Uniform stacks rarely happen and they hide cover effects.
- Show a table of bounty / effective stack and the "required equity to call" with and without the bounty, per seat.
- Add a trainer drill on the multiway push/fold result (position + hand → shove/fold, scored by EV loss in bb). The EV loss is already computable from `evPush`/`foldK`.
- Show the EV difference (bb) between push and fold for each hand in the grid, so mixed and borderline hands can be read.
