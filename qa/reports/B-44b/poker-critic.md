# B-44b poker-critic: preflop ICM (commit 875aaaa)

Scope: `git diff origin/main...HEAD` (src/lib/preflop.ts, preflopIcm.ts, preflopService.ts, preflopStudy.ts, pushfoldMulti.ts `gameUtility`, PreflopStudy.tsx copy, docs/PREFLOP.md §9.5).

Scripts (all read-only against `src/lib`, run with `ROOT=/home/user/gto-trainer node node_modules/vite-node/vite-node.mjs <script>`):
- `qa/scripts/b44b/icm-compare.ts`: chipEV vs ICM as shipped (later openers chipEV, "icmA") vs ICM with a full backward chain (every later opener solved with ICM payoffs, "icmF"). `SPOTS="n,stack,stage,opener;..."`, `FULL=0` skips the full chain.
- `qa/scripts/b44b/pushfold-compare.ts`: push/fold multiway, chipEV and ICM, same settings.
- `qa/scripts/b44b/preflop_srpvar.ts` + `icm-compare-pf.ts`: a copy of `preflop.ts` with one experiment behind `SRPVAR=1` (see P-1). With `SRPVAR=0` it reproduces the shipped numbers exactly.
- `qa/scripts/b44b/icm-example.ts`: the round's example script.

Percentages below are % of the hands that reach the node (combo-weighted). "BB def" means call + 3-bet + jam.

## Verdict on the math (question 1)

The lottery generalisation is right. I checked it three ways:
- Algebra: `u = (1−φ)[uB + s(uA−uB)] + φ[sd_lose + win(sd_win−sd_lose) + tie(sd_tie−sd_lose)]` gives exactly the `c0 / cS / cW / cT` in `lottery()`. With linear payoffs the `folded` branch, `cS = (uA−uB)/pot · potEff`, matches the old σ table.
- Winner-take-all ICM (non-linear code path, linear utility): max open-frequency difference from chipEV is **0.0000** (6-max 20bb BTN). This exercises every coefficient, the continuations and the fold chain.
- Early stage (1,000 left, 150 paid, 6-max 20bb BTN): ICM differs from chipEV by a mean total variation of 1.6%, and the fold value is 20.000. chipValue scaling (bb-equivalents) is consistent.

Other parts are also correct:
- **Responder fold values.** `contJ` and `contR` use a backward tail over the later responders and finish on `uSteal`. This matches the one-caller tree.
- **Opener fold value.** `preflopFoldValue` walks back from `preflopWalkValue`. `seatValues` weights k's hands by COMBOS/1326 (earlier folders leave no card removal, as in chipEV).
- **Busts and ties.** Bust detection (`st[loser] <= 1e-9`) is only used to pass the winner and loser to bounty utilities. Ties use the tie-stack utility.
- **Convergence.** Every ICM solve I ran converged: exploitability 0.0011–0.0016 bb-eq against the 0.002 target.

So the code solves the stated model correctly. The problems are in the model (P-1, P-2) and in how it is described (P-3 … P-6).

## Is the observed 6-max 20bb bubble result right? (question 2)

**Yes.** At 6-max 20bb on the stone bubble (151 left, 150 paid), the BTN jams 24.2% and raises 22.7% under ICM (chipEV: 2.5% jam, 38.5% raise). The BB calls a jam 6.3% (chipEV 26.7%). Push/fold ICM at the same settings gives the BB calling the BTN's jam **5.9%** and the BTN jamming 57.8% (pure push/fold). The preflop BTN's VPIP of 46.9% sits sensibly below that because the min-raise takes over part of the range.

This fits standard theory. With equal stacks both players risk the same bust (the same bubble factor in the confrontation), but only the jammer has fold equity. So the caller's required equity rises far more than the jammer's, and on a stone bubble of a large field the callers collapse to roughly QQ+/AK. The result is extreme because "bubble" here means the stone bubble.

Other measurements agree with push/fold ICM where the trees are comparable:

| Spot | BB call vs jam, preflop ICM | BB call vs jam, push/fold ICM |
|---|---|---|
| 9-max FT 15bb, vs BTN | 13.1% | 12.1% |
| 9-max 30bb bubble, vs BTN | 6.9% | n/a |

