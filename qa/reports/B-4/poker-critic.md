# Poker-critic — QA round B-4 (Nash push/fold charts)

Scope: `src/lib/nash-charts.json` via `src/lib/nashChart.ts`, `src/components/NashChart.tsx`. Measured with scripts in `qa/scripts/`:
`pc-B4-charts.ts` (decode + key hands + HU), `pc-B4-hu-vs-hrc.ts` + `pc-B4-hrc-hu.json` (published HU tables from holdemresources.net/hune),
`pc-B4-stability.ts` (rebuild at 10x tighter target, diff), `pc-B4-gaps.ts` (per-stack frequencies), `pc-B4-gapplus.ts`.

## Verdict
The method is sound and the HU / SB-vs-BB part is correct. Measured against the published HoldemResources HU push/fold tables:
- **HU, no ante, push:** 141/166 cells match exactly once the reference is floored to the 0.5bb grid, 159/166 are within 0.5bb, and the mean |Δ| is 0.11bb. The 3 cells off by more than 1bb (T8o, 84s, 64s) are boundary or non-monotone hands.
- **HU, no ante, call:** 149/169 exact, 168/169 within 0.5bb, mean |Δ| 0.06bb.
- **HU, 10% ante:** push 140/166 exact, mean |Δ| 0.12bb; call 146/169 exact, 1 cell off by more than 1bb (Q9s 17 vs 18.5).
- **Aggregates and internal consistency:** at 10bb HU the SB shoves 58.7% and the BB calls 37.3%, which matches the well-known Nash numbers. The SB row of the 9-max no-ante chart is identical to the HU chart, and so are its gaps (85s 74s 64s 63s 53s 43s, the same family as HRC's 63s/53s/43s).
- **Call charts:** they are stable. Re-solving at a tighter target changes no call cell by ≥2bb.

The weak part is the **early-position opener rows**. Their values are not converged at the shipped target, and non-monotone hands are shown in a misleading way. No published multiway (9-max) Nash reference could be scraped, so multiway values are checked only for internal consistency and convergence, not against an external chart.

Key hands, max shove stack (bb), 9-max:

| | 22 | A2o | K9s | Q7s | 76s |
|---|---|---|---|---|---|
| UTG, BB ante 1bb | 8 | 5.5 | 13.5 | 4.5 | 4.5 |
| BTN, BB ante 1bb | 20+ | 20+ | 20+ | 15.5 | 20+ |
| SB, BB ante 1bb | 20+ | 20+ | 20+ | 20+ | 20+ |
| UTG, classic 12.5% | 8.5 | 6 | 14.5 | 5 | 5 |
| UTG, no ante | 4 | 3 | 7.5 | 2.5 | 2.5 |

All of these look plausible for chipEV with a single caller.

## Findings

### P-1 (major) Opener values for marginal hands are not converged at the shipped target (0.002bb)
Evidence: I rebuilt the shipped setups at a target of 0.0002 (`pc-B4-stability.ts`).
- **9-max no ante, push:** 230/1352 cells change; 27 change by ≥2bb. Examples: UTG A3s 4→16, UTG+2 A3s 5.5→20+, LJ A3s 7→20+, UTG 99 15.5→12.5, UTG+2 99 20+→16.5, LJ AJo 20+→17.5, HJ KJo 12.5→17, CO K8s 8→13.5.
- **9-max BB ante, push:** 127 cells change; 17 change by ≥2bb. Examples: UTG A3s 7.5→20+, UTG+1 A5s 11.5→20+, UTG+1 AJo 20+→18, HJ K8s 10→16.5, CO Q8s 15→19.5.
- **Per-stack frequencies (UTG, no ante, 16bb):**

  | target | A3s | 99 |
  |---|---|---|
  | 0.002 | 0.20 | 0.45 |
  | 0.0005 | 0.46 | 0.26 |
  | 0.0002 | 0.70 | 0.11 |
  | 0.00005 | 0.92 | 0.03 |

  At 0.00005 the solve stopped at the 1000-iteration cap (`converged=false`). These frequencies are still drifting monotonically, so the ≥50% threshold is reading solver noise, not the equilibrium.

The EV at stake per hand is small (these hands are near-indifferent). But the chart shows the numbers as crisp, and a student will memorise "A3s UTG = 4bb" when the model says it is a shove at 15–20bb.

Fix:
- Regenerate the shipped file at target ≤0.0002 with `maxIterations` around 3000. Generation is offline, so a few minutes is fine.
- Better still, classify cells by the EV margin of shove minus fold, not by frequency. Show hands with |EV margin| < ~0.02bb at the boundary stack as "≈ indifferent", for example with a hatched cell.
- For on-demand charts, keep 0.002 but say that boundary cells are approximate.
- Add a test that a sample of shipped boundary cells is unchanged by a tighter solve (within 0.5bb).

### P-2 (major) Non-monotone cells: the "largest stack" convention hides big fold bands, and "20+*" contradicts itself
Evidence:
- **Count:** 177 gap cells across the 6 shipped charts; 28 of them display "20+*" (`pc-B4-gapplus.ts`).
- **Example, 9-max no ante, UTG A5s (shipped target):** shoves (≥0.5) at 1–5bb and 11.5–16bb, folds 5.5–11bb (frequency 0.01–0.47) and 16.5–18bb, then shoves again at 18.5–20bb. The cell shows "20+*".
- **Tooltip:** it then reads "UTG shove ở mọi stack 1–20bb — không đơn điệu (*): có stack nhỏ hơn mà solver không chơi". That says "every stack" and "not at some stacks" in the same sentence.
- **Other examples:** 9-max BB ante UTG A5s and A4s are both "20+*" while A6s–A9s are ≤ 8.5. With the classic ante, UTG+1 AJo and 55 are "20+*".
- **Model or bug?** At the tight target the wheel-ace pattern (shove deep, fold at 7–11bb) is real in this model: A5s is 0.99 at 12 and 16bb, 0.00 at 8bb. It is a genuine blocker effect, but a single number cannot express it.

Fix:
- Store the in-range intervals for gap cells (a 39-bit grid mask per cell, or explicit intervals) and show them HRC-style, e.g. "A5s: ≤5, 11.5–20+".
- Use the lowest contiguous stack, not the largest, as the cell number. "Shove at every stack ≤ S" is then always true, and the deeper islands go in the footnote.
- At minimum, fix the tooltip wording for the CHART_PLUS + gap case.

### P-3 (minor) No warning that pure push/fold above ~12–15bb is a restricted game
Evidence: the 20bb cap means many deep cells. With a 1bb BB ante at 20bb, SB shoves 55.4% and BTN 33.9%; HJ, CO and BTN have dozens of "20+" cells. HRC's own HU page warns that push/fold is "recommended up to around 10bb" and that using it above 20bb "is almost certainly a bad idea". The UI says "mô hình đơn giản hoá" but does not say that real 15–20bb play (min-raise, limp, raise/call) beats these shoves.

Fix: add one sentence to "Cách đọc": "Trên ~12–15bb, open-raise/limp thường tốt hơn shove; chart chỉ đúng trong trò chơi chỉ shove/fold". Optionally shade the 16.5–20+ colour bins as "ngoài vùng push/fold thực tế".

### P-4 (minor) The single-caller model is not quantified for early seats
Evidence: UTG in 9-max has 8 players behind, and the model forbids overcalls (disclosed in the UI). I did not measure the effect because no published multiway chart was available. It is the most likely source of differences from HRC/ICMIZER 9-max charts for early seats.

Fix: keep the disclosure, and add "khác HRC/ICMIZER (cho phép nhiều người call) chủ yếu ở UTG–LJ".

### P-5 (minor) The 8-max BB-ante chart duplicates the 9-max one; the doc comment undersells which hands have gaps
Evidence:
- For no ante and for BB ante, every row of the 8-max chart equals the 9-max row one seat later (UTG+1→UTG ...), for both push and call. With uniform stacks a fold-to opener only sees the players behind, and the pot does not depend on table size, so this is correct. It does mean the two shipped 8-max charts add no information. Only the classic-ante charts differ.
- The `nashChart.ts` header says gaps are "mostly suited / connected hands", but flagged gaps include pairs (99, 55, 44, 33, 22) and broadways (AJo, KJo, JTo).

Fix: say "8-max = 9-max bỏ UTG (BB ante / không ante)" in the UI, or drop those two from the shipped set. Correct the comment.

### P-6 (minor) There is only a BB call chart
Evidence: the call chart covers only BB facing an opener (everyone in between folded). SB calling a BTN shove and BTN calling a CO shove are frequent MTT spots and are already in the solver output (`call[k][j]`).

Fix: add a "Người call" selector (SB/BB/any later seat) that reads `r.call[k][j]` in `buildNashChart`. The cost is the same solves.

## Ideas
- **HRC-style footnotes for gap hands.** List every * hand under the grid with its intervals, together with the P-2 fix.
- **"Mixed / indifferent" shading.** Show hands whose frequency at the boundary stack is between 0.2 and 0.8, or whose EV margin is tiny, as hatched. This teaches that boundary hands barely matter.
- **Drill mode on the chart.** Deal a position, hand and stack, ask shove or fold, and score using the per-stack frequency (mixed hands give partial credit), not the chart number.
- **Unequal stacks.** At minimum, let the user set "hero stack = X, everyone behind = Y", since effective stack against the covering player is what MTT players actually use. Alternatively, explain how to read the chart with the effective stack.
- **ICM / PKO overlays.** Offer one canned ICM chart (e.g. final-table bubble, 9 left) and a 50% PKO chart. That is where the MTT value is, and the solver already supports both.
