# B-81 code review (reviewer)

Scope: `git diff origin/main...HEAD` on `feat/b81-range-import` (4 commits), checked against `docs/specs/B-81.md` and CLAUDE.md.
Checks run: `tests/b81-range-import.test.ts` passes (27/27). Production build to a scratch dir succeeds. `RangeImport` is its own lazy chunk at 12.54 KB, 5.01 KB gz; it shares `preflopStudy` / `shippedCharts` / `pushfoldMulti` chunks; `RangesTab` (index) pulls in none of nashChart/preflopStudy/compute.
Repro: `qa/scripts/b81-reviewer-repro.test.ts`. It asserts the current behaviour behind R-2..R-5 and is skipped by `npm test`. Run it with `B81_REPRO=1 npx vitest run --dir qa/scripts b81-reviewer-repro`; 4/4 pass, which confirms the behaviour.

No security issues: no `dangerouslySetInnerHTML`, all text is rendered by React, no secrets, no new network endpoints. Worker channel use is correct: `rangeImport` is separate from Study's `preflop`; the token and `ch.latest` both guard results and progress, and Huỷ does not abort the worker. Lazy boundaries match the spec. Chart maths (`chartRangeAt`, weights rounding) and the action options match the spec.

## R-1 (major, PLAUSIBLE): an arriving result moves focus to "Thay range" while the user is typing, so the next Space or Enter replaces their range
`src/components/RangeImport.tsx:182`. The effect `useEffect(() => { if (pending) replace.current?.focus(); }, [pending])`.
- Scenario: the grid holds a painted range that is not saved. The user starts an off-grid import (live solve, up to about 6 s at 9-max) and starts typing in the `Text` textarea or the "Tên range" input. The result arrives, the grid is non-empty, so `pending` is set and focus jumps to `Thay range`. The next keystroke is a Space between words, or Enter. That activates `Thay range` and replaces the painted range. There is no undo, so the work is lost.
- The same jump happens on every remount of the form while a result is pending (tab switch). That case is harmless.
- Fix: move focus only when the user is not working in another field. For example, focus only if `document.activeElement` is the body, `button.current`, the Huỷ button, or inside `.ri-form`. Otherwise announce the result through the existing `role="status"` line (for example "Có range mới chờ xác nhận"). The spec sentence "Focus moves to Thay range" should get the same guard.

## R-2 (minor, CONFIRMED): the status "Đã nạp X (y% combos)" stays after the grid changes
`RangeImport.tsx:58` (set in `applyImport`) and `:222` (shown whenever nothing is running). It is cleared only by `beginImport`.
- Scenario: import "BTN open 25bb", then click Xoá lưới, paint, or Text → lưới. The `.ri-loaded` caption disappears correctly (identity check), but the status line next to the button still reads `Đã nạp BTN open 25bb (18.3% combos)` above an empty or different grid. It also survives tab switches and form close/reopen. Repro test "R-2".
- Fix: give the status the same identity rule as the caption, for example `w.status && loaded ? w.status : ''`. Or keep the status's range reference and show the status only while `rangesWork.get().range === thatRange`.

## R-3 (minor, CONFIRMED): after a sign-out or account switch on another tab, a result that lands is written into the old account's work, then wiped; the UI still says it was loaded
`RangeImport.tsx:62-66` and `:55-58`, with `RangesTab.tsx:28-31` (`claimRangesWork` runs only when RangesTab mounts).
- Scenario: user A is signed in with an empty grid. They start an import, switch to Equity, and sign out (or switch account) before the result arrives. `rangesWork.owner` is still `'user-a'`, because the claim only happens on mount. `deliverImport` applies the range and suggests the name into A's work. On return, `claimRangesWork(null)` replaces the work with `emptyWork()`. The import is gone, with no caption and no pending, but the status still reads `Đã nạp …` (R-2). Repro test "R-3".
- The result is not private data, so this is not a security problem. It is a silent lost action.
- Fix (any one of these):
  - (a) Record the owner at `beginImport`. In `finishImport`, if `rangesWork.get().owner` still equals it, apply as today; when the store's owner is stale, defer: keep the result as `pending` with `owner: undefined`, meaning "decide on next mount". Then re-run `deliverImport` from RangesTab's claim effect.
  - (b) Simpler: have `claimRangesWork` re-deliver `importWork.loaded` when that range was wiped and the owner moved from A to null or B.
  - (c) At least clear `status`/`loaded` when `claimRangesWork` wipes the work.

