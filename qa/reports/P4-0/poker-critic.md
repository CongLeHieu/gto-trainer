# P4-0 poker-critic: heads-up river postflop solver

Scope: `crates/postflop/src/{game,solver,eval}.rs`, `src/lib/postflop/postflop.ts`, `src/components/PostflopLab.tsx`, `docs/POSTFLOP.md`.
Ran `cargo test --release` (11 passed, 1 ignored) and `npx vitest run tests/postflop.test.ts` (7 passed). My probes are in `qa/scripts/p40-poker-critic.test.ts` (`npx vitest run qa/scripts/p40-poker-critic.test.ts`).

## Verified correct (measured)
- **Payoffs and ties**: when the board plays (`Ah Kh Qh Jh Th`), EV comes out 5.0000 / 5.0000 on pot 10 and exploitability is 0.0003%. Fold, showdown and tie payoffs (`solver.rs:441-447`) are constant-sum, so EV_OOP + EV_IP = pot.
- **Theory check (half-pot polarised game, not in the repo's tests)**: QQ vs KK+JT, bet 0.5 pot, all-in. The solver gives KK bet 3.000 combos and JT bluffs 1.002 combos (theory 1.0 = b/(P+b) x value). OOP folds 0.333 / calls 0.667 (theory P/(P+b) = 2/3). Root EV for IP is 2.105, which matches the hand calculation 3 x 13.33 / 19.
- **Card removal**: the `compat_totals` identical-combo correction (`game.rs:167-178`) and the sorted-sweep showdown sums are right. Brute-force parity is already tested, and the EV normaliser `compatible_pairs` agrees with the polarised-game EV above.
- **Tree**: OOP acts first. Check-check goes to showdown, and OOP check then IP bet lets OOP check-raise. Raise count is correct: `max_raises = 2` gives bet, raise, re-raise, then call or fold only. Raise sizes are measured on the pot after calling (Pio convention). The all-in threshold uses the pot after a call (`game.rs:211`), and sizes that land on the same amount are merged.
- **Exploitability**: `(BR_OOP + BR_IP - pot) / 2 / pot` (`solver.rs:525-528`) is the standard metric (same as b-inary postflop-solver's "% of pot"). The best response takes the max per hand at the traverser's own nodes, and the opponent plays its average strategy. Correct.
- **Evaluator**: the port matches `evaluator.ts` on 20k random hands (existing test). Two trips count as a full house, wheel and steel wheel are handled, and a flush is checked before a straight.
- **Default lab spot** (`Ks 8h 5d 2c 7s`, pot 12, stack 18, SPR 1.5): 150 iterations to 0.076% pot, 33 ms in Node. The strategy looks plausible:
  - OOP checks 91% and its leads are polarised (64s is all-in 60% of the time).
  - After OOP checks, IP bets 75% pot 20% and all-in 24%. Sets and straights bet big (96s all-in 74%, 88 all-in 66%), KK splits between 75% and all-in, and AKo and A8s check back.
  - IP bluffs with the hands that have no showdown value (43s all-in 99%, JTs mixed).

## Findings

### P-1 (major, copy/model mismatch): all-in is always added as an extra bet/raise size
`game.rs:212` always appends `max_to` to the bet/raise list. Probe: OOP sizes `[33%]`, pot 10, stack 100 gives root actions `check, bet 3.3, allin 100`, so the tree has a 10x-pot shove the user never asked for. The lab says "chỉ có các size cược bạn chọn" (`PostflopLab.tsx:385`, `docs/POSTFLOP.md` "chosen sizes only"), which is not true. At deep SPR this changes both strategy and EV compared with the same tree in Pio/GTO+, and it adds a node to every branch.
**Fix**: make it a config flag (`add_allin`, which could default on only when SPR is at or below about 3 or so, like GTO+'s "add all-in" threshold). Add an "Thêm all-in" checkbox in the lab, or at least change the copy to "các size bạn chọn + all-in".

### P-2 (major, pedagogy): per-hand EV shown at every node is the root EV
`classMix` shows `hands[h].ev`, which is the EV at the root under the average strategy (`solver.rs:538`, `postflop.ts:231,246`), in every grid tooltip, even at deep nodes. Example: in "OOP check, IP all-in 18 bb", a student reads "EV x bb" as the value of call vs fold, but the number is the value from the start of the river. The footnote (`PostflopLab.tsx:481`) discloses this, but tooltips are what people read. Root EV also mixes in the probability of reaching the node.
**Fix**: export per-node, per-hand counterfactual values divided by the opponent's compatible reach at that node, plus the EV of each action. Show "EV tại nút này" and the EV of each action, the core study view in Pio/GTO Wizard. Until then, rename the tooltip label to "EV gốc river".

### P-3 (minor, rules): raise sizes are not held to the minimum legal raise
`game.rs:199-200` raises to `x[opp] + s x (pot after call)` with no min-raise check. Probe: facing a 10 bb pot-size bet, a 10% raise gives `raise:13`, an increment of 3 when the rules require at least 10. The lab accepts any size above 0 (`PostflopLab.tsx:289`). Any raise size of 1/3 or more of the pot after calling is always legal (the smallest legal size is b/(P+2b), below 1/3), so the default of 100 is fine.
**Fix**: use `to = max(to, x[opp] + (x[opp] - x[player]))` when the stack allows, otherwise go all-in, then dedupe. Add a regression test.

### P-4 (minor, algorithm/docs): DCFR discounts are shifted by one iteration
`solver.rs:363-367` uses `t = iterations + 1` to discount what was accumulated through iteration t-1. Brown & Sandholm use t-1 there: (t-1)^α/((t-1)^α+1) and ((t-1)/t)^γ. Convergence is unaffected in practice (tests and probes reach 0.005-0.08%), but the doc comment and `docs/POSTFLOP.md` ("α = 1.5, β = 0, γ = 2") describe it as exact.
**Fix**: use `t = self.iterations as f64` (so iteration 0 discounts nothing), or document the variant.

### P-5 (minor, copy): "Size raise (% pot)" means % of the pot after calling
`PostflopLab.tsx:400`. Players type "100" expecting a pot-size raise. That is what they get (Pio convention), but the label should say it, e.g. "Size raise (% pot sau khi call)". The UI also sends one raise list to both players (`PostflopLab.tsx:349`) while the engine supports separate lists per player. Fine for now, but say so.

### P-6 (minor, copy): "Stack còn lại" is really the effective stack
`game.rs:190` assumes both players have `stack` behind. The label at `PostflopLab.tsx:393` should be "Stack hiệu dụng (bb)", or "Stack hiệu dụng còn lại".

### P-7 (minor, polish): "33" means 0.33, not 1/3
`PostflopLab.tsx:291`: a 33% bet into 12 bb shows "Bet 3.96 bb". It is cosmetic, but players expect 4 bb. Map 33 and 66 to 1/3 and 2/3, or allow fractions like "1/3".

### P-8 (minor, data meaning): exported `equity` is against the opponent's root range
`solver.rs:538-553`. The equity is computed against the full river range, not the range that reaches the node. The UI does not show it today. If it is surfaced later, it must use the reach at the node, or it will mislead exactly where it matters (bluff-catching vs a polarised range).

### P-9 (minor, content): the default spot does not say what line it represents
The default ranges are plausible but unexplained: OOP has no AK/KQ/KJ, both players hold the same sets, and SPR is 1.5. Add one line of context such as "ví dụ: BTN vs BB pot đơn, ~40bb, river", or offer 2-3 named presets. That helps the MTT audience and makes it obvious that the ranges are hand-typed approximations.

## Honesty / labels
The approximations are labelled clearly: "bản thử", river only, ranges typed by hand, chipEV with no ICM, "không phải lời giải GTO đầy đủ" (`PostflopLab.tsx:382-386`). The only false claim is P-1, "chỉ có các size cược bạn chọn". The Vietnamese terms are fine: "độ lệch khỏi cân bằng (exploitability)", "vòng", "Gốc". "vòng lặp" would be more precise than "vòng" for iterations.

## Ideas
- EV per action and per node, with combo counts, in the grid (see P-2), plus a filter by hand category (nuts / value / bluff-catcher / air) on the river.
- Show the solved range (combos and %) reaching each node, and a "blocker" view (how removing a card changes call/bluff frequencies).
- A quiz mode on top of solved river spots ("you have JTs here: check / bet 75 / all-in?"), scored by EV loss like the push/fold drills.
- When ICM terminals arrive (POSTFLOP.md step 2), compare the chipEV and ICM solves side by side (bubble risk premium on calling river shoves). This is the most MTT-relevant next step.
- Make all-in and the all-in threshold configurable (P-1). Add "donk/lead: none" so OOP can be restricted to checking, as in common sims.
