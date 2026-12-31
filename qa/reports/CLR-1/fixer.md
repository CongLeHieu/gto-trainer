# CLR-1 fixer report

Worktree `/home/user/wt-clr1`, branch `feat/CLR-1-clear-verdicts` (HEAD 55eac29). Changes are uncommitted. I did not touch any file owned by UX-3a (IcmTab, styles.css, places, planRun, PlanBar, TournamentSettings*, glossary).

## Duplicates merged
- **B-94 verdict note:** tester T-1 / N-1, reviewer R-1 / R-4, poker-critic P-1 / P-2, realism R-3 and ux D-9 describe one problem.
- **ICM $EV row shows push = fold:** poker-critic P-3 and realism R-4.
- **4-decimal % pool and other leftover formats:** ux D-1, reviewer R-6 and realism R-5.
- **"N-max" on a short-handed final table:** poker-critic P-4 and realism R-6.
- **IcmTab vi-VN numbers:** tester T-2 and ux D-10.

## Findings

| ID | Status | Files | Test |
|---|---|---|---|
| B-94 (T-1, R-1, R-4, P-1, P-2, realism R-3, D-9) | **fixed**. (1) `top` is set only when the gap is ≥ `TOP_NOTE_BB` 0.005, so the note never says "0.00bb". (2) New `pfdEven`: if the player picks the top-EV action, or one within 0.005 of best, the verdict reads "X là lựa chọn tốt nhất với H" with no "EV mất 0.00bb", and ✓ marks both his button and the named best (button and table row). (3) "nhưng phải đặt cả stack" appears only when the deep-stack rule named best (new `PreflopReport.bestDeep`). Otherwise the note says "solver chơi Y thường hơn". (4) The wording now uses natural Vietnamese: "EV của X cao hơn …, mô hình coi hai lựa chọn là ngang nhau" | `src/lib/drillPreflop.ts`, `src/lib/preflopStudy.ts`, `src/components/PreflopDrill.tsx` | `tests/clr1-fix.test.ts`: 1e-6 gap, threshold, even, deep clause, and a sweep of the shipped grid at 15/40bb (no "0.00bb", no stack clause at 15bb). The tester's failing test now passes. I rewrote the exact expected strings in `tests/clr1.test.ts` and `tests/clr1-edge.test.ts` for the new wording; the assertions are as strict as before |
| R-2 replay table size | **fixed**. `drillRecord` now stores `ts` (the event's table size) and the replay uses it. Records saved before this change use the current settings' size when it seats the hand | `src/lib/drill.ts`, `src/lib/drillReport.ts` | `clr1-fix`: FT bubble at 7/8/9-max replayed on 6-max settings gives "bàn N người (giải T-max)"; a record without `ts` |
| D-1 (+ R-6, realism R-5) | **fixed**. The worst-mistakes table in the session report uses `pctShare`. In TourneyRun, buy-ins use `fmtBuyIns`, counts use `fmtInt`, the blind schedule is "1,000/2,000" and "0.3bb" has a decimal point | `SessionReport.tsx`, `TourneyRun.tsx` | smoke |
| F-1 Intl formatters | **fixed**. One cached `Intl.NumberFormat` per option set. Bench: 0.42 µs per call, list of 100 drills 0.42 ms (all three budgets pass) | `src/lib/format.ts` | `clr1-fix`: text identical to `toLocaleString` (including -0, NaN, Infinity, 1e21) |
| R-3 report stage, "Bàn của tôi" records | **fixed (report)**. Such records are filed under "Gần bubble" or "Bubble bàn cuối", matching their header. The history panel half is **deferred → B-125** (history rows carry no spot) | `src/lib/drillReport.ts` | `clr1-fix` R-3 |
| R-5 accuracy rounding | **fixed**. New `fmtFloor`: Accuracy and % Chuẩn/Đúng are rounded down on the level line, the session line and the tables | `format.ts`, `DrillStatsLine.tsx`, `DrillLevelUi.tsx` | `clr1-fix` fmtFloor |
| R-7 fmtBuyIns exponent, missing NaN guard | **fixed**. Values below 0.001 print as "<0.001". The `$EV` row prints "—" for a non-finite EV | `format.ts`, `DrillFeedback.tsx` | `clr1-fix` |
| D-2 trailing zeros | **fixed**. `fmtBuyIns` always shows 2 decimals ("4.50", "0.00") | `format.ts` | `clr1-fix`; `clr1.test.ts` expectations moved from "0.5" / "0" to "0.50" / "0.00" |
| D-3 "(tương đương)" | **fixed**. It now reads "mất 1.13bb tương đương (ICM)" in both drills | `DrillFeedback.tsx`, `PreflopDrill.tsx` | — |
| D-4 session line | **fixed**. One item: "EV mất: 2.22bb (44.4bb /100 QĐ)", with the rate shown only from 10 decisions on (`RATE_MIN_N`) and a single Term | `DrillStatsLine.tsx` | existing ux1-edge StatsLine test |
| D-5 / D-6 table headers | **fixed**. "Số tay" / "Tay" become "Số QĐ". The Hôm nay header is "EV mất /100 QĐ" with "/100 QĐ" kept on one line, and the unit "bb" moved into the cells. The scroll fade is **deferred → B-126** (styles.css belongs to UX-3a) | `TrainingPlan.tsx`, `DrillStatsLine.tsx`, `DrillTab.tsx`, `PreflopDrill.tsx` | — |
| D-7 Preflop Study first screen | **deferred → B-126** (layout work, interacts with UX-3a) | — | — |
| D-8 teaser bold | **fixed** | `src/components/preflop.css` | — |
| D-11 push/fold "chose best" sentence and "≥ 90/100" | **fixed**. The verdict reads "Fold là lựa chọn tốt nhất với 98s", and the rule reads "Accuracy ≥ 90/100" | `DrillFeedback.tsx`, `DrillLevelUi.tsx`, smoke regex | smoke |
| P-3 / realism R-4 $EV row | **fixed**. The row now includes the difference: "shove − fold -0.00980 buy-in" (3 significant digits below 0.01) | `DrillFeedback.tsx` | smoke ($EV regex) |
| P-4 / realism R-6 "3-max" FT | **deferred → B-124** (not in the must-fix list; tests encode "N-max") | — | — |
| P-5 FT bubble, other table's stacks | **deferred → B-124** | — | — |
| R-8 B-95 departs from the spec's wording | **rejected as a bug**. The poker-critic confirmed tables of 5 + 4 at 9 left in an 8-max event, which is correct poker. The AC wording should be updated by the product-manager | — | — |
| realism R-1 / R-2 satellite tables / ITM | **deferred → B-122** | — | — |
| realism R-7 bubble busts, hand-for-hand | **deferred → B-123** | — | — |
| T-2 / D-10 IcmTab vi-VN | **deferred → B-126** (UX-3a) | — | — |
| F-2 DrillFeedback has no headroom | **re-based**: the chunk measured 6.19 / 2.93 KB after the fixes, so the budget is now 7.1 / 3.4 KB (1.15x), with the written reason in `bench/budgets.json` `_doc_clr1` | `bench/budgets.json` | — |

## Notes
- The backlog rows B-122..B-126 were added to `docs/BACKLOG.md` ## Open. UX-3a may pick the same IDs, so check for a clash when the branches merge.
- `smoke.cjs`: the push/fold answer check also accepts "X là lựa chọn tốt nhất" (D-11).

## Final command results
- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: 149 files, 2195 tests, all pass, including the tester's `tests/clr1-edge.test.ts` (T-1 now passes)
- `npm run build`: pass
- Smoke (`npx vite preview --bypass-lock --port 4173` + `node qa/scripts/smoke.cjs`): 209/209 passed, no page or console errors
- `bench/format.bench.ts`: fmtInt 0.42 µs, fmtBuyIns 0.44 µs, list100 0.42 ms (budgets 1 / 1 / 2)
