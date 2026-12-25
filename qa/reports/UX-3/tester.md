# UX-3 tester: edges of the new navigation

Build at http://localhost:4175/ (Local mode, no Supabase), Chromium headless. Unit suite, typechecks, build and smoke were not rerun (reported green by the caller). No page or console errors in any script.

| Check | Result |
|---|---|
| Back / Forward through the 12 views | pass |
| Back / Forward mid push/fold drill, preflop drill, bot hand (also while the bot thinks), knockout, tournament run | pass: same hand; keys on another view do not answer it |
| Reload on each of the 12 views; knockout and run resume | pass |
| `#bai=` fresh, damaged, pasted in the address bar | pass |
| `#bai=` as a hash change in an open tab | **fail T-3** |
| "Xem lời giải" (preflop drill), Back, Forward, second click | pass |
| Plan step, "Về kế hoạch", Back | view correct, bar lost: **T-6** |
| `#error=…otp_expired` | app starts, view and Back correct; **message not verified** (see below) |
| 10 damaged `gto.places`, 9 damaged history states, localStorage throwing | pass |
| Phone keyboard: bar hides on focus, returns on blur | pass; **fail T-4** when the input keeps the focus |
| Widths 760, 900 (also 820 in Local mode) | pass |
| Widths 761, 768 | **fail T-1** |
| Width 320 | **fail T-5** |
| Equity grid: drag, release outside, touch, exact cards row, removed players, invalid text | pass, except the stale error **T-7** |
| Equity grid: keyboard | **fail T-2** |
| ICM price "", 0, -5, 0.01, 10, 1e9, 1e20, 1e308; 3 left; stack 0 | pass: no NaN, no page overflow; ICM and chip chop columns have the same total; 0 and negative show buy-ins; 1e308 shows ∞ with 3 left |

## Failures

**T-1 (major) Sideways scroll on every view from 761px to about 800–840px, e.g. a 768px tablet.** Open any view at 768px. Expected: no overflow. Actual: 33px in Local mode (40 at 761, 21 at 780, 1 at 800, 0 at 820), the last header tool is cut. With a stand-in "Đăng nhập" button put in the DOM: 72 at 761, 33 at 800, 13 at 820, 0 at 840. With a stand-in long signed-in email: 81 at 761, 22 at 820, 2 at 840. Production (old header) has 0 at 761, 768 and 820, so this is a regression. Suspected: `src/styles.css:72`, the phone layout now starts at 760px instead of 900px and `.main-nav` is `flex: none`.

**T-2 (major for keyboard users) The Equity grid mishandles key presses.** `src/components/EquityTab.tsx`, `RangePicker`, `weight` reset on `keyup`.
- a. P2 box empty, focus AA, hold Shift, press → three separate times. Expected AA, AKs, AQs, AJs. Actual `AA, AQs, AJs`: each arrow keyup resets the action, so the next press starts on a picked hand and removes it. Holding → down works.
- b. A button's Space click comes after `keyup`, so the action stays set. P2 = `AKs`, Space on AA, then click AKs. Expected: AKs removed. Actual: the click does nothing. Likewise Space, Space, Enter on AA: Enter does nothing.

**T-3 (minor) A hash change in an open tab leaves a history entry without a place.** `src/components/sharedDrill.ts:20` writes back `history.state`, which is null there; `go()` returns early when the view is already open.
- a. On ICM, set the hash to a drill link: the drill opens, but the first Back does nothing visible; the second returns to ICM.
- b. On Push/fold, open a link the same way, then reload: lands on "Hôm nay". Same with any unknown hash (`#x`) on ICM.

**T-4 (minor) The phone bar stays hidden when the keyboard closes but the input keeps the focus.** Phone 390px, Equity, tap the P1 box, restore the viewport height without a blur. Expected: the bar returns. Actual: hidden until a tap elsewhere. Simulated by viewport size; not tried on a real device, where Android's Back / hide key is the likely case. `src/styles.css:84` looks only at `:focus`.

**T-5 (minor) Overflow at 320px.** ICM is 7px too wide (the "Phân bố thực tế…" select), which stretches the bottom bar and cuts "Soi hand" by 3px. With a stand-in "Đăng nhập" button the header is 29px too wide on every view (9 at 340, 0 at 360). The header part is not new: production also has 29px at 320.

**T-6 (minor) Browser Back / Forward loses the plan bar.** Start a plan step, "Về kế hoạch", Back (or Back then Forward from the drill): the drill shows its hand, without the progress and the "Về kế hoạch" button. `closeBar()` when the plan mounts, `src/components/TrainingPlan.tsx`.

**T-7 (minor) Old error stays after the grid fixes the text.** Equity, P2 = `QQ+, zz`, "Tính equity" (error "Không đọc được: zz"), click AA in the grid: the box is `AA`, the error stays until the next compute. `invalidate` does not clear `err`.

## Not covered
- The expired-link message: this build has no Supabase, so it leaves the hash in the URL and has no sign-in. Needs a build with Supabase.
- A real phone keyboard; Safari and Firefox.
- No unit tests added: these are browser behaviours; `tests/ux3.test.ts` already covers `parseLast`.

## Scripts
`qa/scripts/ux3-tester-{history,midgame,links-layout,equity-icm}.cjs`, helpers in `ux3-tester-lib.cjs`. The checks for T-1 to T-5 fail until fixed (T-6 is an INFO line, T-7 is `staleError` in a detail).
