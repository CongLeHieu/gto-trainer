# DRILL-1 poker-critic report

Scope: `git diff origin/main...HEAD` on `claude/project-thread-oh2mth` (spec: "## Next" in docs/BACKLOG.md). I checked the
'mid' stage and its label, field stack generation (`drillField.ts`), the level → stage policy (`drillLevel.ts` /
`drillPolicy.ts`), the sub-game solve (`pushfoldMulti.ts fromSeat`, `drillSolvePlan`), the per-opener `converged`
in `study.ts`, and the "xấp xỉ" labelling. Settings are `sitePreset('gg')` (the app default: 8-max, **PKO**, 1,000 runners,
150 paid) unless stated otherwise.

Probe scripts (all read-only, run with `npx vite-node <script>` from the worktree):
- `qa/scripts/drill1-critic-field.mts`: table realism and how the plan spreads drilled hands over positions, 2,000 spots per level
- `qa/scripts/drill1-critic-hero.mts`: the hero stack in the 2nd/3rd hand of each solve
- `qa/scripts/drill1-critic-mid.mts [stage]`: ICM vs chipEV on the same field tables, PKO off
- `qa/scripts/drill1-critic-mid-pko.mts`: ICM+PKO vs chipEV at mid
- `qa/scripts/drill1-critic-mid-sat.mts`: the same comparison in a satellite
- `qa/scripts/drill1-critic-lvl1.mts`: Cấp 1 open ranges with ICM+PKO, ICM and chipEV
- `qa/scripts/drill1-critic-subgame.mts`: an independent check of the sub-game claim

## Verified correct (no action)

- **The sub-game solve is exact.** On 3 fresh Cấp 3 (ITM, PKO, ICM) tables, solving from seat 2, 3 or 4 gives
  max |Δ| = **0** against the full solve for every push/call frequency and pushFold EV of the openers it covers.
  `icmApprox` was the same in both. `tests/drill1-subgame.test.ts` and `drill1-field.test.ts` pass (36/36). The
  argument holds in this model:
  - backward induction for opener k reads only k's own showdowns/steals and V(k+1);
  - folded hands carry no card removal (2-player equity matrix);
  - `icmBudget` is still computed from the full outcome set, so the payoff values are bit-identical.
  - `reach` under `fromSeat` is the fold-profile reach (1). Only `MultiPushFold`/`StudyTab` show it, and both use full
    solves. The cache guard `hit.res.fromSeat <= need.fromSeat` stops a sub-game solve from serving Study.
- **Per-opener `converged` is right and needed.** `exploitabilityBySeat` is in bb (bb-equivalent for ICM), the same
  unit as `target`. One ITM table had `full.converged = false`: an earlier deep opener hit the iteration cap. Its
  sub-game from seat 3 converged. Before this change, the report would have flagged a drilled node that had in fact
  converged.
- **Without bounties, "ICM (gần chipEV)" at mid is justified.** Same tables, ICM vs chipEV, 6 spots each:

  | Stage (GG, PKO off) | Open nodes: combo-% that flip | Open width chipEV − ICM | Call nodes: combo-% that flip | Call width chipEV − ICM |
  |---|---|---|---|---|
  | mid (500 left, A 40) | 1.35% (13 nodes) | +0.8 pts | 1.90% (73 nodes) | +1.9 pts, ICM tighter on 73/73 |
  | bubble (151–165 left) | 16.3% (14 nodes) | +10.9 pts | 12.9% (87 nodes) | +12.9 pts |
  | satellite mid (500 left / 100 seats) | 1.0% | +0.5 pts | 1.95% | +1.9 pts |

  This matches the code comment ("1–3 points tighter on calls").
- **The drilled-hand position bias from `drillSolvePlan` is negligible.** Over 2,000 spots per level, the first 3
  planned nodes against the candidate order without the plan:
  - BB calls: +1.1 pts (Tự chọn), +2.4 (Cấp 2), +2.0 (Cấp 3), +1.9 (Cấp 4);
  - early-position opens: −0.1 to −0.5 pts;
  - Cấp 1: BTN/SB exactly 50/50.

  The designated (first) hand stays uniform over positions. The wider skew toward late seats comes from
  `pushFoldNodeOk` (UTG–CO opens need ≤ 12bb effective), not from the plan.
- **The tables look like real MTT tables.** In 99.6–100% of tables, at least one other seat is > 20bb (AC: ≥ 50%), and
  in 72–95% one is > 40bb. The hero is the shortest stack in 42–70% of tables. Non-hero seats have mean/A of 0.88–0.94,
  which is inside the AC's ±15%. The level → stage mapping draws only the policy stages, and Cấp 3 splits ITM and the
  FT bubble.