Opens and 3-bets also move in the expected direction:
- RFI from early positions tightens: 8-max FT 20bb HJ opens 20.5% vs 25.2% chipEV; 9-max FT 15bb UTG opens 9.8% vs 13.1%.
- Re-jams over opens collapse: BB vs BTN 20bb bubble jams 4.7% vs 20.0%.
- Calling a responder's jam collapses: the opener calls 18–22% under ICM vs 34–54% in chipEV.
- Deeper stacks prefer smaller 4-bets: at 60bb FT the BTN facing an SB 3-bet 4-bets to size 12.0% and jams 2.1% (chipEV 1.1% / 19.3%).

All of these are sane. The exceptions are P-1 and P-2.

## Findings

### P-1 (major): single-raised pots carry no stack risk under ICM, so flats and min-raises look too cheap; at ≤ 20bb this reverses known ICM direction

**What happens.** SRPs use `lottery(o, false)`, which means φ = 0. The SRP payoff is a two-point lottery over the current pot: win it, or lose only what was put in. The 13–28bb behind never goes in after the flop. In chipEV this is a deliberate, defensible choice (B-44a P-1: the realization factor already nets out the chips behind). Under ICM, though, the curvature cost of postflop stack-offs is never charged. At 15–30bb the SPR is about 2.3–4, so in real play those pots very often go all-in.

