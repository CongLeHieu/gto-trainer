# B-5 final verification: tester (feat/B-5-study @ da28093)

**READY TO MERGE: yes.** No blockers. One minor degenerate-input observation (T-1) that is not a regression.

## Summary
| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass (24 files, 410 tests) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | 110/110 |
| `b5-tester.cjs` (includes Huỷ, borderline 0.25bb threshold, slider stale, mobile 390) | 62/62 |
| `fx-B5-ui.cjs` (unreachable node, hatched band, every responder, R-4 eff. stack, >20bb warning, spot change mid-solve answered from cache) | 11/11 |
| `b4-tester.cjs` / `b3-tester.cjs` / `b2-verify.cjs` / `b1-tester.cjs` | 68/68, 75/75, 34/34, 60/60 |
| `b5-tester-probe-pko.cjs` (T-1 settings consistency) | consistent: after stacks are cleared the radios, bounty box and title agree |
| NEW `qa/scripts/b5-verify-final.cjs` | 19/19 |
| pageerror / console errors (all scripts) | none |
| Tracked screenshot overwritten by b3-tester (`qa/reports/B-3/tester-mobile-390.png`) | restored with `git checkout` |

What `b5-verify-final.cjs` covers (not covered by the earlier scripts):
- **Rare node.** GG PKO example (stacks 12,30,8,15,20,10,25,18 and bounties; BB vs BTN) shows "Tình huống rất hiếm ở cân bằng … ≈ 0.001%, dưới 0.1%". There is no grid and no borderline list. SB vs BTN is a normal node. In ICM compare the diff grid is hidden.
- **After per-seat stacks and bounties are removed:**
  - The uniform radio is checked and the per-seat radio is disabled.
  - The bounty box matches the title.
  - Bounty compare is disabled.
  - The hero option reads "Theo thiết lập (ghế 3: BB)".
- **ICM compare, Bubble, BB vs SB at 10bb:**
  - The primary line reads "chipEV 42.1% → ICM 62.1%". It comes before the BF/RP table, which is marked "Thông tin phụ".
  - BF cells use the x.xx format. The "> 100" and "∞" forms come from the same `fmtBf` and are verified in the ICM tab by b2-verify P-4. I could not reach a Study spot that shows them.
  - The summaries show "equity cần để call ≈".
  - The summary and the borderline header carry the "(bb tương đương)" label. So does the exploitability footer (fx-B5-ui).
  - The detail row reads "≈ +3.33bb chip TB bàn; ≈ +6.33bb chip hero".
- **Diff grid.** For all 169 cells, "đổi hành động" appears exactly when the shown chipEV and ICM actions differ (80 = summary count). Every diff % equals ICM% − chipEV% of the shown grids (±1).
- **Push/Fold after a Study solve.** It reuses the converged Study solve ("(cache)", exploitability 0.0002). The positions match a fresh-page solve and the values are within 0.5pp. This difference is by design (tighter target).
- **Mobile 390.** The rare-node view and the ICM compare (3 grids + explain) do not overflow horizontally.

## Failures
None blocking.

**T-1 (minor, edge case, not a regression).** In a satellite where every remaining player already has a seat, the ICM view shows artifacts.
- Repro:
  1. In Settings, set Loại giải = Satellite. The defaults are Số ghế 100 and players left 8 after the stack entry.
  2. Set Stack từng ghế = `60, 2, 2, 2, 2, 2, 2, 20`.
  3. In Study, select per-seat stacks, Facing shove, hero BTN, shover CO, then compare ICM.
- Actual:
  - The ICM grid is all 169 "≈ hoà EV", which is correct.
  - The explain line reads "chipEV 47.1% → ICM 0.0% (−47.1 điểm %)" and BF shows "—".
  - The diff grid reports "Đổi hành động: 120 tay", driven by the solver's arbitrary 87% mix on EV-neutral hands.
- Expected: a note that ICM is degenerate (everyone is locked into a seat), or no break-even/diff lesson.
- Suspected location:
  - The settings accept seats ≥ players left without a warning.
  - `reportDiff`/`plays` in `src/lib/study.ts` (~l.526-547) ignore the tie band.
- Script: `qa/scripts/b5-verify-bf-locked.cjs` with `CFG=leader`.

**Observation (not filed).** At call nodes with per-seat stacks, the title shows the hero's stack (for example "SB call vs BTN shove — 30bb" when the BTN has 12bb), not the effective stack. R-4 only covers open nodes.

## New scripts (no src/ or tests/ changes, nothing committed)
- `qa/scripts/b5-verify-final.cjs`: the 19 checks above.
- `qa/scripts/b5-verify-bf-locked.cjs`: satellite BF/break-even probe (T-1).
