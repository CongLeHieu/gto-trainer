# CLR-1 tester report

Worktree `/home/user/wt-clr1`, branch `feat/CLR-1-clear-verdicts` (HEAD 55eac29). Preview on port 4173 (now stopped).

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass (with the new test file too) |
| `npm test` (branch as delivered) | pass: 142 files, 2160 tests |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass, 209/209 |
| `qa/scripts/clr1-check.cjs` (B-105) | pass, 12/12 (grid y 746 at 1280x800, y 1266 at 390x844) |
| AC1 B-94: verdict vs EV table (browser, 80 deep hands + 50 Cấp 1 hands) | **fail on one case** (T-1); no verdict named a best below the top EV without the note |
| AC2 B-95: stage / table / players left (browser, 24 Cấp 3 random-table hands + report) | pass |
| AC3 B-96: one number convention | **partial** (T-2: ICM tab still vi-VN) |
| AC4 B-105: Preflop Study answer first | pass |
| AC5 B-107: push/fold verdict in bb, $EV / % pool in a muted row | pass (24 ICM spots, ≤ 2 decimals, % pool 2 decimals) |
| AC6 B-108: Accuracy N/100, "EV mất /100 QĐ" | pass (level line, session line, session report, push/fold and preflop history, Hôm nay) |
| Page errors / console errors | none |
| New edge-case tests | 15 added, 1 fails because of a real bug (T-1) |

## Findings

### T-1 (minor): the tie note says "EV cao hơn 0.00bb"
- Steps: Luyện tập → Preflop 15–60bb → Độ khó "Tự chọn", stacks 40/50/60 only, chipEV → Bắt đầu drill → answer Fold on each hand (`qa/scripts/clr1-tester-tie.cjs`). 3 tie notes came up in 80 hands; one was:
  `Bạn chọn Fold; tốt nhất là Call — EV mất 0.33bb (All-in 50bb EV cao hơn 0.00bb nhưng đặt cả stack; mô hình coi là ngang nhau, nên EV mất tính so với Call).` The table shows Call +0.33bb and All-in 50bb +0.33bb.
- Expected: when the edge rounds to 0.00bb, either no note (the two lines read the same) or a wording that does not claim a 0.00bb lead ("< 0.01bb").
- Actual: "cao hơn 0.00bb", a contradiction of the kind B-94 is meant to remove.
- Cause: `src/lib/drillPreflop.ts:480` takes `top` with a strict `>` on unrounded EVs, and `pfdTopNote` (`:493`) prints `toFixed(2)` of the gap without a lower bound.
- Regression test: `tests/clr1-edge.test.ts` "an edge that rounds to 0.00bb is not shown as …" (currently **failing**).

### T-2 (major, deferred on purpose): the ICM tab still uses vi-VN number format
- Steps: Tra cứu → ICM with default settings (`qa/scripts/clr1-icm-text.cjs`).
- Actual: "Malmuth–Harville, **1.000** entry, trả 150 hạng" and "Prize pool **1.000** buy-in". The drill header next to it now says "còn 9/**1,000** người". This is the U-4 split the package is meant to remove, still visible to the player. (Earlier smoke output also showed "3,53×" on the large-field ICM table.)
- Expected (AC3): only the date helper uses `toLocaleString('vi-VN')`.
- Where: `src/components/IcmTab.tsx:96,104,145,262,278,376,391,404,405`. The grep guard in `tests/clr1.test.ts` exempts the file (`PENDING = new Set(['IcmTab.tsx'])`) because UX-3a owns it.
- Action: make sure UX-3a (or the rebase after it merges) converts IcmTab and removes the exemption. Until then AC3 is only partly met.

### Notes (not CLR-1 regressions, not counted)
- N-1: when the loss rounds to zero the verdict still says "Bạn chọn Fold; tốt nhất là Call — EV mất 0.00bb." (seen 5 times in 80 deep hands, graded Ổn). This was already the case before this branch.
- N-2 (B-95, deviation from the spec's wording, behaviour is realistic): the fix keeps 9 left at 8-max as the FT bubble, played on a table of 5 (a real 5/4 split), and the header now reads "Bubble bàn cuối · bàn 5 người (giải 8-max) · … còn 9/1,000 người". The spec's wording ("players left = seats + 1 of that table") would ask for 6 left at the table of 5. The poker-critic should confirm that event table size + 1 is the right rule.
- N-3: I never saw the "chosen = top EV" text in the browser (I only played Fold or All-in when the note came up). The unit tests cover it.

## Browser coverage (scripts in `qa/scripts/`)
- `clr1-tester.cjs`: Cấp 1 level line and session line; Cấp 3 random table, 24 hands (stages seen: ITM, Bubble bàn cuối); header consistency; ICM verdict format; report stage groups equal the header labels; Accuracy /100 in the report, both histories and Hôm nay; preflop drill 50 hands, no best-below-top verdict without the note; ICM tab number scan (fails, T-2).
- `clr1-tester-tie.cjs`: B-94 hunt at 40–60bb (T-1).
- `clr1-icm-text.cjs`: dumps the ICM tab lines with vi-VN numbers (T-2).

## New tests: `tests/clr1-edge.test.ts` (15 tests)
- B-94: an exact EV tie is not a `top`; with several actions above best, the top is the highest; rounding-to-0.00 note (**fails**, T-1); chosen = top gives no loss and the exact "không tính mất" text; a 4-bet top has no "đặt cả stack"; no action list means no jam clause.
- B-96: `fmtInt` for negatives, millions and half-up rounding; `fmtNum` trailing zeros; `fmtBuyIns` at the 0.01 boundary, negatives, thousands, and at most 2 decimals.
- B-95: 7-max and heads-up FT bubble and final table, seeded (the existing test draws only 6/8/9); `stageLabelOf` for stages other than the final table; `spotTableLabel` for a 9-max split, heads-up and a short final table.
