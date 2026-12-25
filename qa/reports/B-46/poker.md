# B-46 poker-critic: SB limp

Verdict: no critical finding. The limp branch's math is right. Two major findings concern what the BB-vs-limp node teaches; the rest is minor.

"Measured" = run on this tree. Statements about real solver play are my coaching knowledge, not a chart comparison.
Scripts: `qa/scripts/b46-poker-critic.mts` (brute-force EV), `b46-poker-critic2.mts` (strategies, drill pool), `b46-poker-critic3.mts` (hand-history mapping), `b46-poker-critic4.mts` (non-linear payoff).

## Verified correct
- **Chip accounting.** All five limp terminals sum to n x stack (error 0) for BB ante, classic ante, no ante and HU, at 15/25/60bb.
- **Node EVs, all 169 hands.** I rebuilt them with my own chip accounting, combo enumeration and realization formula, taking the solver's frequencies and the shipped equity matrix as inputs. 15 games (9-max BB ante, 8-max classic, HU BB ante, HU classic, 6-max no ante; 3 stacks each).
  - SB vs iso, SB vs jam, BB vs limp-jam: match to 1e-13.
  - SB limp (max gap 0.041bb) and BB vs limp (max 0.074bb; 1e-13 at 60bb) differ. This fits `publish()`, which deliberately shows EVs with best-response continuations on rarely played rows. I did not trace each hand.
- **ICM code path.** `linear: false` with an identity utility reproduces chipEV exactly (diff 0.0000) at 12/15/25bb, 8-max and HU. Real ICM payouts were not audited.
- **Grading stability.** At BB vs limp, no action played >= 50% loses more than 0.05bb (14 games). 72o, AA and KK get sensible SB answers.
- **Mapping.** 3-5 handed, HU, BTN limp, and a deep BB shoving over a 15bb SB limp all map correctly.

## Findings

### P-1 (major) BB jams small pairs and suited connectors over a limp too deep; the disclosure only mentions the SB
Measured, BB ante, open 2bb (frequency, EV vs check):

| Game | Hand | Solver |
|---|---|---|
| 8-max 20 / 25 / 30bb | 76s | all-in 100%, +0.07 / +0.06 / +0.05 |
| 8-max 25 / 30bb | 22 | all-in 100% / 87%, +0.13 / +0.07 |
| HU 25bb | 22, 76s | all-in 100%, +0.29 / +0.16 |
| HU 40bb | 76s, 55 | all-in 100% / 97%, +0.11 / +0.18 |
| HU 50bb | 76s, 22 | all-in 79% / 60%, +0.03 / +0.16 |

Checking 76s HU at 40bb is therefore graded Inaccuracy. Shoving 40-50bb into a 3bb pot with 76s or 22 is a bad habit to teach. Likely cause: the known postflop-realization limit (suited connectors and small pairs undervalued). The Study note covers only the SB's jams at 15-30bb, and the drill shows no note on limp nodes (`pfdNotes` has none).

**Fix:** extend the Study bullet to the BB (15-30bb, up to 50bb HU) and add a `pfdNotes` line for `vsLimp`, e.g. "Mô hình cho BB all-in sau limp quá nhiều với đôi nhỏ và đồng chất nối (tay đôi: tới 50bb); thực tế thường check hoặc raise nhỏ." Better: do not deal `vsLimp` hands whose best action is all-in at >= 25bb for these classes until B-49.

### P-2 (major) The BB-vs-limp drill is mostly coin flips, and trash raises look like a rule
- Hard hands (`hardClassesPf`) are 72-100% of the node, so "60% tay khó" has little or no effect. At 8-max 41-60% of hands have a top-two gap under 0.05bb (HU 24-50%), so either action is graded Best / Correct and inflates accuracy.
- 8-max 72o raises 66 / 76 / 82 / 61 / 65% at 25 / 30 / 40 / 50 / 60bb for +0.01 to +0.03bb, while 94o and J5o always check. A student will read this as "raise 72o". The near-tie note covers only the SB's limp / raise split.
- Cấp 2 deals this node at weight 2, half of RFI's 4.

**Fix:** for `vsLimp`, at Cấp 2-3 deal only classes with a top-two gap >= 0.05bb. When the gap is smaller, say "gần bằng EV: check hay raise đều được" in the feedback. Extend the Study near-tie sentence to the BB's check / raise.

### P-3 (minor) Docs contradict the feature
- `preflop.ts` and `preflopStudy.ts` cite PREFLOP.md §10, which does not exist. PREFLOP.md lines 84, 307 and 419 still say raise-only / limp later. `docs/` has no diff.
- TRAINER.md lines 57 and 65 still say the SB never limps, and §6.1 lacks the new kinds at Cấp 2-4.

**Fix:** write §10 (tree, sizes, realization, limits from P-1 / P-2) and update those lines.

### P-4 (minor) Hand history below 13bb: SB folds and shoves are graded without the limp, and nothing says so
Measured: an SB fold at 12.5bb goes to push/fold with no note; at 13bb it goes to the 15bb solution with the limp. A limp at 12.5bb is "not covered". At 8-max 15bb the solver limps AA 100% (6.00 vs 5.60 for the shove), so a push/fold "Best" can be a real loss.

**Fix:** for the SB first in, add the note "Push/fold: chưa tính phương án limp".

### P-5 (minor) Hand history grades very different raise sizes over a limp as 3bb
`ISO_RANGE` 2-5bb applies at every stack. Measured: 5bb at 13bb effective (38% of the stack) is graded as 3bb at 15bb; HU 2bb would be graded as 3.5bb. The note gives the size but not that the EV is unreliable.

**Fix:** accept about 2.5-4bb (HU 2.5-4.5bb) and at most a third of the stack, else "not covered".

### P-6 (minor) Hand-history wording
- An SB who limped and then faces a raise gets "Pot đã có người limp: chỉ có mô hình cho BB gặp SB limp", but Study and the drill do have that node (`vsIso`). Say it is not graded yet.
- SB raise to 2.5bb gives "Cỡ open 2.5bb: lời giải chỉ có open 2–2.5bb (SB thêm 1bb)", which reads as a contradiction. Use "SB raise 3–3.5bb". This wording predates B-46.
- An SB raise to 3.5bb is labelled "open 2.5bb". Label the SB's real size.

### P-7 (minor) Bot game text
`PlayMini.tsx` line 20 says "Bot và lời giải không có limp ở small blind". The Study solution now has one. Say "Bot và lời giải dùng trong ván này".

## Limits already documented (not bugs)
- SB jams small pairs and suited connectors at 15-30bb.
- Limp / raise splits between near-equal hands (AA limps 72% at 25bb, 98% at 40bb, 8-max).
- One raise size, no small limp-raise, estimated postflop play, uniform stacks, one responder.

## Terminology and levels
Limp / Check / Raise / All-in labels, "EV so với check" and the timeout that checks are right. Keeping limp nodes out of Cấp 1 is right. The order `vsLimp` at Cấp 2, `vsIso` / `vsLimpJam` at Cấp 3 and `vsLimpRaise` at Cấp 4 makes sense once P-2 is fixed.

## Not covered
ICM strategies with real payouts, the UI in a browser, and a hand-by-hand comparison with published BvB charts.

## Ideas
- Grade the SB's second decision after a limp (`vsIso`, `vsLimpJam`) in hand history.
- A BvB summary by stack: the SB's fold / limp / raise / shove mix from 15 to 60bb.