**Evidence: the BB flats more under ICM than in chipEV in every spot I measured, and total defence often goes up.** That is the opposite of the usual ICM lesson (the defender's risk premium tightens BB defence at final tables):

| Spot | BB call chipEV → ICM | BB def chipEV → ICM |
|---|---|---|
| 9-max FT 15bb vs BTN | 50.3 → 65.9 | 70.3 → **74.0** |
| 9-max FT 20bb vs SB | 28.5 → 52.5 | 61.6 → **68.3** |
| 9-max 30bb bubble vs BTN | 50.5 → 62.1 | 68.2 → 68.5 |
| 6-max 15bb bubble vs BTN | 50.3 → 60.3 | 70.3 → 64.5 |

The openers respond to the same effect:
- 9-max FT 15bb SB opens **70.3%** under ICM vs 65.1% chipEV (raise 47.1%, jam 23.2%).
- 9-max FT 20bb SB jams **1.1%** under ICM vs 27.5% chipEV, and raises 61.0% vs 32.7%. The min-raise into a risk-free SRP replaces the jam, although push/fold ICM jams 74% from that seat.

**Sensitivity.** In `preflop_srpvar.ts` I gave ICM SRPs a stack-off part that keeps chipEV unchanged. With φ from the existing rule (commitSpr 3, so only stacks below about 18bb are affected), the stack-off part is played for stacks with win probability `p' = (s·pot + E − inv) / (2E + dead)`. This keeps the mean chip result the same, so chipEV strategies are identical, and only the variance changes. With even φ ≈ 0.13–0.23:

| 9-max FT 15bb | shipped | with SRP variance |
|---|---|---|
| BB vs BTN | call 65.9 / jam 8.1 (def 74.0) | call 19.0 / jam 18.3 (def 37.3) |
| BB vs SB | call 47.1 / jam 19.8 | call 9.5 / jam 38.6 |
| SB open | raise 47.1 / jam 23.2 | raise 14.3 / jam 64.1 |
| BB vs HJ | call 49.6 | call 11.1 |

My lottery is the high-variance end, so the truth lies somewhere between the two columns. Either way, the ICM flat and min-raise ranges are decided by an assumption that has not been checked. At 20bb and deeper the SPR is 3 or more, so no stack-off is modelled at all, even though SRPs at 20–30bb often go all-in.

**Fix.**
1. Under ICM only (non-linear payoffs), give SRPs a stack-off part that keeps chipEV unchanged, as above. It is linear in the share, so `c0 += φ'·(sd_lose + (E−inv)/potAI·(sd_win−sd_lose)) − φ'·uB` and `cS = (1−φ')(uA−uB) + φ'·pot/potAI·(sd_win−sd_lose)`, with no win/tie sums needed (`mix` stays false). chipEV is unchanged by construction, so B-44a P-1 cannot come back. Use a separate `commitSprIcm` (for example 4–5) for SRPs, and test it against reference ICM ranges.
2. Until then, state it in "Vì sao xấp xỉ?" and in the ICM note. Suggested text: "ICM: pot chỉ có một raise được call coi như không mất stack sau flop, nên chi phí ICM của call / open nhỏ bị đánh giá thấp — range call của BB và open nhỏ (nhất là SB) ở ≤ 20bb rộng hơn thực tế." Also soften the comparison line for SRP-heavy nodes.
3. Add a regression test that a defender's total defence does not rise under ICM at the FT with equal stacks, once the fix is in.

### P-2 (minor; major at final tables ≤ 20bb): the "later openers chipEV" approximation is biased toward folding, and the UI says neither its direction nor its size

**Measured** against a full backward ICM chain (every later opener ICM-solved, `icm-compare.ts`). The table shows the opener's fold value (bb-eq), the open mix (fold / raise / jam) and the mean total variation (TV) between the two:

| Spot | Fold value approx / full | Open approx | Open full | TV (worst class) |
|---|---|---|---|---|
| 6-max 20bb bubble BTN | 20.008 / 20.001 | 53.1 / 22.7 / 24.2 | 53.0 / 22.6 / 24.4 | 0.45% (AQo 5%) |
| 6-max 20bb bubble UTG | 20.013 / 20.004 | 82.8 / 16.6 / 0.6 | 82.9 / 16.4 / 0.7 | 0.51% (77 10%) |
| 9-max 30bb bubble UTG | 30.004 / 30.002 | 84.5 / 15.5 | 84.5 / 15.5 | 0.08% |
| 9-max 30bb FT BTN | 30.053 / 30.014 | 58.6 / 41.4 | 57.5 / 42.5 | 1.17% (K3o 32%) |
| 9-max 60bb FT BTN | 60.023 / 60.012 | 52.3 / 47.7 | 52.1 / 47.9 | 0.28% |
| 8-max 20bb FT HJ | 20.131 / 20.057 | 79.5 / 20.5 | 78.4 / 21.6 | 1.11% (JTs 21%) |
| 9-max 15bb FT UTG | 15.144 / 15.071 | 90.2 / 9.6 / 0.2 | 89.0 / 11.0 / 0.0 | 1.59% (KJs 33%) |
| 9-max 15bb FT HJ | 15.132 / 15.065 | 81.8 / 14.3 / 3.9 | 80.2 / 15.3 / 4.5 | 2.11% (55 29%) |
| 9-max 15bb FT BTN | 15.099 / 15.044 | **63.0** / 22.6 / 14.5 | **59.4** / 23.8 / 16.8 | **5.01% (A9o 69%)** |

Responder nodes inherit this through the opener's range: TV up to 5.8% (BB vs the HJ raise, 15bb FT) and 3.3% (BB vs the BTN raise, 15bb FT). The SB is exact (no later openers).

**Bias.** The approximate fold value is too high in every spot. Later openers playing chipEV are too loose under ICM, so the folded seats gain from their confrontations (ladder equity). Folding is therefore over-valued and the ICM opener comes out **too tight**. The size is negligible on the bubble and early, but at final tables ≤ 20bb it reaches 1–3.6 points of opening frequency and flips individual hands.

Side note: the approximate chain's values for the other seats are far off (for example the BB's 14.484 vs 14.656). They do not enter opener k's solve, which only reads `foldValue[k]`, but nothing should reuse them.

**Fix.**
- Copy: add the direction to the ICM bullet: "… giá trị fold của người open hơi cao → range open ICM hơi chặt hơn (≤ 1 điểm % ở bubble, tới ~4 điểm % ở bàn cuối ≤ 20bb)".
- Compute: the full chain is cheap at final tables, where ICM over 9–10 players is fast; the 15bb FT runs including full chains took a few seconds in total. Make it the default whenever `playersLeft ≤ 2 × tableSize`, or offer it as an option. Cache the later ICM openers per ICM game the way the payoffs are already cached.

### P-3 (minor): the ICM copy says "stack mọi người bằng nhau", but only the table is uniform

