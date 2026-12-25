# T-8 UX audit: "Kế hoạch luyện" and the plan bar

Current `dist`, signed out, Chromium 1280x800 and 390x844 (touch). Data: 16 played hands copied to earlier days, as in `qa/scripts/t8.cjs`.
`t8.cjs` itself: all PASS, no console errors. Screenshots were not committed. Items marked (code) were read, not reproduced.
Not tested: signed-in state, load error, a real screen reader, other browsers.

**No blocker. 1 high, 6 medium, 6 low.**

## High

**D-1. Phone: the end of a step is off screen.** `TrainerTab.tsx:44-54`, `styles.css:233`
- Evidence: 390px, after the last review hand (2/2) `.tp-bar` is at y = -270. The visible screen looks like any other answer, with "Tiếp" as the primary button. "Xong bước này" and "Về kế hoạch" are only found by scrolling up. During the step the progress is hidden too (bar at y = -289).
- Fix: `@media (max-width: 860px) { .tp-bar { position: sticky; top: 0; z-index: 5; } }` and keep it to one line (D-8). Check that `.dr-spot` scroll-margin-top clears it. Alternative: repeat "Xong bước này · Về kế hoạch" next to "Tiếp" when `done >= of`.

## Medium

**D-2. Keyboard focus is lost both ways.** `TrainerTab.tsx:51`, `planRun.ts` `startStep`
- Evidence: Enter on "Bắt đầu" (free step), and Enter on "Về kế hoạch", both leave `document.activeElement` = BODY. Review and leak steps are fine: focus goes to `.dr-spot`.
- Fix: on return, focus the next step's button (or the "Kế hoạch hôm nay" heading, `tabIndex={-1}`). On a free step, focus "Bắt đầu drill" (`.dr-start`). Do it only for navigation from the plan, not on first load.

**D-3. A free step needs a second start.** `planRun.ts` `startStep`, free branch
- Evidence: "Bắt đầu" opens the drill idle at 0/15; the player must find "Bắt đầu drill". Review and leak steps deal at once. This is the first thing a new player sees.
- Fix: start the drill at the player's level when none is active. If auto-start is unwanted, make the bar say "Bấm Bắt đầu drill để chơi 15 tay".

**D-4. In a preflop leak drill the strongest button leaves the drill.** `PreflopDrill.tsx`, `.dr-start`
- Evidence: 390px, a hand is dealt in "Gặp open raise · 25–30bb" while "Bắt đầu drill" stays primary above it. It calls `start(draft, settings)`, so it replaces the leak drill with a normal one (code). Those hands are untagged, so the step would stop counting (code). Push/fold has the same button (`DrillTab.tsx`).
- Fix: while a `plan:` drill runs, make it secondary and label it "Chơi drill thường".

**D-5. "Luyện" in the leak list has no way back.** `TrainingPlan.tsx`, `Leaks`; `planRun.ts` `startFocus`
- Evidence: `.tp-bar` count is 0 after "Luyện". The same leak started from the plan shows the bar. For a leak that is also a step, the hands count in the plan (same `plan:<group>` tag) but nothing says so.
- Fix: if the group is an unfinished step of today, call `startStep` for it. Otherwise show the bar without a total: "Luyện điểm yếu: {tên} · Về kế hoạch".

**D-6. Phone: the weekly table hides half its data with no hint.** `TrainingPlan.tsx`, `Weeks`
- Evidence: 398px of content in 324px. Preflop Accuracy is cut and its bb/100 is invisible. The page itself does not overflow (390px).
- Fix: below 480px use `padding-inline: 4px` and the headers "Tay / Acc. / bb/100"; if it still overflows, stack one table per drill. Keep the scroll area as a fallback with `tabIndex={0} role="region" aria-label="Tiến bộ theo tuần"`. The ICM tab already has a hint, "Kéo ngang để xem thêm cột →".

**D-7. The copy explains the mechanism before the benefit.** `TrainingPlan.tsx`, `Today`, `Review`
- Evidence: the first sentence a player reads is "Lập từ các quyết định trước hôm nay nên không đổi trong khi bạn luyện." An empty review panel shows three zeros and the full spacing rule.
- Fix:
  - With history: "Khoảng 13 phút. Ôn tay từng sai trước, rồi luyện 2 điểm yếu lớn nhất."
  - New player: "Khoảng 13 phút. Chơi 30 tay đầu tiên để tìm điểm yếu của bạn." and drop the bracketed note repeated on both rows.
  - Empty review: "Chưa có tay nào cần ôn. Tay bạn chơi sai sẽ tự quay lại đây sau 1 ngày."
  - Move the schedule rule into a `<details>` "Cách ôn lại".

## Low

**D-8. Two names for one step, and long bar text.** The bar says "Ôn 2 tay từng sai", the banner under it "Drill lại lỗi 1/2" (`DrillRun.tsx:611`, `PreflopDrill.tsx:351`). Leak drills say "Đang chơi bài" in push/fold and "Đang luyện" in preflop. On the phone the bar is 94px high. Fix: "Ôn lại 1/2" for plan reviews, "Đang luyện" in both, and a short bar: "Ôn tay sai · 1/2 [Về kế hoạch]".

**D-9. The bar is a live region with a button in it.** `TrainerTab.tsx:49`. `role="status"` wraps everything and changes on every answer, so a screen reader is likely to read the title again over the grade. Fix: remove the role from the bar; use a separate `.sr-only` status that speaks only when the step is done.

**D-10. Small touch targets.** The four `summary` rows in the plan are 19–22px high at 390px; the token is `--tap` 40px. Fix in `trainingPlan.css`: `@media (pointer: coarse) { .tp summary { min-height: var(--tap); padding-block: 9px; } }`. Use `var(--tap)` in the existing `.tp button` rule too.

**D-11. Phone: a step takes two rows, and the button sits left, away from its count.** Four steps fill about 420px. Fix: at ≤ 480px, `.tp-steps .tp-what { flex-basis: 100%; }`, `.tp-count { text-align: left; }`, `.tp-steps button { margin-left: auto; }`.

**D-12. The time does not go down.** "Khoảng 13 phút" is still shown after a step is done (`planMinutes` counts every step). Fix: "Còn khoảng N phút" from the hands left.

**D-13. A finished plan is a dead end.** The success text is muted small text with no next action; "Đến hạn: 6" can stay beside it when more hands are due than the plan takes. I saw this with a plan cut to one step. Fix: normal text with the `--good` mark, plus "Còn N tay đến hạn, để dành cho kế hoạch sau" when N > 0.

## Passed
- Hierarchy: the plan is first, with one primary button, and it moves to the next step after each one.
- Contrast: muted text 6.29 on panel, "Xong" 6.81 on panel; done is shown by a word, not only by colour.
- Buttons are 40px high on touch. No page overflow at 390px. Step buttons have unique accessible names.
- Few-hands leaks are marked "chưa chắc chắn", and the approximate solution is stated under "Cách xếp hạng".
- The look follows the app's own lacquer and eggshell style.

## Top 5 design improvements
1. Keep progress and the end of a step visible on the phone (D-1).
2. One press from step to first hand, with focus handled both ways (D-2, D-3).
3. Do not offer a primary button that leaves the leak drill (D-4), and give "Luyện" a way back (D-5).
4. Fit the weekly table on the phone (D-6).
5. Lead with what the player will do; move the rules into details (D-7).