## R-4 (minor, CONFIRMED): signing in drops a pending import although B-82 keeps the work on sign-in
`RangeImport.tsx:69-76` (`currentPending` uses strict `p.owner !== rangesWork.get().owner`) and `:180-181`.
- Scenario: a signed-out user with a painted grid imports a range, and the confirmation is shown (pending owner `null`). They sign in. `claimRangesWork(uid)` keeps the work (owner goes from null to uid) by design. The pending import is then silently discarded, although the work it would replace is the same work. Repro test "R-4".
- Fix: mirror `claimRangesWork`. Drop the pending import only when `p.owner !== null && p.owner !== owner`, or rewrite `p.owner` to the new uid when it was null. Update the spec's "owner differs" wording to match B-82 ("account switch or sign-out").

## R-5 (minor, CONFIRMED): the auto-suggested save name is not refreshed by later imports, so a save can carry the wrong name
`RangeImport.tsx:57` (`!w.name` condition).
- Scenario: a signed-in user imports "BTN open 25bb", and the name is filled in. They import "BB defend vs BTN 25bb" with Thay range, then click Lưu. The range is saved as "BTN open 25bb". Repro test "R-5".
- This follows the spec literally ("only when that input is empty"), but the effect is a mislabelled saved range.
- Fix: remember the last suggested name, for example `importWork.suggested`. Overwrite the name when `w.name === suggested`, which means the user has not edited it.

## R-6 (minor, PLAUSIBLE): after Huỷ on a live solve, the next import queues behind the cancelled solve while the status says "Đang tải dữ liệu tính sẵn…"
`RangeImport.tsx:114-119` and `:221`, with `compute.ts:74` (`ch.busy` queues `next`).
- Scenario: start an off-grid 9-max import and click Huỷ after 1 s. Switch to a grid stack and import again. The channel is still busy with the cancelled solve, and the worker is serial anyway. The new request waits up to about 5 s under "Đang tải dữ liệu tính sẵn…", which is meant to be the fast path (spec: "< 1 s"). The design choice not to abort is correct (perf F-4); only the copy is misleading.
- Fix: pass `onStart` to `computeLatest`, and show "Đang chờ lời giải trước…" until it fires; or just "Đang giải…" when `grid` is true but `onStart` has not fired.

## R-7 (minor, PLAUSIBLE): form choices reset when the hero stack changes, and the action index can silently change meaning when ante or open size changes
`RangeImport.tsx:164` (`formKeyOf`) and `:126` / `:291` (`Math.min(c.action, options.length - 1)`).
- Scenario: a BB vsRaise hero picks "3-bet" (index 2 of [Defend, Call, 3-bet, All-in]). In the settings drawer they change the open size, or the ante, so that `preflopSizes(...).threeBet[hero]` becomes null. The options shrink to [Defend, Call, All-in]. Index 2 is now "All-in", and the select shows that. The UI stays consistent, but a user who doesn't look back at the select imports a different action than they picked.
- Fix: store the picked option's label (or its picks) instead of its index, and fall back to 0 when it is gone.

## R-8 (info): bundle and test notes
- `RangeImport` chunk measures 5.01 KB gz against the spec's "≤ 5 KB" expectation. This is fine (the budget is 1.15× measured); a note for performance-engineer.
- Test coverage of the store flow is good. Not covered:
  - the `onProgress` token guard (progress from a cancelled import must not set `running`);
  - the Nash error path through `finishImport`, for example a missing row (`'Chart không có vị trí này'`);
  - the R-4 / R-3 owner transitions.

  The focus behaviour is only checked in the browser script. Consider adding the R-2..R-5 cases as regression tests once fixed: invert the assertions in `qa/scripts/b81-reviewer-repro.test.ts` and move them into `tests/b81-range-import.test.ts`.

## Files
- /home/user/wt-feat-b81-range-import/src/components/RangeImport.tsx
- /home/user/wt-feat-b81-range-import/src/components/RangesTab.tsx
- /home/user/wt-feat-b81-range-import/src/lib/rangeImport.ts
- /home/user/wt-feat-b81-range-import/qa/scripts/b81-reviewer-repro.test.ts
