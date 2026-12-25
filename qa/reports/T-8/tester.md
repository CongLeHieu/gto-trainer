# T-8 tester

Signed out, Chromium 1280x900, served `dist` on :4173. History for the edge cases: 16 played hands (all folds) copied to six earlier sessions, dated yesterday or before.
**No critical or major finding; 5 minor.** One new test fails on purpose (T-2), so `npm test` is red until T-2 is fixed.

| Check | Result |
|---|---|
| `npx tsc -p .` / `npm run typecheck:tests` | pass / pass (tests rerun with the new file) |
| `npm test` (before my file) | pass, 119 files, 1850 tests |
| `smoke.cjs` | pass, 190/190 |
| `t8.cjs`, `b45b.cjs` | pass |
| Switch steps mid-run, resume a review, reload | pass (2/7, then 5 left, 7/7; other steps keep their count) |
| Leave a leak drill (both views) | T-1 |
| PKO to freezeout / satellite / 6-max / HU, then start or resume both reviews | pass |
| HU, preflop leak "Gặp 3-bet" | T-3 |
| Settings changed during a preflop leak drill | T-4 |
| Wrong answers in a review | pass (step done, cards due tomorrow, due count 9 to 2) |
| Session report after a leak drill | pass in preflop (3 hands, "Tự chọn", level progress unchanged). Push/fold: button pressed, hand counts right; report content not checked |
| Corrupted plan, skips, histories (bad JSON, wrong types, broken spots, bad / future dates) | no crash; T-2, T-5 |
| Page / console errors | none in any scenario |

## Findings (all minor)

**T-1 The plan bar stays after "Thoát bài", but the next hands do not count.** `src/components/DrillTab.tsx:356`, `src/components/PreflopDrill.tsx:149`; `closeBar` in `src/components/planRun.ts:136` is not called.
- Repro: plan, start a push/fold leak step, 2 hands, "Thoát bài", "Bắt đầu drill", 2 hands.
- Expected: no bar. Actual: bar still says "Kế hoạch hôm nay: Luyện điểm yếu … 2/12" and stays at 2/12. Same when leaving during a review run on top of a leak drill (stays 1/7). Preflop: by code only.

**T-2 One unreadable date hides the weekly table.** `src/lib/leaks.ts:234` (`wholeWeeksFrom`: `Math.min` gives NaN). Same as R-5, now seen in the browser.
- Repro: 500 rows in `gto.drillHistory:anon`, one with `created_at: "bad"`. Expected: "Tiến bộ theo tuần" shown. Actual: panel absent.

**T-3 HU: a preflop leak step with no spot opens a dead end.** `src/components/planRun.ts:176`. Same as R-4, now seen in the browser.
- Repro: stored plan with focus `preflop|vs3bet|15–20bb`, set the table to Heads-up, "Bắt đầu".
- Expected: stays on the plan with the "Không dựng lại được" message. Actual: drill view with "Không còn tình huống nào…", bar 0/12, step cannot be finished.

**T-4 No notice when settings change during a leak drill.** `src/components/PreflopDrill.tsx:71` (`changed` is false when `focus` is set).
- Repro: 8-max, "Luyện" a preflop leak, answer one hand, set the table to Heads-up, next hand.
- Expected: a notice that this drill keeps the old settings. Actual: the next hand is 8-max and nothing says so. `DrillTab.tsx:282` has the same condition for push/fold custom drills (code only, not run).

**T-5 Review cards missing from the history count as done, with the wrong reason.** `src/components/planRun.ts:192`, `src/components/TrainingPlan.tsx:18`
- Repro: store a plan for today whose review cards are not in the history, "Bắt đầu".
- Expected: the step is dropped, or says the hands are no longer stored. Actual: step shows "Xong" with 0 hands played, and the message blames the tournament settings. I forced this with a crafted plan; in use it would need the 500-row local history to roll over or be cleared during the day.

## Not covered
Signed-in history, a failed chunk load, midnight rollover, a card that really cannot be rebuilt (every settings change I tried rebuilt all cards).

## New tests
`tests/t8-edge-cases.test.ts`, 4 tests: bad date and weekly table (**fails: T-2**); bad dates and malformed spots make no card or row; unknown group in a stored plan is rejected; push/fold leak drill config is valid heads-up.
