# Tester verification report: round B-44b

Checked in /home/user/gto-trainer, branch claude/project-thread-plq5ll, using the uncommitted working tree (the fixer's and the skills' changes). I did not switch branches or commit. I started a preview on port 4173 and stopped it when I was done. Port 4173 was free when I started.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass |
| `npm test` | pass: 103 files, 1650/1650 tests (the fixer reported 1648; the 2 extra tests are the skills' regression tests in `tests/b44b-fix.test.ts`) |
| `npm run build` | pass |
| `node qa/scripts/smoke.cjs http://localhost:4173/` | pass: 163/163, 41 s, including the "moved cells show the corner flag" check |
| `qa/scripts/b44b-icm-explore.cjs` | pass: 144/144 (after the update described below) |
| `qa/scripts/b44b-icm-stale.cjs` | pass, as far as it can test. T-1 is fixed. For T-3 the script uses `.check()`, which does nothing on a radio that is already checked, so I tested T-3 with real clicks in the new script |
| `qa/scripts/b44b-verify.cjs` (new) | pass: 25/25 at 25/40bb, and 25/25 at 15/20/30/50/60bb |
| **T-1**: "ICM không áp dụng:" shown twice for a satellite where everyone has a seat | **fixed**. The text is now `ICM không áp dụng: mọi người còn lại (15) đều có ghế (20) — mọi hành động có cùng $EV. Đang hiển thị chipEV; ICM bật lại khi áp dụng được.` and the prefix appears once |
| **T-2**: "chipEV 0.0%" shown when the chipEV node is never reached | **fixed**. At 40bb "Gặp 5-bet shove" for LJ, HJ and UTG+1 the line is now `chipEV → ICM: chipEV không đến được tình huống này (chỉ xảy ra khi tính ICM) — không có tần suất chipEV để so sánh.` and nodes reached only rarely read `chipEV hiếm khi đến tình huống này (0.3% tay)…`. The previously failing `tests/b44b-edge.test.ts` test now passes and was not changed |
| **T-3**: the ICM choice stayed on silently and the chipEV radio did nothing | **fixed** (works as the fixer described). While ICM is disabled, the reason ends with "Đang hiển thị chipEV; ICM bật lại khi áp dụng được.". A real click on the chipEV radio (already shown as checked) saves chipEV: the note disappears and going back to 25bb stays on chipEV. Without that click, the remembered ICM choice comes back at 25bb, which matches the note |
| U-1: corner flag on moved cells | pass. `::after` is drawn: 10px triangle, `rgb(237,227,204)` (brand colour), z-index 1, two black drop-shadows. The count matches the line (5 cells = "5 loại tay đổi"), and the legend swatch is present. In the 375px screenshot the flag is visible on both dark (fold) and yellow (raise) cells |
| U-4: detail table at 375px (touch) | pass for AKs, Q5s and 72o: table scrollWidth 309 = container clientWidth 309, document width 375, and the "tốt nhất" text is visually hidden (1px) |
| U-5: reason when ICM is disabled | pass. At 27bb: `aria-describedby="pfs-model-off"`, no `title`, `cursor: not-allowed`, and the text tells the user what to do ("chọn 15, 20, 25, 30, 40, 50 hoặc 60bb"). When ICM is enabled, the radio is described by `pfs-model-note` |
| U-7: situation line | pass. `ICM · Giữa giải (mid) · còn 500/1.000 người · bàn này stack đều 25bb, các bàn khác theo stack trung bình 40bb`. It is also visible at 375px |
| U-3 / U-6 / U-9 / U-13 | pass. Headers read "Tần suất ICM \| Tần suất chipEV \| EV ICM (bb tương đương, so với fold)". The line reads "chipEV → ICM: Raise 40.5% → 41.5% · … · Fold …" (Fold last). Model labels are 40px tall on touch. The fieldset legend is "Mô hình:" |
| Regression: every Preflop Study node × hero, chipEV and ICM, 8-max mid, at 15/20/25/30/40/50/60bb | pass: 784 spots, 0 failures (details below) |
| Stages (early to final table), table sizes 6 and 9, cancel then solve again, Stack khác 27, satellite 25/20, off-grid ante family | pass (explore script) |
| pageerror / console errors (all scripts) | none |

### Regression sweep details (`b44b-verify.cjs`)
For each spot the sweep checks the following:
- **chipEV view**: none of the ICM extras are shown (no comparison line, no corner flags, no situation line).
- **ICM view**: the situation line is shown. The comparison line is shown, and it either
  - gives chipEV and ICM percentages that each add up to 100 ± 1.5, with the corner-flag count equal to the number in the line, or
  - uses the "không đến được" / "hiếm khi" wording.
- **Grid**: rare nodes show the rare note and no grid, as before; all other nodes show 169 cells.

Results:
- **25 and 40bb**: 224 spots OK, of which 38 have no node, 45 are rare, 10 read "chipEV không đến được" and 3 read "chipEV hiếm khi".
- **15, 20, 30, 50 and 60bb**: 560 spots OK, of which 122 have no node, 86 are rare, 6 read "không đến được" and 8 read "hiếm khi".

ICM timings (cold) are close to round 1:
- 9-max UTG 30bb: 1.4 s
- 9-max UTG 60bb: 3.6 s
- 9-max final table, UTG 60bb: 0.8 s
- 9-max bubble, UTG+1 50bb (solved again after a cancel): 3.3 s

While the fold-value chain runs, the status line now shows "bước 1: giá trị fold theo ICM…".

## Findings

No new bugs. One wording leftover:

### T-4 (minor, copy): the PKO / bounty notice still says "stack mọi người bằng nhau"
- **Steps:** use the default settings in the round 1 explore run (the event type was PKO). Open Preflop 15–60bb, choose Mô hình ICM, and look at the notice above the spot.
- **Expected:** after P-3, the ICM copy says that only this table has equal stacks and that the other tables use the average stack. The situation line says exactly that.
- **Actual:** the notice reads "PKO (Progressive KO): chưa tính bounty (stack mọi người bằng nhau). Với ≤ 20bb, Study push/fold có bounty." In ICM mode this disagrees slightly with the situation line just below it.
- **Location:** `src/components/PreflopStudy.tsx:215`. The text is the same at HEAD, so this was not introduced by the fixer. The fixer reworded the same phrase in the "Vì sao xấp xỉ?" list but not in this notice.

## Script changes and new script (qa/ only)

- **`qa/scripts/b44b-icm-explore.cjs`:** the "ICM answer" check now expects the new U-6 prefix `chipEV → ICM` instead of `So với chipEV`. Before this one-line change, the first run had 57 PASS; every FAIL was caused only by the old prefix, and the full log showed the correct new-format lines.
- **`qa/scripts/b44b-verify.cjs` (new):** checks T-1, T-2 and T-3 (T-3 with real clicks), U-1, U-3, U-5, U-6, U-7, U-9 and U-13, and U-4 at 375px with touch. It also runs the regression sweep over every node and hero in both models.
  - Usage: `node qa/scripts/b44b-verify.cjs [baseUrl]`
  - `STACKS=15,20,30,50,60` chooses the stacks for the sweep (default 25,40); `SWEEP=0` skips the sweep.

No new unit tests this round. The T-2 test in `tests/b44b-edge.test.ts` now passes without changes, and the fixer's `tests/b44b-fix.test.ts` covers the other fixes.
