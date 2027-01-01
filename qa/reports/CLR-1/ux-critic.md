# CLR-1 ux-critic report

Worktree `/home/user/wt-clr1`, branch `feat/CLR-1-clear-verdicts`. Build served at port 4175 with `vite preview` (now stopped).
Screenshots are in `qa/reports/CLR-1/ux/` (`d-*` = 1280x800, `m-*` = 390x844). They were made by `qa/scripts/clr1-ux-shots.cjs`.
States covered: Preflop Study on a first visit, with "Vì sao xấp xỉ?" closed and open; the push/fold drill at Cấp 1 (ICM) and Cấp 3 random table (ICM feedback); the session report; push/fold history; preflop drill feedback; Hôm nay; the ICM tab. No page errors. No horizontal scroll at 390px (scrollWidth 390).

## What works
- **B-105.** The answer now comes before the model notes. At 1280 the grid starts at y 746 and at 390 at y 1266, so both meet the criterion. "Vì sao xấp xỉ?" sits after the results, closed, with a one-line teaser (`d-study-full.png`, `m-study-full.png`). The warning's "Vì sao?" link opens the panel and scrolls to it (`d-study-why-open.png`). No B-IDs are left in the player-facing text.
- **B-107.** The verdict line now leads with bb ("mất **1.13bb**"). The $EV row is muted and reads at 6.3:1 against the panel (`--muted #A89A88` on `#211915`), which passes AA. Buy-ins have 2 decimals and % pool has 2 decimals (`d-pf-c3-icm-feedback-0.png`, `m-pf-c3-icm-feedback-0.png`).
- **B-108.** Accuracy is a whole number /100 in the level line, the session line, the report, both histories and Hôm nay.
- **B-96.** The drill header now reads "còn 9/1,000 người".

## Findings

### D-1 (major) The worst-mistakes table in the session report still shows % pool with 4 decimals, and a different loss number
- Screenshot: `d-pf-report.png` / `m-pf-report.png`, "2 lỗi nặng nhất" table. It shows "0.40bb (0.0077% pool)".
- File: `src/components/SessionReport.tsx:138`: `(r.ev_loss_icm * 100).toFixed(4)`.
- Problem: AC5 says % pool is "never with 4 decimals". The same hand's feedback showed "$EV shove 3.45 buy-in (0.34% pool) · fold 3.53 buy-in (0.35% pool)". The player now sees three different number styles for one mistake.
- Fix: `({pctShare(r.ev_loss_icm)} {…'pool'})`, which reads "<0.01% pool" or "0.01% pool". Better still, show bb only here, as the verdict does, and keep % pool for the session line.

### D-2 (minor) Buy-in amounts drop the trailing zero: "4.32 buy-in · 4.5 buy-in"
- Screenshot / text: Cấp 3 ICM feedback (`d-pf-c3-icm-feedback-1.png`): "call 4.32 buy-in (0.43% pool) · fold 4.5 buy-in (0.45% pool)". The session line on a zero loss reads "ICM: 0.00% pool = 0 buy-in".
- File: `src/lib/format.ts`, `fmtBuyIns` → `fmtNum(x, 2)` (maximumFractionDigits only).
- Fix: when |x| ≥ 0.01, use `x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })`. Two values the eye compares should have the same number of decimals ("4.32 / 4.50", "0.00 buy-in").

### D-3 (minor) "mất 1.13bb (tương đương)": the qualifier floats with no noun
- Screenshot: `d-pf-c3-icm-feedback-0.png`, verdict line. File: `src/components/DrillFeedback.tsx:52`. The same text is in `PreflopDrill.tsx:400,402`.
- Problem: on its own, "(tương đương)" reads as "(equivalent)". The row below already uses the proper term `<Term id="bb-equiv">bb tương đương</Term>`.
- Fix: write "mất **≈ 1.13bb** tương đương (ICM)", or reuse the Term: `— mất <b>1.13</b> <Term id="bb-equiv">bb tương đương</Term>`.

### D-4 (minor) The session line repeats "EV mất" twice with the same tooltip, and the rate is noise at small n
- Screenshot: `d-pf-c1-session.png` / `m-pf-c1-session.png`. It shows "EV mất: **1.09bb** · EV mất /100 QĐ: **109.4bb**" after **one** decision. Two dotted `Term id="ev-loss"` links sit side by side.
- File: `src/components/DrillStatsLine.tsx:21-23`.
- Fix: merge them into one item, "EV mất: **2.22bb** (44.4bb /100 QĐ)", with a single Term. Show the rate only from n ≥ 10, for example (`s.n >= 10 &&`). Under that, "109bb/100" after one hand is an extrapolation that alarms a beginner.

