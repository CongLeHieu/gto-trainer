# CLR-1 verify — player pass (feat/CLR-1-clear-verdicts)

Build: local `dist/` from /home/user/wt-clr1 served on http://localhost:4174, 1280x800 + 390x844. Screenshots: `qa/reports/CLR-1/verify/player/`.
Hands played by hand (one by one, `qa/scripts/table.cjs`): 16 preflop drill (15 desktop + 1 phone), 9 push/fold (Custom, Bubble, ICM), 3 in Chơi cả giải (final table). The rest of the tournament (hands 4–10) was played by script `qa/scripts/player-clr1-tour.cjs`, only to reach the finish line.

## Verdict
No blocker. The bb-first verdict, the $EV row, the session reports, the "Vì sao xấp xỉ?" panel (closed after the results; "Vì sao?" opens and scrolls to it) and the tournament finish line all read clearly, and the numbers I checked add up (pot, price to call, uncalled excess, side-pot cap). One **major** confusion and two medium ones remain, all in the preflop drill verdict note.

## Findings

**U-1 (major, content/bug) — the capped EV loss does not match the table under it.** Preflop drill, BB 40bb vs CO open, KK, I flat (call). Verdict: "Hơi lệch … EV mất 0.29bb". The table right below: Call +3.98bb, 3-bet 8bb +8.16bb, so the real gap is 4.18bb. The note says the loss "chỉ tính tối đa mức Hơi lệch", but it never says that 0.29 is a capped figure and not the real loss. A player who subtracts the numbers thinks the app is broken. Expected: "EV mất 4.18bb theo mô hình, tính 0.29bb (giới hạn Hơi lệch vì …)" or similar. The same hand also shows "Sai tần suất: RNG 53 → nên 3-bet 8bb" although Call is 0% at every RNG number: it is an action mistake, not a frequency mistake. Screenshot: `pf-h7-kk-flat-capped-2.png`.

**U-2 (medium, content) — the grade and the RNG line contradict each other.**
- Hand 12 (SB limp vs BB raise, A3o, RNG 74): "Ổn — tốt nhất là All-in, EV mất 0.01bb" + "Đúng tần suất: RNG 74 → Call".
- Hand 13 (BB 15bb vs HJ, KTs jam, RNG 88): "Chuẩn" + "Sai tần suất: RNG 88 → nên Call".

The player cannot tell whether he was right. The grade follows EV and the RNG line follows the roll, but the screen never says which one counts. Expected: one sentence, e.g. "Chấm theo EV; RNG chỉ để luyện tần suất" (the push/fold config already says this; the preflop verdict does not). Screenshot: `pf-h13.png`.

**U-3 (medium, bug) — "Tay thuần (RNG không áp dụng)" shown next to a mixed split.** Q8o Call 99% / Fold 1%, KQo Fold 97% / Call 3% (where the footer also says "không có tay hỗn hợp"), and QQ 3-bet 97% / All-in 3%. If small weights are treated as pure, the table should show 100/0, or the label should say "gần như thuần". Screenshot: `pf-h5-pure-vs-mixed.png`.

**U-4 (low, friction) — Accuracy 0/100 on groups with one small mistake.** Push/fold session: Accuracy 0 after one Hơi lệch (0.20bb). Report rows: CO 2 hands, 50% Chuẩn/Ổn, Accuracy 22. Preflop "Gặp 4-bet shove", 1 hand Hơi lệch 0.12bb, Accuracy 0. The formula is explained in the Accuracy tooltip and is consistent, but "Hơi lệch" next to "0/100" reads as a contradiction. Consider hiding Accuracy below N hands, as Chơi cả giải already does ("chưa đủ tay để tính accuracy"). Screenshots: `pff-report.png`, `accuracy-tip.png`.

**U-5 (low, visual) — $EV row number format.**
- The $EV row uses a hyphen ("call − fold -0.20 buy-in"), while the bb row uses a real minus ("−0.80bb").
- Positive values get no plus sign ("0.09 buy-in" vs "+0.30bb").
- One value broke the 2-decimal format: "call − fold -0.00886 buy-in" (HJ 6.5bb vs LJ 5.5bb shove, ATo). The rows next to it show 2.45 / 2.46.
- The tournament table writes "BI" where everything else writes "buy-in".

Screenshot: `pff-h1-bubble.png`.

**U-6 (low, content) — two stack conventions.** The preflop drill says "stack còn lại sau ante". The push/fold drill says "Stack ghi trước khi trả blind và ante". Both are labelled, but a player switching drills reads the same seat numbers two ways.

**U-7 (low, content) — internal label in user copy.** The "Vì sao xấp xỉ?" panel ends a paragraph with "Solver postflop thật: Giai đoạn 4." A user doesn't know what "Giai đoạn 4" means. The panel is honest but runs to 9 dense paragraphs; a rec player won't read it. A 3-bullet summary at the top would help. Screenshot: `study-why-approx.png`.

**U-8 (low, content) — static-ICM grade at very short stacks.** Bubble, BB 8bb, A8o vs the other short stack's (BTN 8.5bb) shove: graded "Sai" (−0.49bb). The same card says static ICM without FGS is "chặt hơn thực tế" at very short stacks. A full "Sai" from a model the app itself calls too tight here is hard to trust. Consider capping such hands at Hơi lệch, as the preflop drill does for flats.

Gaps already stated beside the buttons, so not graded as errors: no limp from non-SB seats, one 3-bet size, no min-raise in push/fold, and side-pot play after a call in Chơi cả giải (shown as "Lượt không chấm").

## What worked
- The bb-first push/fold verdict ("mất 0.80bb tương đương (ICM)"), followed by $EV in buy-ins and % pool, equity needed vs equity held, and the bubble factor.
- The session reports: grade counts, breakdown by spot, position and stack, the worst errors, and "Drill lại N lỗi này".
- The finish line: "Bị loại ở hạng 5/1,000 — nhận 37.49 buy-in sau 10 ván" plus EV lost (bb and buy-in) and the luck caveat. It reads well on phone too (`tour-finish.png`, `tour-finish-phone.png`).
- The Study warning banner sits above the grid, with the panel below it. ICM study solves in about 20 s on this machine.

## Personas (short)
- Rec MTT (goal: understand bubble calls): mostly achieved, 7/10. He learned AQo/A8o/TT folds at 8–10bb. U-2 and U-3 confused him.
- Grinder (goal: fast drill + numbers): achieved, 7/10. U-1 makes him distrust the bb numbers in the preflop drill.
- Pro (goal: credible assumptions): partly, 6/10. The panel is credible. He objects to U-8 and to a single 3-bet size.

## Top 5 fixes
1. U-1: show the real model loss next to the capped loss, and drop "Sai tần suất" when the chosen action is 0%.
2. U-2: one line in the preflop verdict saying the grade is by EV and the RNG line is only practice.
3. U-3: make "Tay thuần" and the % table agree.
4. U-4: hide Accuracy for groups under N hands.
5. U-5: one number format for the $EV row (Unicode minus, sign, 2 decimals, "buy-in").
