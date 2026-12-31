# CLR-1 verify: tester

Worktree `/home/user/wt-clr1`, branch `feat/CLR-1-clear-verdicts` (HEAD 0059107). Preview on port 4173, stopped when the run ended.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass (with the new `tests/clr1-verify.test.ts`) |
| `npm test` (branch as committed) | pass: 149 files, 2195 tests |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass, 209/209, no page or console errors |
| `qa/scripts/clr1-check.cjs` (B-105) | pass, 12/12 (grid y 746 at 1280x800, y 1266 at 390x844) |
| `qa/scripts/clr1-tester.cjs` | 12/13 pass. The one fail is the ICM tab vi-VN check (T-2, deferred to B-126) |
| `qa/scripts/clr1-tester-tie.cjs` (N=120, 40–60bb) | pass: 7 tie notes, 0 "0.00bb", 0 verdicts naming a best below the top EV without a note |
| `qa/scripts/clr1-icm-text.cjs` | still shows "1.000 entry" and "Prize pool 1.000 buy-in" (T-2, deferred) |
| T-1 re-check | **fixed** (unit test in `clr1-edge` passes; no "cao hơn 0.00bb" in 170 browser answers) |
| T-2 re-check | **still open, deferred on purpose** to B-126 (UX-3a owns IcmTab) |
| New check: verdict vs the EV table *as displayed* | **fail** (T-3, minor) |

## Script updates (stale expectations, not regressions)
- `clr1-tester.cjs`: the session-line checks expected the old "EV mất /100 QĐ: Xbb" item. Fixer D-4 changed this on purpose to "EV mất: Xbb (Ybb /100 QĐ)", with the rate shown only from 10 decisions on. The checks now follow the new format: 1 decision shows no rate, 50 decisions show the rate in brackets. Both pass.
- `clr1-tester.cjs`, `clr1-tester-tie.cjs`: the tie-note detection now matches the new wording ("mô hình coi hai lựa chọn là ngang nhau", "EV chênh dưới 0.01bb"). With the old regex the hunt reported 0 notes.

## Fixes re-checked
- B-94 (T-1, R-1, P-1/P-2): checked in the browser. Examples: "Fold là lựa chọn tốt nhất với AKo (ngang Call: EV chênh dưới 0.01bb)"; "All-in 50bb là lựa chọn tốt nhất với 87s (EV cao nhất bảng, hơn Call 0.02bb; … ở độ sâu này dạy Call)", graded Chuẩn with no loss. The stack clause appears only with a deep all-in.
- B-107 / P-3: the $EV row now gives the difference: "shove 32.32 buy-in (3.23% pool) · fold 32.32 buy-in (3.23% pool) · shove − fold -0.00484 buy-in".
- D-4 session line, D-5 "Số QĐ" headers, D-11 "X là lựa chọn tốt nhất", R-5 floored accuracy: all seen in the browser and correct.
- R-2, R-3, R-7, F-1: covered by `tests/clr1-fix.test.ts`, which passes.

## Findings

### T-3 (minor): a gap under 0.005bb can still show as a higher EV in the table, with no note
- Steps (unit level, shipped grid): `npx vitest run tests/clr1-verify.test.ts`. The sweep covers the shipped grid at 15/25/40/60bb, all openers, every dealable hand where another action *displays* above the named best. **49 of 634** such cases get no note when the player picks a third action. Examples:
  - 25bb vsRaise, h15: Call 0.4364 → table "+0.44bb", best All-in 0.4340 → "+0.43bb".
  - 15bb rfi, h98: Raise 2bb 2.1029 → "+2.10bb", All-in 2.1061 → "+2.11bb".
  - 25bb vsRaise, h39: 3-bet 6bb 0.4305 → "+0.43bb", All-in 0.4352 → "+0.44bb".
- Expected: if the EV table the player reads shows another action above the one named "tốt nhất", the verdict explains it (the B-94 goal). Two ways to get there: compare EVs after rounding to 2 decimals, or show the "ngang" note.
- Actual: the verdict reads "Bạn chọn Fold; tốt nhất là All-in — EV mất 0.43bb." and the table shows Call +0.44bb, with no note. The ✓ is on All-in only. If the player picks the displayed-higher action, `pfdEven` already gives him the "best" wording (that case passes).
- Cause: `src/lib/drillPreflop.ts:488` sets `top` only when `ev[top] - ev[best] >= TOP_NOTE_BB` on raw EVs, while the table prints `fmtEvBb` (`src/lib/preflopStudy.ts:559`, 2 decimals). A gap of 0.002 can cross a rounding boundary.
- Tests (currently **failing**): `tests/clr1-verify.test.ts` "gap 0.0035 that displays as +0.33 / +0.34 …" and "shipped grid 15/25/40/60bb …".

### T-2 (major, deferred on purpose): ICM tab still vi-VN. Unchanged: "1.000 entry", "Prize pool 1.000 buy-in". Tracked as B-126.

## Notes (not counted)
- N-4: the $EV difference uses a hyphen-minus ("-0.00484 buy-in"), because `fmtBuyIns` goes through Intl, while the bb cells use `signed` ("−0.01bb"). This is cosmetic (`src/components/DrillFeedback.tsx:42`).
- N-5 (for the poker-critic): at 40–60bb the deep rule names Call "tốt nhất" for 87s while the solver jams 99% ("Call 1% +0.53bb / All-in 50bb 99% +0.56bb"). The jam is graded Chuẩn, so nothing is mis-graded, but naming a 1% action best may confuse the player. Another case: "Fold là lựa chọn tốt nhất với 66 (EV cao nhất bảng, hơn All-in 0.04bb; mô hình coi hai lựa chọn là ngang nhau, solver chơi All-in thường hơn)". Calling a 0.04bb gap "ngang nhau" is a model choice, not a CLR-1 regression.

## New tests
- `tests/clr1-verify.test.ts` (4 tests, 2 fail on T-3): a synthetic 0.0035 gap that rounds across a boundary (note expected); choosing the displayed-higher action is even, with no loss (passes); a 0.006 gap that displays equal gets a 0.01bb note (passes); a shipped-grid sweep comparing displayed EVs with the verdict (fails, 49/634).