### D-5 (minor) Mixed units in the tables: "Tay" / "Số tay" next to "/100 QĐ"
- Hôm nay, weekly table (`m-plan.png`): the headers are "Tay | Accuracy /100 | EV mất /100 QĐ (bb)" (`TrainingPlan.tsx:251`). The history and report tables use "Số tay" (`DrillStatsLine.tsx:75`, `DrillTab.tsx:682`, `PreflopDrill.tsx:253`). The rate counts decisions, and the session line says "Quyết định: N". B-108 changed `TrainingPlan.tsx:172` to "quyết định" but left these headers.
- Fix: rename the count column "Số QĐ" (or "Quyết định") everywhere the count beside it is a decision count.

### D-6 (minor, mobile) The Hôm nay weekly header wraps to 4 lines
- Screenshot: `m-plan.png`. "EV mất /100 QĐ (bb)" breaks into EV mất / /100 / QĐ / (bb), and the Preflop column group is cut off at the right edge (scroll-x, with no hint that the table scrolls).
- Fix: drop "(bb)" from the header and put the unit in the cells ("20bb"). The footnote under the table already defines it. Add `white-space: nowrap` to the `/100 QĐ` part (`<span className="nowrap">`), or split it as `EV mất<br/>/100 QĐ`. Add a right-edge fade on `.scroll-x` (UX-3a owns styles.css, so hand this to them).

### D-7 (minor) Preflop Study: the answer barely reaches the first screen at 1280x800
- Screenshot: `d-study-first.png`. The grid starts at y 746, so only about 50px of the first row shows. Above it are: the intro banner (it has "Đã hiểu"), the setup panel with about 60px of empty reserved status row (`preflop.css:23 .pfs-spot .pf-statusrow { min-height }` plus padding), the result header, the filter chips and the 2-line yellow model warning.
- Fix (no change to styles.css): (a) Render the yellow `.pf-model-note` in the right column under the legend, which is empty at ≥ 900px, instead of above the grid. That saves about 45px. (b) Drop the status-row min-height when nothing is pending: render the row only when `waiting || gridLoad || busy || !fresh`, accepting a small shift. Or reserve the space inside the result header instead. Together these bring about 2 grid rows onto the first screen.

### D-8 (minor) The "Vì sao xấp xỉ?" teaser is bold and wraps on mobile
- Screenshot: `m-study-full.png`, bottom. The teaser `<span className="muted small">` inherits `font-weight: 600` from `.pfs-why summary` (`preflop.css:19`), so it competes with the title. At 390 it wraps to 2 lines.
- Fix: add `.pfs-why summary .muted { font-weight: 400; }` in `preflop.css`. This file is not owned by UX-3a.

### D-9 (minor, copy) Word order in the tie note
- Text (tester T-1): "(All-in 50bb EV cao hơn 0.00bb nhưng đặt cả stack; mô hình coi là ngang nhau, nên EV mất tính so với Call)". `src/lib/drillPreflop.ts:497`.
- Problems: "All-in 50bb EV cao hơn" is a calque of English word order. The note also prints a 0.00bb gap (tester T-1).
- Fix: write "(EV của All-in 50bb cao hơn 0.02bb nhưng phải đặt cả stack; mô hình coi hai lựa chọn là ngang nhau, EV mất tính so với Call)". When the gap rounds below 0.01, write "< 0.01bb" or leave the note out.

### D-10 (note, deferred) The ICM tab still uses vi-VN numbers
- Screenshot: `d-icm.png`. It shows "1.000 entry" next to the header's "1,000 người" (tester T-2; `IcmTab.tsx` is exempt from the guard because UX-3a owns it). B-96 is not finished for the player until UX-3a converts it. Track it as a merge blocker for UX-3a, not for CLR-1.

### D-11 (note, not a regression) The push/fold verdict when the choice is the best one
- Screenshot / text: `d-pf-c1-feedback.png` / Cấp 1: "Chuẩn 98s: bạn chọn fold; tốt nhất là fold". The preflop drill says "Fold là lựa chọn tốt nhất với 98s." Use the same sentence in `DrillFeedback.tsx:49-51` when `score.action === score.best`, so both drills say one thing (the goal of this package).
- Also: the Cấp 1 rule text says "Accuracy ≥ 90" while the stat beside it says "Accuracy 0/100" (`DrillLevelUi.tsx:49`). Write `≥ ${PROMOTE_ACC}/100`.

## Top 5 design improvements
1. Use `pctShare` in the session report's worst-mistakes table (D-1) so no 4-decimal % pool is left anywhere.
2. Give buy-ins a fixed 2 decimals (D-2) and fix the floating "(tương đương)" (D-3), so the bb-first verdict and the muted $EV row read as one system.
3. Merge "EV mất" and "EV mất /100 QĐ" into one item, shown from n ≥ 10 (D-4). Rename "Tay/Số tay" columns to "Số QĐ" (D-5) and fix the mobile header wrap (D-6).
4. On desktop, move the yellow model warning beside the grid and drop the empty status row, so Preflop Study shows real grid rows on the first screen (D-7).
5. Make the tie note and the "chose the best" verdict use natural Vietnamese and match across both drills (D-9, D-11). Close the ICM-tab number format with UX-3a (D-10).
