# Poker-critic: dogfood 2026-12-10 preflight (B-58 … B-65)

- **Worktree:** `/home/user/wt-ux-1`, branch `fix/ux-dogfood-1`, at commit b06c0fc. Nothing in `src/` or `docs/` was edited.
- **Scripts** (all fast; the exception is the `pc-dog-sat.mts 30` run, which takes 65 s):
  - `qa/scripts/pc-dog-pko.mts`: B-61. Default GG PKO push/fold at 10, 15 and 20bb, chipEV and ICM, bounty on and off, plus a mixed-stack table.
  - `qa/scripts/pc-dog-sat.mts [n]`: B-60. Satellite bubble drill spots from `generateSpot`, plus a hand-built "safe seat" spot.
  - `qa/scripts/pc-dog-preflop.ts`: B-62 prototype. A copy of `src/lib/preflop.ts` with two additions:
    - an optional per-class playability term `classDelta`;
    - an export of `brRaise`, the raise EV with best-response continuations.
  - `qa/scripts/pc-dog-btn25.mts [variants] [full]`: BTN 25bb RFI under different realization variants, plus the PREFLOP.md §5.4 bands.
  - `qa/scripts/pc-dog-btn25-br.mts S k [hands] [rz-json] [flats]`: compares the reported raise EV with the best-response raise EV.
  - `qa/scripts/pc-dog-btn25-probe.mts`: the opener's continuation strategy and EV facing a jam, for selected hands.
- **Default spot:** 8-max, BB ante 1bb, 2bb open, chipEV, unless a section says otherwise.

## Summary verdicts

| Item | Verdict | Recommended change |
|---|---|---|
| **New P-1** (found while checking B-62) | **Bug** (critical, displayed numbers). The preflop solver reports EVs of off-path actions using stale average continuations. Example: BTN 25bb 54s "raise" is shown as −0.94bb when it is really −0.34bb; 32o is shown as −2.11 when it is really −0.66. | Publish best-response (or current) continuations for classes that are not reached, and compute action EVs with them. Do this **before** the P3-1b grid is generated. |
| B-61 / U-2: PKO shows "shove ATC" | **No model bug.** The bounty-to-chip conversion is the standard one and is internally consistent (1× = 15bb). The result comes from an unrealistic input combination: uniform 10bb stacks, PKO on, and every seat covering every other seat. | Disable PKO for uniform stacks in Push/Fold and Study, as the drill already does. Default per-seat bounties to `bountyMean`. Show a bounty/stack ratio. Do not "fix" this by changing the default stack. |
| B-60 / U-3: satellites | **Partly a bias, and the bb unit is misleading.** Every table seat is capped at 20bb while the field averages 28bb, so the hero is never big. "Fold AA" call spots do exist (10 of 18 call nodes), but the hand dealer almost never deals AA in them. −34.8bb is consistent with the hero's marginal chip value, but it is not meaningful. | Scenario design in §B-60: hero stack buckets, hero allowed above 20bb as a caller, premium hands dealt in fold-everything nodes. Show losses as "% ghế" and use a bounded bb unit. |
| B-62 / U-4: BTN 25bb RFI | **Reproduced.** It is not a solver bug: the strategy is an equilibrium (no folded class has a +EV raise under best response; exploitability 0.002). The main cause is reshove pressure from the one-responder tree (SB jams 29.2%, BB jams 18.6%, so 42% of opens face an all-in). The second cause is that realization has no playability term. γ is not the cause. | Label it as a limitation now. A playability δ alone fixes only 98s (measured). The real fix is B-44/B-47 together with B-49. Any model change means regenerating the P3-1b grid. |
| B-58: "Bàn của tôi" nodes | **Bug (missing link); the design is fine** with the extra rules in §B-58. | Hero's open node and call nodes vs earlier seats. Effective stack ≤ 20bb, and openers ≤ 20bb. Skip forced, rare and degenerate nodes. Use the settings' bounties and stage. Rotating the button is optional. |
| B-59: mid stage | **Missing default/feature.** At mid stage, chipEV and ICM are close but not equal (BB call vs UTG 15.2% vs 12.5% at 10bb). | Add a mid stage with ICM (affordable). Draw the non-hero seats from the realistic field; only the hero and the shover need to be ≤ 20bb. Levels should go mid → bubble → ITM → FT. |
| B-64: ICM merged groups | **Display artefact, not wrong math.** The merged group is valued at its average stack, 50.9bb, which explains 1.26 buy-ins vs 1.01 for a 40bb seat. | Show the merged groups as one row ("344 người · TB 50.9bb · gộp, xấp xỉ"), never as two rows with the same value. |
| B-65(a): "cần 46.4% → không đủ" | **Copy bug.** It is a tie shown as a verdict. Equity uses the 3-decimal rounded villain range, and the break-even averages the fold EV over classes. | Take the verdict from the sign of `diffBb`, with the EV_TIE_BB band ("≈ ngang EV, solver trộn"). Show more decimals, or "≈", when the two values round equal. |

