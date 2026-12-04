# Reviewer — package T-B (RNG mode, timebank, levels 3–4)

Scope: `git diff origin/main...HEAD -- src supabase` on `feat/T-B-rng-timebank` (no `supabase/` changes).
Baseline: `npx tsc -p .` is clean, and `tests/tb-rng.test.ts` plus `tests/tb-timebank.test.ts` pass (36 tests).
Probe: `qa/scripts/tb-reviewer-probe.mts`, run with `npx vite-node qa/scripts/tb-reviewer-probe.mts`. It uses `qa/scripts/tb-reviewer-oldlevel.tmp.ts`, which is origin/main's `drillLevel.ts` with its imports re-pointed.

No critical or major issue found. The timer lifecycle holds up:
- The interval only runs while a live timed hand is counting down. It is stopped on answer, timeout, pause and unmount, so it does not leak.
- The visibility listener is removed on unmount.
- In an answer/timeout race the first one recorded wins, because of the `answerSpot` guard. `loading` is never true while an unanswered hand is shown, so the guard cannot swallow a timeout.
- Pause reasons set while no clock exists carry over to the next hand.
- An exact EV tie on a timeout records fold with grade Inaccuracy, as the spec says.
- `parseLevelState` rejects levels 0, 5, `"3"` and 3.5, and non-boolean `t`.

## R-1 (minor): a remounted hand keeps the first mount's `onTimeout`/`live` closures, so a timeout can be saved for the wrong user. CONFIRMED (clock part); save outcome PLAUSIBLE
- **Where:** `src/components/DrillModes.tsx:84-85` (`clockShow`) and `src/components/DrillTab.tsx:674-679` (the `SpotView` effect).
- **What's wrong:** `clockShow` only builds a new `clock` (with `live` and `onTimeout`) when the key changes. When the same `Prepared` is shown again after a remount, it only clears the `view` pause and keeps the old callbacks. The old `onTimeout` reads `uidRef` from the first `SpotView` instance. That ref stopped updating when the instance unmounted.
- **Failure scenario:**
  1. A timed hand (Cấp 4) is on screen.
  2. The user switches to the Ranges tab. `SpotView` unmounts and the clock pauses.
  3. The user signs out, or the Supabase session expires, or they sign in to account B.
  4. They come back to Trainer. `store.cur` is the same object, so `clockShow` reuses the old closure.
  5. When the timer runs out, `answerSpot('timeout', <old uid>)` runs. Signed out, it calls `saveDrillDecision(oldUid)` instead of writing to localStorage. That shows the "phiên đăng nhập đã hết hạn" error and drops the decision. Signed in as B, the insert carries A's `user_id` and RLS rejects it.

  A click answer in the same state uses the current uid, so only the timeout path is affected. The probe shows this: after show → `clockPause('view', true)` → show again with a new callback, `timeout fired by: [ 'instance-1 (uid A)' ]`.
- **Suggested fix:** in `clockShow`, always replace `clock.live` and `clock.onTimeout` when the key matches (`else { clock.c = setPause(...); clock.live = live; clock.onTimeout = onTimeout; }`). Simpler still: have `onTimeout` read the uid from a module-level value rather than a per-instance ref. Add a regression test: show, pause view, show again with a new callback, run fake timers, and check that the second callback fires.

## R-2 (minor): rolling back to a pre-T-B build silently resets every Cấp 3/4 user to Cấp 1 and wipes their window and their "Tự động off" choice. CONFIRMED
- **Where:** `src/lib/drillLevel.ts:196-200`, 257-265. The `LevelState` format stays `v: 1` while its meaning widens.
- **What's wrong:** origin/main's `parseLevelState` rejects `level: 3|4` and returns the default `{ level: 1, auto: true, window: [] }`. The next answer then writes that default back. The probe shows `{"v":1,"level":4,"auto":false,…}` parsing to `{"v":1,"level":1,"auto":true,"window":[]}` with the old parser.
- **Failure scenario:** CLAUDE.md's release step 5 says to revert the merge if production breaks. If T-B ships, users reach Cấp 3/4, and the merge is reverted, they all drop to Cấp 1, and "auto off" turns back on. Re-shipping does not restore their state.
- **Suggested fix:** pick one of these now, before old clients can see level 3–4 states:
  - Document that reverting T-B resets levels. This is cheap and may be enough.
  - Make `parseLevelState` clamp unknown higher levels to `MAX_LEVEL` (keeping `auto` and the window) instead of resetting to the default. This protects future level additions.

## R-3 (minor): the "lazy" modes chunk is a hard dependency of every drill start, and it is actually fetched when the view mounts. PLAUSIBLE
- **Where:**
  - `src/components/DrillTab.tsx:342`: `Promise.all([produce(...), modesReady()])`
  - `src/components/DrillTab.tsx:473-479`: the `blocked` and visibility effects call `modesReady()` on mount.
  - `src/components/DrillTab.tsx:645`: `ModesRow` is in the always-rendered `ConfigPanel`.
