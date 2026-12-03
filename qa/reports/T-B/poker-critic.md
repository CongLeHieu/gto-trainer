# T-B poker-critic: RNG mode, timebank, Cấp 3–4

Branch `feat/T-B-rng-timebank` (worktree `/home/user/wt-T-B`), commit 1961bf6. Read-only audit. I did not edit `src/`.

Scripts (both use the shipped tie matrix and the GG 1,000-entry preset, nodes = open + call, with Cấp 3 config):
- `qa/scripts/pc-TB-mixed.ts [spotsPerStage]` (run with 4 spots per stage = 40 drill nodes and 8,000 Cấp 3 deals, about 90 s). It reports mixed classes per node and their EV gaps, the realised mixed-deal share, and frequency drift against a 10× tighter solve. It also simulates three player types through `adaptStep`.
- `qa/scripts/pc-TB-conv.ts` (8 games, about 8 min). Each game is solved at exploitability targets 0.0008 / **0.0002 (the drill's STUDY_SOLVE)** / 0.00005 / 0.00002. For every class the drill calls mixed, it prints the frequency and the EV gap at each target.

## Summary of answers

1. **Mixed definition.** The intent is right, but the guard does nothing: the 0.30bb gap guard never fired (0 classes in 40 nodes had 10–90% with |diff| ≥ 0.30bb). The real problem is the frequency itself. About 54–67% of the classes the drill calls "mixed" become pure, or flip their majority action, when the same game is solved tighter (P-1). The 25% mixed dealing is achievable and does not come up silently empty. 53% of nodes have at least one mixed class (median 1, p90 3, max 6), and 15% of all Cấp 3 deals were mixed hands. On the other 47% of nodes the roll is shown but can never matter.
2. **RNG grading.**
   - "Against the roll = at least Inaccuracy" is not fair while the frequencies are this noisy. An EV-perfect player who ignores the roll gets Inaccuracy on 39% of mixed deals (P-1).
   - The rule itself is correct: roll < T means shove/call, and P(play) = T/100 ≈ freq. This matches the common convention that a low roll means the aggressive action. However, the student is never told the rule before answering (P-3).
   - The honest note is partly inaccurate. Gaps of 0.051–0.078bb were measured. The definition allows up to 0.30bb. "Every node has a few mixed hands" is false for about half of nodes. "Convergence error" understates the problem (P-2).
3. **Timeout as the worse-EV action.** Grading a timeout at least Inaccuracy is sound and stops users from waiting out fold hands. Counting timeouts as hard decisions is also sensible, but the gate barely reacts to them: 20% timeouts gives only 1% demotions in 150 decisions. Timeouts also mix fictitious actions into the EV-loss stats (P-5).
4. **Cấp 3/4 gates.** Reusing the Cấp 2 thresholds means Cấp 3 → 4 tests nothing about RNG or speed. A player who ignores the roll is promoted in 100% of runs (P-4). Cấp 3 differs from Cấp 2 on about 15% of hands. Cấp 4 does train something new (speed).
5. **Copy.** It is mostly good. The main fixes are stating the RNG rule up front, correcting the note, and a contradictory "Best … mất 0.02bb" line (P-2, P-3, P-6, P-7).

## Findings

### P-1 (critical): RNG mode grades students against non-converged solver frequencies
**Evidence.**
- `pc-TB-mixed.ts`: the drill solve (target 0.0002) was compared with a 10× tighter solve (target 0.00002, cap 20,000) of the same games. Over 26 mixed classes, the median |Δfreq| was 0.10, p90 0.50 and max 0.87. In **14 of 26** the majority action flipped or the class stopped being mixed. Examples: bubble K5s 0.88 → 0.00, Q8s 0.40 → 0.00; early Q8o 0.63 → 0.08; itm 82o 0.58 → 0.08; FT 84s 0.75 → 0.96.
- `pc-TB-conv.ts` traced the frequencies across targets 0.0008 / 0.0002 / 0.00005 / 0.00002:
  - FT call T5o: 0.75 / **0.29** / 0.07 / 0.03, diff −0.038bb
  - FT call J4o: 0.87 / **0.33** / 0.08 / 0.03
  - FT call ATs: 0.27 / **0.78** / 0.94 / 0.98
  - itm call A3o: 0.58 / **0.13** / 0.03 / 0.01
  - bubble open 96s: 0.82 / **0.46** / 0.12 / 0.09
  - Only 5 of the 15 drill-mixed classes (QJo, KQo, ATo, A5s, 63o) were still in 10–90% at the tightest target. The rest drift monotonically toward pure. Fictitious play's *average* strategy still carries its early best responses, so near-indifferent hands converge slowly and with a bias.

**Consequences.**
- With T5o at "solver call 29%", a student who folds on roll 12 is graded **Inaccuracy, "Sai tần suất … nên call"**. Yet folding is EV-best and the converged solver folds 97%.
- `pc-TB-mixed.ts` player simulation:
  - EV-best player (always the higher-EV action, ignores the roll): 61% Best/Correct on mixed hands, so **39% of their mixed deals are graded Inaccuracy**.
  - Solver-majority player: 70%.
  - That is about 6 extra Inaccuracies per 100 Cấp 3 hands for near-perfect play.
- The "Đúng tần suất x/y" stat therefore partly measures solver noise.

**Fix** (any one; the first two are cheapest):
- (a) Do not floor "against the roll" at Inaccuracy. Keep the EV grade, which is Correct or Best for these gaps (all < 0.08bb measured), and show the frequency result only as the "Đúng/Sai tần suất" tag and stat.
- (b) Accept a tolerance band: count the answer as followed when |roll − T| ≤ 15, or treat the roll as decisive only when T is not within, say, 0.15 of a converged estimate.
- (c) Make the mixed status stability-aware. The solver exposes the frequency from two checkpoints (e.g. the average over the last half of the iterations vs the full average), and a class counts as mixed only if both are in 10–90% and agree within 0.10. Otherwise grade it as pure.
- (d) Solve RNG spots to a tighter target. This is probably not affordable client-side given B-22.

Whichever is chosen, add a regression test with a fixture where FP's frequency is still drifting.

### P-2 (major): The honest note (RNG_NOTE) is inaccurate in three places
**Evidence.**
- "EV hai hành động ở đó chênh < 0.05bb" (the EV gap is under 0.05bb): `pc-TB-mixed.ts` found all 40 mixed classes under 0.04bb (p50 0.004, p90 0.016). However, `pc-TB-conv.ts` found drill-mixed classes at **0.071bb** (ATs), **0.061bb** (J3o) and **0.051bb** (J4o). The definition admits up to 0.30bb.
- "mỗi node chỉ vài tay sát ngưỡng là hỗn hợp" (every node has a few mixed hands): 47% of nodes have **no** mixed class (bubble 6/12, itm 5/12, FT 6/12 with at least one).
- "tần suất solver có sai số hội tụ" (the solver frequencies carry convergence error): per P-1, most of the mixed frequencies are not near-equilibrium values at all.
- The 0.30bb guard never fired in 40 nodes, so it does not do the guarding the spec describes.

**Fix.**
- Either tighten the mixed gate to `EV_TIE_BB` (0.05bb) so the "< 0.05bb" claim holds by construction, or reword it to "thường < 0.05bb" (usually < 0.05bb).
- Suggested text: "Push/fold Nash gần như thuần: khoảng một nửa số node không có tay hỗn hợp nào, các node còn lại thường chỉ 1–3 tay. EV hai hành động ở đó gần như bằng nhau, và tần suất solver của các tay này chưa hội tụ hẳn (có thể lệch vài chục %). RNG ở đây để luyện kỷ luật tần suất, không phải để kiếm thêm EV."
- Adjust the wording to whichever fix P-1 takes.

### P-3 (major): The RNG rule is never stated before the answer
**Evidence.**
- The spot shows only "RNG: **37**" (`DrillTab.tsx:710`).
- The toggle note (RNG_NOTE) does not state the convention.
- "roll < T → shove/call" first appears in the feedback after the answer. A student who uses the opposite convention, which some tools and coaches use, will be "Sai tần suất" on about every mixed hand with T ≠ 50.
- The rule itself is correct: T = round(100·f) and P(roll < T) = T/100, so the rounding error is ≤ 0.5%.

**Fix.**
- Show it on the spot, e.g. "RNG: **37** (thấp → shove)" (low → shove), or "call" at call nodes.
- Add one sentence to the toggle note: "Tay hỗn hợp: shove/call nếu RNG < tần suất solver (%), ngược lại fold." (Mixed hands: shove/call if RNG < solver frequency (%), otherwise fold.)

### P-4 (major): The Cấp 3 → 4 gate does not test what Cấp 3 adds
**Evidence.** `pc-TB-mixed.ts` simulation: 400 runs of 150 decisions starting at Cấp 3, drawn from 8,000 real Cấp 3 deals.

| Player | Hard Best/Correct | Promoted |
|---|---|---|
| Follows the roll perfectly | 100% | 100% |
| EV-best, ignores the roll | 94% | 100% |
| Chart majority | 95% | 100% |

Each player is promoted at the first gate check (about 20 hard hands). Cấp 3's other change, hardShare 0.8 → 0.9, is negligible. Cấp 3 behaves exactly like Cấp 2 on about 85% of its hands, because only 15% of deals are mixed. In practice, Cấp 3 is a pass-through about 22 hands long.

**Fix.**
- Promote 3 → 4 on what Cấp 4 needs: speed. The stopwatch already records `ms` at Cấp 3, so require, for example, a median decision time ≤ 8 s over the window in addition to the hard-hand gate.
- If P-1 is fixed with (c), also require "Đúng tần suất" (follows the frequency) ≥ 70% on ≥ 8 mixed hands.
- Optionally require a minimum number of decisions at the level (e.g. 50).
- State in `levelDesc` what Cấp 3 adds: "RNG trên ~15% tay" (RNG on about 15% of hands).

### P-5 (minor): The timeout gate barely bites, and timeouts are mixed into the EV-loss stats
**Evidence.**
- A Cấp 4 player who follows the roll perfectly but times out 10% / 20% of hands has 89% / 78% hard Best/Correct. They are demoted in **0% / 1%** of runs. Demotion needs roughly ≥ 45% timeouts.
- The grading rule itself is sound. A timeout is the worse-EV action and at least Inaccuracy, which removes the incentive to let clear fold hands time out. With two actions it simply means "the wrong answer".
- However, the recorded loss is the loss of a hand never played. A timed-out 72o is stored as a shove 72o (often a Blunder of several bb) and feeds bb/100, EV accuracy, the history and "worst hands".
- In real online play a timeout folds, so the EV damage of a timeout is "fold", not "the worse action".

**Fix.**
- Keep the grade. In the session report and stats, show EV lost "không tính hết giờ" (excluding timeouts) next to the total, or report timeout EV on its own line.
- At Cấp 4, add a separate demotion trigger: timeouts ≥ 20% of the last 30 → back to Cấp 3 ("tắt timebank" (timebank off)).

### P-6 (minor): Following the roll shows "Best" next to "mất x bb"
**Evidence.** On a mixed hand where the roll's action is the lower-EV one, `rngScore` sets the grade to Best but keeps `lossBb` (by design). The feedback then reads "**Best** … bạn chọn call; tốt nhất là fold — mất 0.02bb" (you chose call; the best is fold, lost 0.02bb). The line contradicts its own badge.

**Fix.** When `rng.mixed && rng.followed`, change "tốt nhất là" to "EV cao hơn một chút là" (slightly higher EV is), or drop the loss part and leave the RNG line to explain it.

### P-7 (minor): Copy and terminology
- `TIMEOUT_LINE` and the toggle note say "hành động tệ nhất" (the worst action). With two actions, "hành động tệ hơn (theo EV)" (the worse action, by EV) is more accurate. It also matches the spec's "worse-EV".
- Timeout on a mixed hand: the feedback shows both "Hết giờ …" and "Sai tần suất: RNG 37 → nên shove …". "Sai tần suất" (wrong frequency) blames a frequency choice that never happened. Fix: on a timeout show "RNG 37 → lẽ ra shove" (RNG 37 → should have shoved) without "Sai tần suất".
- Promotion banner: "Lên Cấp 3 — Nâng cao: chế độ RNG — tay hỗn hợp chơi theo tần suất." has three em dashes. Suggest "Lên Cấp 3 — Nâng cao: bật chế độ RNG (tay hỗn hợp chơi theo tần suất)."
- "Tay thuần — RNG không đổi hành động" (pure hand, the RNG does not change the action) shows on about 85% of RNG hands. That is fine, because it hides which hands are mixed, but it could be shortened to "Tay thuần (RNG không áp dụng)" (pure hand, RNG not applied).
- Correct as written: "Chế độ RNG (tay hỗn hợp chơi theo tần suất)", "Chế độ tốc độ", "Timebank 8 giây", "(tạm dừng)", "Đúng tần suất x/y tay hỗn hợp", "Thời gian TB", "Hết giờ: n", "Xuống Cấp 2 — Trung bình: tắt RNG.", and the replay note (no timebank, new roll).

### P-8 (minor): An 8 s clock includes reading a fresh 8-handed random-stack spot
Every Cấp 4 hand is a new table with random stacks, a stage and positions. The clock starts at card render, so reading the situation uses the same budget as the decision. This is reasonable for "Chuyên gia", but the first hands after promotion will time out mainly while reading. Suggestion: as a policy choice, start Cấp 4 at 10 s for the first window, or add a short read delay (e.g. 1.5 s) before the clock starts. Check this against the `ms` data the stopwatch now collects at Cấp 3 (median and p90 of decision time) before choosing.

## Checked and fine
- **Roll.** `drawRoll` is uniform over 0–99. The roll is drawn when the hand is shown and displayed for every hand, so it reveals nothing. The threshold is round(100·f). For f = 0.10 → T = 10, P(play) = 0.10.
- **Mixed deals.** They are flagged `hard: true`, and every mixed class lies within HARD_BB, so the gate's hard set is consistent. `ev_loss_bb` keeps the true loss, so EV accuracy is unchanged in RNG mode.
- **Timeouts.**
  - On an exact tie the worse action is fold.
  - A timeout on a mixed hand counts as "not followed".
  - A timeout on any hand is counted once in the gate (`h || t`).
  - Replays have no timebank, and an RNG replay gets a new roll.
- **Dealing.** The 25% mixed share is realised. Within nodes that have mixed classes, about 28% of deals are mixed, because the level's hard dealing also draws them. Overall it is 15% of Cấp 3 deals.

## Ideas (not bugs)
- **Frequency-answer mode.** Instead of a roll, ask "bao nhiêu % shove?" (what % do you shove?) for borderline hands and score the distance to the solver frequency, with the same convergence caveat. Pair it with the range-paint mode from B-6.
- **Stability-tagged charts.** Show the solver frequency with a ± from the last-half vs full average in Study as well, so students see which cells are noise.
- **Speed analytics.**
  - Decision-time distribution per node type and per grade, e.g. "slow but correct" vs "fast and wrong".
  - Flag hands answered in < 1 s that were wrong (autopilot leaks).
  - Show a per-hand time column in the session report.
- **Progressive timebank.** 15 → 10 → 8 → 5 s as the speed stats improve, instead of a fixed 8 s.
- **ICM pressure at speed.** At Cấp 4, bias dealing toward bubble/ITM call nodes. That is where real players misclick under time pressure (cf. B-31: a per-node-type level).