## Prioritized recommendations

1. **P-1: fix the preflop EV output before the P3-1b grid is built** (critical; it changes the shipped data).
2. **B-60: satellite scenarios and the satellite unit** (major; the main satellite lesson is barely trained, and the bb numbers are not meaningful).
3. **B-61: PKO with uniform stacks** (major; a recreational player reads "shove ATC" as advice).
   - Disable PKO for uniform stacks.
   - Make bounty units consistent with `bountyMean`.
   - Show the bounty/stack ratio.
4. **B-58 and B-59 node and stack rules** (major; these define every future drill spot).
   - The constraint should be "effective stack ≤ 20bb", not "every seat ≤ 20bb".
5. **B-62: label the limitation now; fix the cause in B-44/B-47 and B-49** (major content, already behind an "xấp xỉ" label).
   - Bundle any playability δ with the P-1 fix into one grid regeneration.
6. **B-65(a) and B-64 copy/display** (minor).

---

## P-1 (new, critical): preflop solver publishes wrong EVs for actions a hand never takes

- **Evidence** (`pc-dog-btn25-probe.mts`, `pc-dog-btn25-br.mts 25 5`): BTN 25bb, shipped solver.
  - **Continuations of hands that never raise.** After a raise, the opener's published strategy facing a reshove is:
    - 54s calls the SB jam **35%**, at EV(call) − EV(fold) = **−3.70bb**;
    - 54s calls the BB jam 35%, at −4.39bb;
    - 76s calls 12% of jams, at −2.9 to −3.4bb.
  - **Understated raise EVs.** `open.ev[raise]` is computed with these average continuations. For **74 classes** the reported raise EV is more than 0.05bb below the raise EV with best-response continuations (`brRaise`):

    | Hand | Reported raise EV | Best-response raise EV |
    |---|---|---|
    | 54s | −0.94 | −0.34 |
    | 65s | −0.70 | −0.29 |
    | 76s | −0.38 | −0.22 |
    | 32o | −2.11 | −0.66 |
    | J3o | −2.32 | −0.28 |

  - **The equilibrium itself is fine.** No folded class has a +EV raise under best response, and the exploitability (0.002) uses `brRaise`.
- **Cause:** `ownReachAverage` weights the average by the class's own reach.
  - A class that raised in the first iterations, when the strategy was uniform, and then stopped keeps those early uniform continuations forever.
  - The fallback "last current strategy" only applies when the reach was 0 at *every* iteration.
- **Impact:**
  - The Preflop Study shows "EV vs fold" per action (`preflopStudy.ts` `evVsFold`), so the numbers the player sees are wrong, by up to about 2bb for trash hands.
  - Any 15–60bb drill (B-45) would grade with them.
  - The same mechanism very likely affects the responder's 3-bet EV for hands that never 3-bet (through `vs4bet`). This was not measured.
- **Fix:**
  - At the end of the solve, for every later infoset (vs 3-bet, vs responder jam, vs 4-bet), replace the published strategy of classes whose average own reach is below ε (for example 1e-6 of the maximum) with the best response to the final profile.
  - Recompute the action EVs from that.
  - Equivalently, publish `brRaise` as the EV of raise, and the analogous best-response value for the responder's 3-bet.
  - Regression test: BTN 25bb 54s raise EV equals `brRaise` within 1e-9, and no published continuation of an unreached class has an EV loss greater than 0.01bb.
  - **This changes the P3-1b data.** The fix must land before the grid is generated (or the grid must be regenerated).