- **"xấp xỉ" labelling is honest.** No new label uses the word. The single drill disclosure ("Nash push/fold (một người
  call tối đa), xấp xỉ") still covers the field approximations: deep seats only ever face a shove, so call/fold is
  their full action set at the drilled nodes.

## Findings

### P-1 (major): the spot label says "ICM (gần chipEV)" in PKO events, and that is the default first screen
`modeLabel(mode, stage)` returns `ICM (gần chipEV)` for any mid ICM spot, even with bounties on. `LEVEL_POLICY[1].stageText`
/ `levelDesc(1)` say "giữa giải (ICM gần chipEV)". The app default is GG, which is a PKO event, and Cấp 1 turns PKO on
(`stageConfig: pko = hasBounty(eventType)`). So a new user's first hand reads "ICM (gần chipEV) · PKO: 1× bounty ≈ …bb",
but the strategy is far from chipEV.

Evidence, from the same tables:
- **mid, ICM+PKO vs chipEV** (`drill1-critic-mid-pko.mts`, 6 spots):
  - open nodes: **32.4%** of combos flip, and ranges are 28 pts wider on average;
  - call nodes: **64.2%** of combos flip, calls are 64 pts wider, and the worst node flips 94.9%.
- **Cấp 1 BTN/SB opens** (`drill1-critic-lvl1.mts`), shove % with ICM+PKO / ICM / chipEV:

  | Spot | ICM+PKO | ICM | chipEV |
  |---|---|---|---|
  | 1 | 60.2 | 38.7 | 40.2 |
  | 2 | 60.2 | 67.0 | 66.9 |
  | 3 | 60.5 | 70.6 | 71.1 |
  | 4 | 80.1 | 38.4 | 38.8 |

  ICM alone stays within 1.5 pts of chipEV. The bounty moves ranges by up to 42 pts.

`levelDesc` also mentions PKO only at Cấp 4 ("bàn cuối (ICM + PKO)"). Cấp 1–3 run with bounties in a PKO event but do
not say so.

**Fix:**
- Give `modeLabel` the bounty flag: `mode === 'icm' ? (bounty ? 'ICM + PKO' : stage === 'mid' ? 'ICM (gần chipEV)' : 'ICM') : 'chipEV'`.
  The callers in DrillRun.tsx:479 have `spot.game.bounty`.
- Build `levelDesc` / `stageText` from `ev.pko` at every level, e.g. Cấp 1 in a PKO event: "giữa giải (ICM + PKO), open
  shove ở BTN / SB…".
- Add a regression test: a GG Cấp 1 spot must not contain "gần chipEV".

### P-2 (major): the 2nd and 3rd hands of a solve often put "you" outside the "Stack của bạn" range, many at 30–100bb
Field mode labels its inputs "Stack của bạn từ … đến … bb". Its tooltip reads "Stack của bạn trong khoảng trên, các ghế
khác quanh stack trung bình". But `fieldCandidates` adds every other node that passes `pushFoldNodeOk` (spec "then every
other node"). A call node allows a hero of any depth, and a BTN/SB open allows a deep hero while the effective stack is
≤ 20bb. So the extra hands per ICM solve (`handsPerSolve = 3`) seat the user in another player's stack.

Measured with `drill1-critic-hero.mts`, 2,000 spots per level, on the plan's 2nd/3rd nodes:
- **Tự chọn** (default 5–15bb): **71.2%** of extra hands have the hero outside 5–15bb, and **42.2%** have the hero
  > 30bb. In the urgent plan the figure is 76.2%.
- **Cấp 2** (5–20bb): 38.9% outside the range, 21.7% > 30bb.
- **Cấp 4** (3–20bb): 39.9% outside the range, 23.3% > 30bb.
- **Cấp 1** is not affected: BTN and SB are both drawn in 10–15bb.

These counts come before `pickDrillNodes`' rare/forced filter, so the shown share will be somewhat lower. The direction
is not in doubt. The spots themselves are valid poker: a 60bb BB facing a 12bb shove is a real, useful decision. They
contradict the configured range and the user story ("my short stack among … deeper stacks").

**Fix (pick one):**
- (a) In `fieldCandidates`, keep only extra nodes whose `stacks[x.hero]` is in `heroRange`. For Tự chọn / Cấp 2–4, also
  draw a second ≤ heroRange seat so that 3 hands per solve stay available.
- (b) Keep them, but say so in the prompt ("Ván này bạn là stack lớn: 62bb") and relabel the inputs "Stack ngắn (người
  ra quyết định chính)".