- **What's wrong:**
  1. A failed `DrillModes` chunk fetch fails the whole drill start ("Thử lại"), including Cấp 1–2 and Tự chọn with both toggles off, where no mode is needed. The fallback branches in `show`/`answerSpot` (`!M`) are therefore dead code. One of them would grade a timeout as `fold` rather than the worse action (`DrillTab.tsx:392`).
  2. The header comment and the bench budget assume the chunk loads "with the first spot's solve". In fact it is requested as soon as the Drill view mounts, because of the effects and `ModesRow`. The chunk is small, so the cost is low, but the stated loading model is wrong.
- **Failure scenario:** on a flaky network after a deploy, the hashed `DrillModes-*.js` returns 404 or fails. A Cấp 1 user cannot start a drill, even though their hand needs none of the chunk. They do see the correct "Không tải được dữ liệu…" message, and a reload fixes it.
- **Suggested fix:**
  - Either accept the hard dependency and delete the `!M` fallbacks and the comment, or only await `modesReady()` when `modesAt(level)` has rng or a timebank, falling back to "no modes".
  - Fix the comment and the bench note to match what is actually fetched.

## R-4 (minor): decision-time stats can include bogus `ms: 0` values and mix untimed with timed answers. PLAUSIBLE
- **Where:** `src/components/DrillTab.tsx:393` (`ms: M ? M.clockStop(s.cur) : 0`), `src/components/DrillModes.tsx:98-101` (`clockStop` returns 0 for another key) and `src/lib/drill.ts` `drillStats` (`isNum(sp.ms) && sp.ms >= 0`).
- **What's wrong:** `ms` is always stored. It is 0 whenever the clock does not belong to `s.cur`: `M` not loaded (see R-3), or an answer arriving before the `SpotView` passive effect ran `clockShow`. Those 0s count in `msN` and pull down "Thời gian TB". Separately, "Thời gian TB" averages replays and untimed answers together with timebank answers. The spec does say "every answer", but a Cấp 4 user's "Thời gian TB" then blends in their untimed replays.
- **Failure scenario:** the user presses Space and then F within one frame, before the effect runs. A rapid keyboard user can do this on a fast machine. The record stores `ms: 0`, which is not their real time.
- **Suggested fix:**
  - Have `clockStop` return `undefined` for a foreign key and omit `ms` in that case. `drillRecord` already omits `undefined` keys.
  - Optionally, show the average over timed answers (`tb` present) separately.

## R-5 (minor, maintainability): the clock's pause state lives in two places
- **Where:** `src/components/DrillModes.tsx:48-50`, 81-95. These are the module `pauses` Set and `clock.c.pauses`. The `hidden`/`dialog` updates arrive asynchronously through `modesReady().then` from `DrillTab` effects.
- **What's wrong:** it is correct today, because `DrillTab` re-syncs `hidden` and `dialog` on every mount and `SpotView` handles `view`. But it depends on effect order (child `clockShow` before parent re-sync) and on the microtask hop. Example: after a remount the clock can run for one microtask with a stale `hidden`/`dialog` reason. That is harmless now, but easy to break, for example if the visibility effect moves into `SpotView` or someone adds a reason that is not re-synced.
- **Suggested fix:**
  - Keep a single source: derive the clock's pauses from the module Set whenever `sync()` runs, and drop `Countdown.pauses` from the UI path.
  - Call `clockPause` synchronously when `M` is already loaded (`M ? M.clockPause(...) : modesReady().then(...)`).
  - Or document the ordering contract next to `clockShow`.

## Checked, no finding
- **Answer/timeout race:**
  - `tick` stops the interval before calling `onTimeout`.
  - `answerSpot` guards on `cur`/`answer`/`loading`.
  - `clockStop` stops the ticker on a click answer.
  - `live()` stops any tick that belongs to a replaced or answered hand.
- **Settings dialog:** it is modal (`aria-modal`, and the keyboard is blocked through `keys.current.blocked`). The `dialog` pause also covers a hand that lands while the dialog is open (`startCountdown(..., [...pauses])`, then `tick` shows "(tạm dừng)").
- **RNG:** the roll is drawn once in `show()` and fixed on `Prepared`, so a re-render does not re-roll. `isMixed` agrees with the `hard` flag set in `dealRng`, because 0.3 < `HARD_BB` 0.5. A timeout on a mixed hand counts as not followed. The feedback strings match the spec.
- **Replay:** replays are never timed. An RNG record replays in RNG mode with a new roll (`replaySpot` sets `rng` from `isObject(s.rng)`). Replay records carry `replay: true`, so `adaptStep` ignores them.
- **Levels:** `levelGate`/`adaptStep` cover 2→3→4 promotion and 4→3→2 demotion with banners. Timeouts count as hard in the window. A mid-hand level change does not count the hand, because `spot.level` no longer matches.
- **DB:** the `action` column stores shove/call/fold for timeouts, which passes `drill_decisions_action_check`. The new spot keys add about 80 bytes, well under the 4000-byte `spot` check.
- **Re-renders:** the ticks only touch `timerStore`, so only `TimerBar` re-renders.