## B-61 / U-2: default PKO push/fold "shove any two"

**Measured** (`pc-dog-pko.mts`; default GG settings: 1,000 runners, 500 left, average 40bb, PKO share 0.5, progressive 0.5):

| Stack | chipEV, no PKO | chipEV, PKO | ICM, no PKO | ICM, PKO | BB call vs UTG (ICM, PKO) |
|---|---|---|---|---|---|
| 10bb | UTG 16.7%, SB 74.1% | **100% every seat** | 16.1%, 74.3% | **100%** | 75.9% |
| 15bb | 12.4%, 64.9% | 100% | 12.0%, 64.2% | 99.1% | 64.1% |
| 20bb | 9.3%, 55.7% | 94.6% | 9.3%, 56.7% | 83.7% | 54.7% |

- With a mixed table of 60, 9, 40, 18, 28, 12, 35 and 22bb and 1× bounties, ICM shoves range from 31% to 89% per seat. With 1.41× bounties they range from 43% to 100%.

**Bounty conversion check: consistent.**
- bb per buy-in = chips in play ÷ non-bounty pool = 500 × 40 ÷ (1000 × 0.5) = 40bb.
- A 1× bounty pays 0.25 buy-in in cash, plus 0.25 buy-in onto the winner's head, counted at TOHEAD_FACTOR 0.5. That is 0.375 buy-in = **15bb**, which matches the UI.
- This is the standard "bounty $ × chips ÷ prize pool $" conversion. In ICM mode it is the same value expressed as a pool share (1/500 per buy-in), so 15bb and 150% is not a unit bug.

**Why it shoves any two:**
1. **The input is unrealistic.** All eight seats sit at 10bb when the stage average is 40bb, and every seat covers every other seat. The BB is the only exception: after posting the 1bb ante it has 9bb live, so it can never win a bounty. That is why the BB calls "only" 76%.
   - When you are called, the bounty is a 15bb overlay on a 10bb pot.
   - Quick check for UTG with any two cards: it is called almost always, its equity vs the ~78%-wide call ranges is about 45%, and a win is worth 21.5 + 15bb. So EV(shove) ≈ 0.45 × 36.5 = 16.4bb, against 10bb for folding. The result is correct for the game as specified.
2. **In real PKOs, a short stack is usually covered.**
   - The shover then cannot win the callers' bounties.
   - The callers widen to win the shover's bounty, so the shover's range becomes value-heavier, not "any two".
   - Uniform stacks remove exactly this asymmetry. QA B-3 P-2 already found this, and the drill (`drillPko` needs random stacks) and `effectiveChoice` (settings without per-seat stacks) already switch PKO off. The Push/Fold and Study **uniform** mode still allows it.

**Realistic bounty-to-stack ratio at mid stage:**
- Average head at half the field ≈ (field / left)^progressive = 2^0.5 = **1.41×** the starting bounty. This is the same as `bountyMean` in the drill.
- That is worth 1.41 × 15 ≈ **21bb ≈ 0.53 × the average stack** (40bb).
- At the start of the event, a 1× bounty is worth 0.75 of a starting stack, using the same formula.
- Mid-stage reference values:
  - average stack: 0.4–0.6× the average stack;
  - 20bb stack: about 1×;
  - 10bb stack: about 2×. That ratio is real for short stacks, which is why PKO short-stack play is so wide, but it is only meaningful together with who covers whom.
- **There is an inconsistency:** Push/Fold uses units = 1 at every stage, while the drill uses `bountyMean` (1.41 at mid, about 11 at the final table).

**Recommended changes (model untouched):**
1. In Push/Fold and Study, **disable "Tính bounty" when stack = uniform**, with the copy "PKO cần stack từng ghế (ai cover ai)". Offer a one-click "bàn PKO mẫu": a realistic mixed table drawn like the drill (log-normal around the average, bounties from `drawBounties`).
2. When per-seat bounties are missing, default them to `bountyMean(field, left, progressive)` rather than 1, and say so in the UI ("bounty TB ≈ 1.41× ở giai đoạn này").
3. Show "bounty TB ≈ X bb ≈ Y× stack hiệu dụng" next to the chart, with a warning when Y > 1.
4. Do **not** change the default uniform stack to fix this: at 20bb, PKO uniform still gives 84–95% shoves (measured).