Option (a) matches the spec's user story.

### P-3 (minor): stale and inconsistent model copy after mid became ICM
- `src/components/DrillTable.tsx:64` still reads: "Mô hình tự động: chipEV ở đầu / giữa giải (ICM giữa giải sẽ xét sau),
  ICM từ gần bubble." Since B-59, `auto` at mid gives ICM. The line only renders when the mode is chipEV (the early
  stage), but its claim about mid is now false.
  - **Fix:** "Mô hình tự động: chipEV ở đầu giải, ICM từ giữa giải."
- `src/components/DrillTab.tsx:415`: the config summary shows "ICM" for a mid config, while the spot summary shows
  "ICM (gần chipEV)".
  - **Fix:** use `modeLabel` there too, after the P-1 change.

### P-4 (minor): with both node types on, about 64% of drilled hands are calls
The node type is drawn 50/50 per spot, but a call table has many more extra candidates (every (opener, caller) pair) than
an open table. On an open table, UTG–CO opens are filtered at > 12bb. The first 3 planned nodes come out as:
- Tự chọn: calls 64.3%, opens 35.6%;
- Cấp 2–4: calls 57–58%.

**Fix:** pick the node type per *hand* rather than per spot. Alternatively, cap call extras on call tables so that the
expected open:call share matches the checkboxes.

### P-5 (minor): players left is fixed per stage, and the final table is always full
`drawPlayersLeft` varies players left only at the bubble.
- mid is always 500/1,000;
- ITM is always the preset value;
- `finalTable` is always `tableSize` (8). Measured: mean players left at Cấp 4 = 8, with no spread.

So Cấp 4 "Chuyên gia" never drills 3–6-handed final tables. That is where pay jumps, and so ICM pressure, are steepest,
and where real FT decisions are hardest.

**Fix:** draw the players left for each stage:
- final table: in [3, tableSize];
- mid: in [~2× paid, 0.6× field];
- ITM: from paid down to ~0.6× paid.

Seats then follow `drillSeats`.

### P-6 (minor): field stack dispersion is narrow and the table is not tied to the ICM field
- `drawFieldStacks` is log-normal with σ = 0.6, clamped to [2, min(100, 3A)]. The biggest stack at a table averages
  only **1.8×A** (Cấp 1–4). Real MTT tables often have a 3–5× chip leader. I have no measured reference distribution, so
  I am not claiming this is wrong. It is a realism note.
- The table is drawn independently of `realisticField`'s off-table groups (the code comment admits it). Table means are
  0.88–0.94×A, so the table + field chips do not add up to left × A.
  - The effect on ICM is small at mid, but at the FT bubble and the final table the table *is* most of the field.
  - **Fix:** at the final table, rescale the drawn stacks so that they sum to `left × A`.
  - Consider σ ≈ 0.8 for mid/ITM if calibrated data shows wider tables.

### P-7 (minor): Cấp 1 is artificial in two ways
- Every hand has both BTN and SB at 10–15bb, two adjacent short stacks.
- At 13–15bb, a real BTN mostly min-raises and a real SB limps a lot. Pure push/fold is the textbook simplification
  there, and `SolverTab` warns about it. That is acceptable for a "clear hands only" level, but the level copy could
  say "≤ 15bb: mô hình push/fold".

**Fix (optional):**
- Draw the non-hero blind from the field. Two candidates per solve were the reason for drawing both; P-2's option (a)
  gives another way to get them.
- Or limit Cấp 1 to 8–13bb.

## Ideas (not bugs)
1. **Show the bounty effect.** When PKO is on, add a one-line feedback: "Bounty làm range call rộng hơn chipEV X điểm",
   using the ICM-only solve as the counterfactual. Given P-1's numbers, it is the most instructive thing a PKO student
   could see.
2. **Show the risk premium.** A "risk premium / bubble factor of this call" readout in the feedback for ICM stages
   (`confrontationBfs` already exists). Mid is ~1.0x and the bubble is much higher. This turns the stage policy into
   something the student can see.
3. **Short-handed final tables as their own policy stage.** Cấp 4 could cover 3–5 left once P-5 is done.
4. **Stack-role tags.** In field mode, tag each hand as "short stack", "covering big stack" or "medium vs big". Report
   accuracy per role in the history, since covering-stack calls are a distinct skill.
5. **Late-registration mid.** A mid variant with 60–80bb average and 25–40bb heroes is where re-steal (3-bet jam) spots
   live. That needs a non-push/fold model, so it belongs on the roadmap, not in this package.
