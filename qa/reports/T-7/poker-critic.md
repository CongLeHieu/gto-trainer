# T-7 poker-critic: tournament run mode ("Chơi cả giải")

Scope: `src/lib/tourneyRun.ts`, `docs/TRAINER.md` §7, copy in `src/components/TourneyRun.tsx`.
Scripts (read-only, run with `npx vite-node`):
- `qa/scripts/t7-run-sim.ts <fieldSize> <runs> <start> <avgBb>`: plays whole runs with the real chipEV solver
  (`solveMultiPushFold`, evs, 300 iterations; the hero plays the solver's frequency with his own draw). It measures busts
  per hand at the hero's table against `bustRate()`, the average-stack path, and how many hero nodes are asked or auto-played.
- `qa/scripts/t7-edge.ts`: a tiny stack with classic antes, and blind rotation after a bust.

Sample: 11 runs, 504 hands, 440 hero nodes. Setup: GG preset as freezeout, 8-max, BB ante 1bb, fields 200 / 1000,
starts mid and nearBubble, avg 10 / 15 / 20bb.

## Verified correct
- **Positions.** Heads-up: the button is the SB and acts first; BB last. 3-handed: BTN, SB, BB. The solver game's stacks
  match the table in action order (`buttonSeatFor` makes the seat order the identity). Open loop stops before the BB. A
  forced caller (all-in on his blind) is never asked.
- **Chips.** `chips.ts` accounting (posts with the blind before the BB ante, steal, showdown, tie). Chips are conserved
  (the existing test plus my runs). One exception is P-5.
- **Bust places.** When two players bust in one hand, the one with the smaller stack at the start of the hand gets the
  lower place. Players busting at the hero's table take the lowest places before that hand's busts elsewhere.
- **Payouts.** Prize = payouts[place−1] × pool. For PKO the pool is `entries × (1 − bountyShare)`, so a PKO is played as
  a freezeout of the non-bounty pool, as documented. A satellite stops once every remaining player has a seat.
- **Blinds.** ×1.25 per level, level-up every 20 / 12 / 6 hero-table hands. Antes stay proportional to the BB.
- **EV model.** The auto switch `left ≤ 1.5 × paid` matches the UI text (`floor(1.5·paid)`). ICM uses the payout slice
  to players left and the realistic field at the field's average. Scoring is `scoreDecision` with `icmFloor`, and
  buy-ins = share × pool.
- **Villains.** One uniform draw per seat is enough, because each seat acts at most once in a one-caller tree. Resolved
  hands can be replayed exactly from the seed.

## Findings

### P-1 (major): the field bust model is 3.5–5× slower than the push/fold game played at the hero's table
The field loses players at `1.2 / A` per other table and hand. But the hero's own table, playing the model's
equilibrium, busts players far faster (measured, busts per hand, 8-handed unless noted):

| avg stack A | hero table (solver) | field model `bustRate(A)` |
|---|---|---|
| 10bb | 0.396 (53 hands) | 0.109 |
| 15bb | 0.282–0.296 (110 hands) | 0.073–0.074 |
| 20bb | 0.121–0.279 (98 hands) | 0.058–0.064 |
| 20bb, 7-handed | 0.250 | 0.062 |

The other tables are supposed to play the same game, so the model is inconsistent with itself:
- The hero's table empties and refills from the field about 4× faster than any other table.
- "Players left" falls too slowly compared with the hero's hand count and blind level, so the progression is an artifact
  of the model (for example 100 → 7 left took 160 hands in one run, 33 → 4 took 100 in another).

**Fix.** Calibrate the rate on the solver's own game. Fitting the table above gives roughly `BUST_K ≈ 4–4.5`, with a
mild table-size factor. Better: derive the rate per hand from the solved hand itself, as P(showdown) × P(the shorter
stack loses), summed over shover/caller pairs. This can be computed from the `push`/`call` arrays already in
`RunSolution`. Use that probability per other table (Bernoulli, not Poisson; see P-5). Whatever stays approximate should
be stated in the model notes.

### P-2 (major): most of the run is played by the model, not the student
Across the 440 hero nodes, only **78 were asked (18%)**. Measured breakdown:
- **avg 20bb, field 1000:** 5 of 42 nodes asked. Auto: 19 "stack > 20bb", 13 "open UTG–CO > 12bb", 5 auto-fold.
- **nearBubble, 15bb, field 200:** 25 of 193 nodes asked. Auto: 109 "stack > 20bb", 43 "open > 12bb", 16 auto-fold.
- **mid, 15bb:** 29 of 163 nodes asked.

Why it happens:
- **Stacks drift out of push/fold range.** The average stack drifts upward: A went 15 → 24 → 36bb by 7 left in one
  run, and 16.5 → 40bb by 4 left in another.
- **Deep stacks still jam.** Once someone doubles, the model jams 25–55bb stacks by push/fold frequencies. In 41% of
  hands (90 of 219) a villain with more than 20bb shoved.
- **Outcome comes from unscored hands.** The finishing place is mostly decided by unscored, unrealistic deep jams, and
  the hero practices few spots.

**Fix (pick one or more):**
- (a) Keep the run inside push/fold: set each level's BB so the average stays at or below a target (for example
  `bb = max(bb·1.25, total/left/targetAvg)`, target 12–15bb). Show this as a "short-stack scenario" schedule.