`gameFromSettings` builds the field from `settings.avgStackBb` (the stage's average stack), not from the chosen stack. A 20bb table is therefore short against the field, which strongly affects bubble ICM.

**Fix:** "stack mọi người ở bàn bằng nhau (= stack đang xem); các bàn khác theo stack trung bình của Thiết lập giải (X bb)". Show X.

### P-4 (minor): the EV column in ICM is labelled "bb", but the units are bb-equivalents

The Detail header says "EV ICM (so với fold)" and `fmtEvBb` prints "+0.12bb". The exploitability line correctly says "bb tương đương (ICM)".

**Fix:** use "EV ICM (bb tương đương, so với fold)" or a tooltip. In the glossary, say that bb-eq means prize-pool share ÷ the value of an average bb at this table (`chipValue`).

### P-5 (minor): the merged-field flag is computed but never shown

`PreflopIcmInfo.approx` (`payoff.approx()`) is plumbed through `preflopService` but not used in `PreflopStudy.tsx`. Push/fold shows it: MultiPushFold.tsx:173 and StudyTab.tsx:303.

**Fix:** show the same note ("ICM: field đã đơn giản hoá (xấp xỉ)") when `res.icm.approx` is set.

### P-6 (minor): the comparison line compares percentages of different ranges, and the docs give the wrong reason

**The comparison line.** For nodes after the opener's action (vs 3-bet, vs responder jam, vs 4-bet), `icmComparison` compares the % of each model's own reaching range, and those ranges differ. For example, at 9-max 30bb bubble, UTG vs BB's 3-bet: fold 74.9% of the ICM opening range vs 59.8% of the chipEV range. Readers may take this as "same hands, different action".

**Fix:** add "(% của range đến được tình huống trong từng mô hình)" to the line, or add a second figure over the same hands.

**The docs and test comment.** These say "equal stacks: the caller's risk premium is the larger one". With equal stacks the bubble factor between the two players is the same. The asymmetry comes from fold equity: only the jammer can win without a showdown.

**Fix:** reword it in docs/PREFLOP.md §9.5 and tests/b44b-icm.test.ts:89: "stack bằng nhau: cả hai cùng rủi ro bị loại, nhưng chỉ người shove có fold equity, nên ngưỡng equity để call tăng mạnh hơn nhiều".

### P-7 (minor, cosmetic): EV fallback for hands that cannot reach the node

`publish`'s `cond` fallback for unreached responder hands uses `uSteal[j]` as the fold EV under ICM, but the real fold value is the continuation (`contJ` / `contR`). It only affects EVs of hands that cannot reach the node, which are shown greyed out, so this is cosmetic.

**Fix:** use the per-h continuation, or NaN (shown as "—").

## Copy and terminology (question 4)

- "Mô hình: chipEV / ICM (so sánh với chipEV)", "Đang giải ICM… (tính giá trị fold theo ICM)" and the off-reasons are clear and honest.
- The note "vị trí open sau giữ chipEV (xem 'Vì sao xấp xỉ?')" discloses the approximation. It needs the direction of the bias (P-2) and, more importantly, the SRP limitation (P-1).
- The notice "<stage>: đang xem chipEV — chọn Mô hình ICM bên dưới để tính ICM." is good. Consider defaulting to ICM on the bubble and at final tables when it is available. Showing chipEV first on a stone bubble teaches the wrong ranges (6-max 20bb BB vs a jam: 26.7% vs 6.3%).
- "Đổi ≥ 20% so với chipEV" (ringed cells): good. The tooltip could say it is total variation of the action mix.

## Ideas (not bugs)

1. **Show bubble factor and risk premium per spot.** For a calling node, show the break-even equity in chipEV vs ICM (for example "BB cần 38% equity (chipEV) → 58% (ICM)"). This is the single most useful ICM teaching number, and `outcome` already exists in push/fold.
2. **Full ICM chain toggle** ("chính xác hơn, chậm hơn"), cheap at final tables (P-2).
3. **Cost of the chipEV play under ICM.** For each hand, show the ICM EV lost by playing the chipEV strategy. This feeds directly into B-45 drills ("you played chipEV ranges on the bubble: −x bb-eq").
4. **Uneven stacks (B-48)** are where ICM teaching really pays off: covering vs covered, short-stack pressure. Uniform stacks hide the main ICM lesson, the big stack's pressure on mid stacks.
5. A **stage presets strip** (near bubble / stone bubble / ITM / FT bubble / FT) with a one-click chipEV↔ICM swap at the same node, so students can see how ranges move as the bubble gets closer.