## B-60 / U-3: satellite drills

**Setup:** satellite, 100 runners, 10 seats, bubble stage (11 left, average 28bb), 8 at the table, ICM, stacks 5–20bb. Run with `pc-dog-sat.mts 30`, seed 12345.

**1. Is stack generation biased? Yes, by construction.**
- `drawStacks` caps every table seat at `MAX_BB` = 20.
- The three players off the table come from `realisticField(3, 28)` = 9.4, 21.7 and 52.8bb.
- So the hero is always below the stage average and never the chip leader.
- `drawPlayersLeft` for 10 seats gives 11 to round(1.1 × 10) = 11, so it is **always the stone bubble**; there is no "13 left" pressure gradient.

**2. Does the model still produce the fold-AA lesson? Yes.**
- Of 30 spots, 18 were call nodes. In **10 of the 18 the solver folds AA** (calls 0%), and in the other 8 it calls only 0.9–2.7% (AA and KK).
- Example: BTN 17bb facing a CO 18.5bb shove with two 5.5bb stacks at the table. Calling with AA costs **0.117 seat**, out of a hero equity of 0.966 seat.
- Hand-built safe seat (BB 30bb, stacks 12, 25, 6, 8, 18, 10 and 9bb, field 3 × 28):
  - vs a CO 18bb shove: calls 0%, **AA folds**;
  - vs MP 6bb, BTN 10bb or SB 9bb shoves: calls 3–12%, AA calls (busting a short stack brings everyone closer to a seat).
  - These two lessons are exactly what should be drilled.
- Open nodes shoved 58–100% of hands ("steal, nobody can call"). That is correct in ICM, but it is the only open lesson.
- **The player never saw AA folds because of the dealing, not the solver.**
  - In fold-everything nodes almost no hand is "hard", since |EV difference| > HARD_BB, so cards are uniformly random.
  - AA comes 0.45% of the time, and the student folds 72o for a 0.00bb lesson.

**3. "EV call − fold −34.80bb" on a 15bb call: arithmetically correct, but not meaningful.**
- Grades and the "bb chip hero" figure divide the $EV loss by the hero's **marginal** chip value (B-6 P-1).
- In a satellite, a nearly locked stack has a marginal chip value of **0.03–0.08×** the table average (measured), and 0.015× for the 30bb safe seat. So a loss of 1.8 table-bb becomes 23–34 hero-bb, and a trash call becomes −129 hero-bb on a 17bb stack.
- The $ loss is real. The bb figure is not interpretable, because chips beyond a seat are worth about 0.
- **Fix: a bounded unit.**
  - Show satellite losses first as **"% ghế"** (loss × pool ÷ seat value).
  - Convert to bb using the hero's *own average* chip value, $EV(fold) ÷ stack. Because EV(call) ≥ 0, |loss| ≤ EV(fold), so this bb loss can never exceed the hero's stack. With this unit:
    - AA call above: 0.117 ÷ 0.966 × 17 = **2.1bb** (still a Blunder);
    - the worst trash call: about 11bb, instead of 129.
  - Use the own-average unit for grading whenever heroChip ÷ ownAverage < 0.3, or always in satellites.
  - Copy: "Trong satellite, chip thừa gần như không có giá trị; thua ≈ 12% một ghế".

**Proposed scenario design:**
- **Players left:** draw from S + 1 to S + max(2, round(0.3·S)) (for 10 seats, 11 to 13), weighted toward the stone bubble (50% at S + 1).
- **Hero stack bucket**, drawn per spot, relative to the stage average A (= total chips ÷ players left):

  | Bucket | Weight | Hero stack | Table requirement | Nodes |
  |---|---|---|---|---|
  | Safe seat | 35% | 1.3–3 × A, top 30% of the players left | At least 2 stacks ≤ 0.35 × A at the table or in the field | Call vs a medium shover (0.4–1 × hero; expected AA fold) and call vs a tiny shover (≤ 0.3 × A; expected AA/KK call); open from BTN/SB (steal) |
  | Around average | 35% | 0.7–1.3 × A | — | Call and open |
  | Short | 30% | ≤ 0.5 × A | — | Open (shove wide) and call |