- (b) Stop the run, or switch it to Study, once the hero is above 20bb, rather than auto-jamming 40bb.
- (c) Longer term: route deep nodes through the preflop solver (already noted as T-7b).
- Also show the asked share in the end summary ("bạn quyết định X/Y tay").

### P-3 (major): a short hero facing a big-stack shove is never asked
For call nodes, `pushFoldSkip` tests the **opener's** stack (`stacks[opener] ≤ 20`), not the effective stack. Example:
the hero has 8bb in the BB and a 30bb CO shoves. The hero gets "stack > 20bb, ngoài vùng push/fold" and the model calls
or folds for him. This is the most common push/fold call a short stack faces, and in run mode the shove has already
happened, so the decision is well defined in the model. Measured: 8 such spots with the hero at 12bb or less were
skipped in 504 hands. There were more with the hero at 12–20bb (not counted separately).

**Fix.** In run mode, for `action === 'call'`, skip only when `min(stacks[opener], stacks[hero]) > PUSH_FOLD_MAX_BB`.
The drill can keep the opener test. Add a regression test.

### P-4 (minor): button / blind rotation skips or doubles blinds after a bust
The button moves to the next occupied seat after the old button, without the "big blind moves forward one seat" rule.
Measured (`t7-edge.ts`, 4-handed, SB busts in hand 1):
- **Hand 1:** CO=P4, BTN=P1, SB=P2, BB=P3.
- **Hand 2:** BTN=P3, SB=P4, BB=P1.

P3 goes from BB to the button, P4 skips the BB, and P1 goes from the button straight to the BB without posting the SB.
At 1bb BB ante a skipped BB is worth 2bb, which matters at 10bb. `balance()` also moves a random villain out, whereas
TDA moves the player due the next BB.

**Fix.** Store the BB seat. Next BB = next occupied seat after the last BB. SB and button are derived backwards (dead
button and dead SB allowed; for the solver, label the live seats in order with the BB fixed). When balancing, move the
player who is next to post the BB.

### P-5 (minor): field bust draw can exceed what the model allows, and chips can vanish
`k = min(fieldCount, poisson(...))` has two problems:
- **Chips vanish.** k can equal `fieldCount`. `balance()` then sets `fieldChips = 0` while `total` stays the same, so
  chips disappear and the average shown is wrong. At 6-max with 7 left (4 + 3), A ≤ 4.8bb, P(k ≥ 3) ≈ 0.001 per hand
  (computed).
- **Too many busts per table.** Poisson allows several busts at one other table in a single hand, while the one-caller
  model allows at most one per table.

**Fix.** `k ≤ min(fieldCount − 1, otherTables)`, drawn as a binomial over the other tables (one Bernoulli each). Add a
regression test for chip conservation in this case.

### P-6 (minor): a stack all-in for the classic ante busts without contesting the pot
With a classic ante of 0.125, a 0.1bb UTG who "folds" ends with 0 and is busted
(`t7-edge.ts`: final `[0, 9.875, 9.875, 9.375, 10.975]`, place 50). In real poker he is all-in for the ante and plays
for the main pot (5 × his ante). This only affects classic-ante presets and residual stacks.

**Fix.** A seat with `live == 0` after posting is all-in. Resolve it with a showdown for the main pot against the hand's
winner, or the BB on a walk. Or, as a simple approximation, mark such a seat as a forced shover.

### P-7 (minor): copy and honesty of the notes
- **Start labels.** "Giữa giải (còn ~½ field)" paired with a 10–20bb average describes a short-stack scenario, not a real
  mid-stage (typically 30–50bb). Suggest "Còn ~½ field (kịch bản stack ngắn)".
- **PKO finish.** The finish line "nhận X buy-in" does not repeat that bounties are excluded. Add "(không gồm bounty)"
  when `hasBounty`.
- **Notes don't cover the measured biases.** The model notes in "Cách chấm điểm và giới hạn mô hình" do not mention:
  - the hero's table busts faster than the field model (P-1, until fixed);
  - no hand-for-hand on the bubble (busts at different tables in the same hand would share prize money; here they are
    ordered);
  - simplified blind rotation (P-4);
  - deep villains jam by push/fold frequencies. The note only says the hero's deep hands are model-played.
- **Mixed units.** The finish "EV mất … bb" adds chipEV bb and ICM bb-equivalents. Label it "bb (chipEV + ICM quy đổi)",
  or show the two separately.
- **Misleading "openDepth" reason.** It says "thực tế min-raise / fold", but the model then shoves for the hero by
  push/fold frequency. Say "mô hình vẫn shove/fold theo solver".

### P-8 (minor, not measured): blind speed is fixed per hero-table hand
Hands per level do not depend on table size: short-handed tables deal faster in real time, so more hands fit in a level.
20/12/6 is in the plausible range for 10/6/3-minute online levels. Consider scaling by `tableSize / n`, or say in the
notes that it is "ván ở bàn bạn".

## Does it train good tournament strategy?
- **When a spot is asked, the decision is correct.** It is the drill's push/fold node scored by EV loss with the ICM
  floor, and the chipEV→ICM switch near the money is a sensible simplification.
- **As a trainer, the run currently gives few reps per minute.** About 15% of hands are asked (P-2), and the result is
  driven by model-played deep jams and a too-slow field (P-1).
- **Fixes in priority order:** P-3 (cheap), then P-2a (blind schedule that keeps the run short-stacked), then P-1
  (calibrated field busts). With these, the mode becomes a realistic "ICM pressure as the bubble and final table
  approach" exercise.

## Ideas
- **Luck vs skill at the end:** all-in-adjusted chip EV, and $EV of the run against a solver-only baseline. Simulate N
  solver-vs-solver runs from the same start to show the place/ROI distribution, and where the student's EV loss puts
  them.
- **Run report:** worst decisions with "mở trong Study" / "Drill lại spot này"; leaks by node type (BB calls, SB shoves,
  bubble calls); EV loss in chipEV and in ICM phases separately.
- **Show what the solver did in auto-played hands** (its frequency and EV) so they still teach something.
- **Villain profiles** (nit / standard / over-caller on the bubble) with exploit scoring against the max-exploit
  response. This is where real MTT money is made.
- **Hand-for-hand bubble mode** and a dedicated FT-bubble / satellite-bubble scenario with forced short stacks.
- **ICM pressure indicator** per hand (risk premium of the hero's call against the BB), so students see why ranges
  tighten.
- **Bounties (T-7b):** carry bounty heads so PKO runs teach the wider calls that dominate those formats.
- **Save runs** to the account and history; streaks; "daily run" with a shared seed so friends play the same cards.

No user memory was used for this report.