- **Stack cap:** decouple the cap from MAX_BB. Only the **effective stack of the drilled confrontation** must be ≤ 20bb (and openers' own stacks ≤ 20bb, where open-shoving is a real strategy). The hero as a caller and the other seats may be 20–80bb. The solver already handles that (the mixed-table runs above use 60bb seats).
- **Dealing:** in nodes where the solver plays ≤ 5% of hands, deal from {AA–TT, AK, AQs} with 50% probability, because that is the decision being trained. Keep the rest random so the student also sees trivial folds.
- **Feedback line for a safe seat:** "Bạn gần như chắc ghế (≈ 97% ghế); call AA chỉ thắng thêm ≈ 1% ghế nhưng thua mất ≈ 12%."

## B-62 / U-4: BTN 25bb RFI

**Reproduced** (`pc-P3-hands.ts 25 5 -1` and `pc-dog-btn25.mts ship full`).
- BTN RFI is 41.2%. Each hand below shows how often it is played, with EV(raise) − EV(fold):
  - suited connectors fold: 98s 4% (−0.05), 87s 1%, 76s 0%, 65s 0%, 54s 0%; T7s 2%, T9o 4%;
  - weak high-card hands open: K3o 54% (+0.02), Q8o 92% (+0.07), J9o 73%, Q5s 61%, K2o 13% (−0.02); 22 jams 100%.
- With the P-1 correction applied (best-response raise EV), the true margins are 98s −0.05, 87s −0.14, 76s −0.22, 65s −0.29, 54s −0.34, against K3o +0.02 and Q8o +0.07. **The ordering is genuine within this model**; it is not a P-1 artefact, although P-1 makes the displayed gap look three times bigger.
- **This is not a solver bug.** Under best response no folded class has a +EV raise, and exploitability is 0.002.

**Cause analysis.** Each row changes one factor; "flats all" lets the SB flat.

| Variant | SB jam | BB jam | BB defend | 98s / 87s / 65s / 54s (best-response raise EV) | K3o / Q8o |
|---|---|---|---|---|---|
| Shipped | 29.2% | 18.6% | 65.4% | −0.05 / −0.14 / −0.29 / −0.34 | +0.02 / +0.07 |
| γ = 1 (no stretch) | 27.1 | 17.3 | **100** | −0.07 / −0.19 / −0.38 / −0.43 | −0.07 / +0.01 |
| Suited +0.08, offsuit −0.06 (existing knobs) | — | — | 65.2 | 98s plays 18% | K3o 48% |
| Playability δ (connectors +0.15 tapering by gap, wide-gap offsuit −0.10) | 29.4 | 18.3 | 66.3 | **98s 96%**, 87s −0.08, 65s −0.23, 54s −0.29 | 19% / 93% |
| Playability δ +0.25 | 29.4 | 17.9 | 65.9 | 98s 99%, 87s 4%, 76s and below fold | 14% / 92% |
| Flats all (less reshove pressure) | **20.7** | 19.1 | 68.0 | 98s 98%, 87s −0.03, 65s −0.18, 54s −0.25 | 98% / 98% |
| Flats all + playability δ +0.15 | 21.1 | 19.3 | 69.6 | 98s 99%, **87s 97%**, 76s −0.02, 65s −0.10 | 96% / 99% |

- **The γ stretch is not the cause.** With γ = 1 the suited connectors are *worse*, and the BB defends 100%.
- **The dominant cause is reshove pressure from the one-responder tree.**
  - The SB may not flat, and its small 3-bet is about 0.1%, so it jams 29%. The BB jams 18.6%.
  - Together, P(facing an all-in) ≈ 0.29 + 0.71 × 0.186 ≈ **42%** of BTN opens. References (Tier B: published 25bb BB-ante MTT charts) give roughly 25–32% for 3-bet + jam combined from both blinds.
  - The extra ~10% × 2bb ≈ 0.2bb per open is about the size of the gap for 87s–65s.
- **The secondary cause is that realization follows all-in equity plus a per-type δ of ±0.04.**
  - Hands that win often vs the BB's calling range (high cards, with blockers to the Kx/Qx jams) beat low suited connectors.
  - There is no playability or implied-odds credit for connectedness.
  - The same gap makes the BB jam every suited connector at 92–98% (T7s 98%), because calling out of position realizes too little.
- Changing the realization constants alone cannot fix the BTN range. Even +0.25 (an implausible 25% realization bonus) only adds 98s. 87s needs the lower reshove pressure as well.
- **22 jamming 100% at 25bb from the BTN** is defensible; references mix jam and raise with small pairs at 20–25bb. This is not a finding.

**Recommendation:**
1. **Now:** treat this as a labelled limitation. Add one line to the "Vì sao xấp xỉ?" section and to the BTN/CO RFI note:
   > "Ở 20–30bb mô hình cho SB/BB tất tay quá thường (không có flat của SB, 3-bet nhỏ hiếm), nên RFI muộn bỏ các suited connector thấp (87s–54s) và giữ các tay bài cao offsuit (K3o, Q8o). Chưa sửa được bằng hằng số realization."

   Keep the ranges as they are; the §5.4 bands still pass.
2. **Real fix:** B-44 (SB small 3-bet with 4-bet to size, so the SB no longer jams 29%) and B-47 (SB/IP flats with a realization penalty per player left to act), plus B-49 (a calibrated playability term).
   - A sanity test to add then: at 25bb, BTN plays 87s and 76s ≥ 50% and K2o ≤ 50%; BB jam vs BTN ≤ 15%; SB jam + 3-bet vs BTN ≤ 22%.
3. **Optional interim:** the playability δ (connectors +0.15 × (1 − gap/4); offsuit gap ≥ 3: −0.10 × min(1, (gap − 2)/5)).
   - It passes the bands: 20, 25, 40 and 60bb UTG 15.7, 17.1, 19.6 and 18.6; BTN 41–50; BB defend vs BTN 65.5, 66.3, 72.2 and 73.8, above vs UTG; 60bb reshoves 0.1, 0.0 and 1.0%.
   - It fixes 98s and the BB's 65s jam, but not 87s–54s.
   - It needs a `classDelta`-style table in `RealizationModel`, which also enters `preflopKey`.
4. **Grid note:** `feat/P3-1b-preflop-grid` ships precomputed data. **Any** change, whether the realization constants, a playability term, the tree (B-44/B-47) or the P-1 EV fix, requires regenerating the grid. That run is estimated at about 27 min single-threaded before the alternating-update speed-up.
   - Recommendation: ship P-1 before the first generation. Put the model changes in a single later regeneration.

## B-58: "Bàn của tôi" (drill on the settings' table)

**Verdict:** bug (the drawer promises it). The node plan in the backlog is right. Add these rules:
- **Hero:** the settings' hero seat; the position comes from the button.
  - Open node: only if the hero is not the BB.
  - Call nodes: vs each seat that acts before the hero.
  - Optional "xoay button" mode: the stacks stay, the button moves one seat per hand, so a final table yields every position. Without it, a fixed table gives at most one open node and a few call nodes, which gets repetitive fast.
- **Push/fold validity:** drill a node only when the effective stack of the confrontation is ≤ 20bb (the push/fold range).
  - Open nodes: the hero's stack is ≤ 20bb, or the effective stack vs the seats behind is ≤ 20bb. For UTG–CO the existing OPEN_SHOVE_MAX_BB = 12 rule applies.
  - Call nodes: the opener's own stack is ≤ 20bb. A 45bb or 60bb stack does not open-shove in real play (mixed-table test: a 60bb UTG "shoves" 82–100%, an artefact).
  - With the U-1 table (45, 12, 28, 8, 60, 19, 33, 15bb), nodes involving the 45, 60, 28 and 33bb seats as shovers must be skipped. Say so: "ghế 1/5 quá sâu cho push/fold".
- **Skip non-decisions:** forced callers, nodes with reach below RARE_NODE, and nodes where the solver is ≥ 99.5% pure for every class.
- **Inputs:** use the settings' bounties (not `drawBounties`), the settings' stage, players left and payouts (FT: players left = table), and ICM from the bubble on.
- **Persistence:** replays and history must store the fixed stacks, bounties, button and hero seat.

## B-59: mid stage and level progression

**Verdict:** a missing default. The model choice at mid stage matters less than the stack set-up.
- **Measured** at mid, 10bb, 8-max (`pc-dog-pko.mts`), chipEV vs ICM:
  - UTG push 16.7% vs 16.1%;
  - SB push 74.1% vs 74.3%;
  - BB call vs UTG 15.2% vs 12.5%;
  - BB call vs SB 56.9% vs 54.2%.

  ICM is therefore 1–3 points tighter on calls, and it is cheap: 1.4 s per solve, amortised over three hands.
- **Recommendation:**
  - Add a "mid" drill stage using **ICM with the realistic field**, labelled "gần chipEV". Do not use chipEV and call it ICM.
  - **Stacks per stage:**
    - hero: 5–20bb at early/mid and the bubble, 3–20bb at the final table;
    - the other seats: drawn from the realistic field shape around the stage average (0.37× / 0.84× / 2.05× of A), with no 20bb cap;
    - constraint: the drilled confrontation's effective stack ≤ 20bb (as in B-58).
  - **Levels:**
    - L1: mid stage, chipEV-like, BTN/SB opens, 10–15bb;
    - L2: near-bubble/bubble ICM, opens and calls;
    - L3: ITM and FT bubble, ICM with mixed stacks;
    - L4: final table ICM + PKO (per-seat bounties around `bountyMean`) and satellite.
  - Drop "Đầu giải · 1.000/1.000 người" with 5–15bb stacks as a default level. A 10bb stack at the start of the event is unrealistic.
  - The schema change (`drill_decisions_stage_check`) is needed for "mid".

## B-64: ICM tab merged field groups

**Verdict:** a display artefact; the math is consistent.
- The 221 × 33.7bb and 123 × 81.9bb groups are merged for the ICM evaluation into one group at (221 × 33.7 + 123 × 81.9) ÷ 344 = **50.9bb**.
- Each member gets the merged value, 1.26 buy-ins. That is above a 40bb seat (1.01) because 50.9 > 40.
- **Display rule:**
  - When groups are merged, show **one row**: "Ngoài bàn, nhóm vừa + lớn (gộp) ×344, TB 50.9bb, $EV mỗi người ≈ … (xấp xỉ: gộp để tính nhanh)".
  - Never show two rows with different stacks and the same value.
  - The rows must then be monotonic in stack. Add a test asserting that displayed rows are non-decreasing in $EV when sorted by stack.

## B-65(a): "Equity 46.4%; cần ≈ 46.4% → không đủ" with a 75% call graded Best

**Verdict:** a copy bug; the solver is fine.
- A hand the solver mixes (75% call) is by definition about EV-neutral. The text compares two quantities that do not match exactly:
  - the equity is measured vs the **3-decimal rounded** villain range;
  - the break-even averages EV(fold) over all classes by combos and ignores the hand's own card removal.
- So "46.4 vs 46.4" can differ by noise, and then "không đủ" contradicts the grade.
- **Fix:**
  - Take the verdict from `diffBb` (the hand's own EV(call) − EV(fold)):
    - |diff| < EV_TIE_BB → "≈ ngang EV (solver trộn call/fold)";
    - otherwise "đủ" or "không đủ" by its sign.
  - If the two percentages round equal, print one more decimal, or "≈".
  - Optionally compute the break-even per hand (using the hand's own EV(fold)) so that the equity and break-even lines agree with `diffBb` by construction.

---

## Ideas (not bugs)

1. **Satellite "seat equity" meter:** in every satellite feedback, show "bạn có ≈ X% một ghế; fold giữ Y%, call: thắng Z% / thua W%". This is the intuitive unit for satellite players.
2. **PKO "cover map":** in PKO feedback, a small table of who covers whom, with each seat's bounty in bb. The covering asymmetry is the core PKO concept, and uniform stacks hide it.
3. **Preflop sanity dashboard in CI for the P3-1b grid:** RFI per position, BB defence, and blinds' 3-bet + jam share vs the BTN at 20, 25, 40 and 60bb. Include a "BR consistency" check: published EV equals the best-response EV for every class (this catches P-1-type regressions).
4. **Drill "AA fold" challenge pack:** 20 curated satellite and FT-bubble spots where premium hands fold, mixed with the "call AA vs a tiny stack" counter-examples.
