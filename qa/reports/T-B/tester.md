# T-B tester report: RNG mode, timebank, levels 3–4

Worktree `/home/user/wt-T-B`, branch `feat/T-B-rng-timebank` (HEAD 1961bf6). Preview on port 4173 (now stopped). I changed nothing under `src/`. The `qa/reports/B-6/tester-mobile.png` screenshot that b6-tester overwrote has been restored.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before my file was added) | pass, 607/607 in 37 files |
| `npm test` (with the new `tests/tb-edge.test.ts`) | 1 fails on purpose (T-1); the other 23 new tests pass |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass, 131/131 |
| `qa/scripts/b6-tester.cjs` | pass, 79/79 |
| `qa/scripts/ta-tester.cjs` | pass, 41/41 |
| `qa/scripts/ta-tester-explore.cjs` | pass, 46/46 |
| `qa/scripts/tb-tester.cjs` | pass, 87/87 |
| `qa/scripts/tb-tester-explore.cjs` (new) | 40/42; the 2 failures are T-1 and T-2 |
| RNG roll shown on every hand (40 hands, open and call nodes) | pass |
| RNG mixed grading (followed → Best; against the roll → at least Inaccuracy); pure hands' `followed` = the EV-best action | pass |
| "Đúng tần suất x/y" matches the records | pass |
| Timeout grading (worse-EV action, loss = stake, at least Inaccuracy, ms ≈ tb, both feedback lines) | pass, 3/3 |
| Pause while the settings dialog is open (F key blocked; ms excludes the pause) | pass |
| Pause while hidden (hidden 6 s with a 5 s timebank → no timeout; ms excludes it) | pass |
| Pause on a tab switch (6 s away → no record; back on the same hand with time left) | pass |
| Answering at the timeout: only one record per hand | pass |
| Answering at the timeout: a late answer is graded as in time | **fail (T-2)** |
| Tự chọn toggles: timebank select enabled only in speed mode; a change mid-hand applies from the next hand; 15 s works; speed off → no timer, ms still recorded, no `tb` | pass |
| Cấp 2→3 promotion (seeded), roll shown afterwards | pass |
| Cấp 3→4 promotion (tb-tester) | pass |
| Cấp 4→3 demotion on a timeout (banner "tắt timebank"; stored level 3; window reset; roll kept, timer gone) | pass |
| Cấp 3→2 demotion (banner "tắt RNG"; no roll and no timer afterwards) | pass |
| Replay of timeout records (no timebank) | pass |
| Replay of RNG records (RNG on, new roll) | pass |
| Replay of RNG records: the replayed hand is the recorded mistake | **fail (T-1)** |
| Report "Thời gian TB" and "Hết giờ: n" equal values computed from the records; timeout rows show "hết giờ:" | pass |
| Mobile 390px (Cấp 4 hand with timer and roll, RNG feedback, modes row): no horizontal overflow | pass (one polish item, T-3) |
| Console errors and page errors, all scripts | none |

## Findings (highest priority first)

### T-1 (major): "Drill lại" of an RNG record can deal a different hand than the mistake being replayed
- **Where:**
  - `src/components/DrillTab.tsx:240-241`: `show()` passes the replay's fixed-class dealer to `M.dealModes(s.r, modes, deal)` with `modes.rng = !!replay.rng`.
  - `src/components/DrillModes.tsx:27-31`: `dealModes` wraps every RNG deal in `dealRng`.
  - `src/lib/drillRng.ts:54-57`: `dealRng` replaces the fallback with a random mixed class 25% of the time.
- **Result:** at any replayed node that has a mixed class, about 25% of replays show another hand. `settle(rp, replay, …)` at `DrillTab.tsx:397` then retires the original mistake based on that other hand.
- **Repro (browser, `qa/scripts/tb-tester-explore.cjs` section 2):**
  1. Choose Tự chọn, turn on "Chế độ RNG", set 6 seats and Tay khó to 100%, and start the drill.
  2. Play 40 hands, answering S/C and F alternately.
  3. Open "Báo cáo phiên" and click "Drill lại 10 lỗi này". Answer each replayed hand and read the hand label in the feedback.
  4. Run 1 dealt T9o and 75o, which are not in the worst list; both records have `rng.mixed = true`.
  5. Run 2 dealt 52s (`rng.mixed = true`) instead of Q3o. Q3o was never dealt, yet the replay run ended as "xong".
- **Repro (unit):** `tests/tb-edge.test.ts` › "a replay in RNG mode always deals the replayed class". With `Math.random` mocked to 0.1, `dealModes(report-with-one-mixed-class, {rng:true}, fixed-KK-dealer)` returns class 9 instead of 14 (KK).
- **Expected:** a replay always deals the recorded class, with a new RNG roll ("Dựng lại đúng … và tay").
- **Actual:** the hand is replaced by a mixed class about 25% of the time; the original mistake is marked done and the record stores the wrong hand.
- **Suggested fix:** for replays, draw the roll without `dealRng`. For example, add an option to `dealModes` that skips mixed dealing, or call `drawRoll()` directly in `show()` when `replay`.

### T-2 (minor): an answer given after the timebank has run out, but before the next 100 ms tick, is graded as answered in time
- **Where:** `src/components/DrillTab.tsx:387-394`. `answerSpot` never checks whether the countdown has already reached 0. The timeout only fires from the interval in `DrillModes.tsx:62-70` (`TICK_MS = 100`).
- **Repro:**
  1. Choose Tự chọn, turn on "Chế độ tốc độ", set 5 s, and start the drill.
  2. On a new hand, block the main thread for 5.3 s, then dispatch an F keydown before any tick runs (`tb-tester-explore.cjs` section 3e).
  3. The record has `{ms: 5317, tb: 5, timeout: undefined, grade: "best"}` (run 1: `ms` 5325).
- **Real-world reach:** in normal use, a click up to about 100 ms after the deadline, or longer if the main thread is busy (a solve finishing, GC), is accepted. Four near-deadline trials without a blocked thread were all handled correctly: `ms` ≈ 4910, one record each.
- **Expected:** "whichever is recorded first wins" should hold against the deadline itself, not against when the tick happens to run. An answer recorded when `remaining ≤ 0` should be scored as a timeout, or at least `ms` should be capped at `tb·1000`.
- **Actual:** it is graded normally (here Best), with `ms` greater than the timebank.

### T-3 (polish): the "Độ khó" select truncates the Cấp 3 / Cấp 4 labels at 390px
- **Where:** the `DrillTab.tsx:563` option labels (`levelLabel`).
- **Repro:** at a 390×844 viewport with Cấp 4 stored, the closed select reads "Cấp 4 — Chuyên gia (tay s…", so the "RNG, timebank 8 s" part is cut off. The page does not overflow, and the opened option list shows the full text.
- **Expected vs actual:** the closed select should show what the level means; it is cut off. The level description line below the config panel ("Do cấp độ quyết định: …") does show the full text when the config is open, so this is cosmetic only.

### Notes (not bugs)
- The Tự chọn toggles (RNG, speed, seconds) are not persisted across a reload; `modeStore` is in memory only. This matches the spec ("Persistence: still none beyond the jsonb keys").
- With automated instant answers the session shows "Thời gian TB: 0.0 s". This is correct for 30–90 ms decisions.

## New tests

### `tests/tb-edge.test.ts` (24 tests; 23 pass, 1 fails on purpose for T-1)
- **RNG boundaries:**
  - freq 1−0.1 and 0.1 are mixed; |diff| = 0.3 exactly is not; NaN freq or diff is never mixed.
  - Thresholds at T = 10 and T = 90 (roll T−1 → play, roll T → fold); `drawRoll(()=>1)` returns 99.
  - Following a roll that points to the EV-worse action is Best and keeps the true loss.
  - Going against the roll on the EV-best action is Inaccuracy with loss 0, and the "Sai tần suất" line is exact.
  - A timeout on a mixed or pure hand is never followed and is at least Inaccuracy.
- **Timeout corner cases:**
  - An exact EV tie records fold with zero loss and is still Inaccuracy.
  - A 2bb-gap timeout is a Blunder (the grade is not capped).
  - `scoreModes('timeout')` without a roll never calls the user scorer.
- **Countdown:**
  - `setPause` is idempotent; clearing an absent reason is a no-op.
  - With two overlapping pause reasons, the countdown resumes only after both clear.
  - `remaining` clamps at 0; a clock going backwards adds no time.
  - `decisionMs` handles −5, NaN and ±Infinity, rounds, and caps.
- **Levels 3–4:**
  - 20 timeouts at Cấp 4 demote to 3 with the "tắt timebank" banner.
  - Cấp 3 demotes to 2 ("tắt RNG") and promotes to 4.
  - Cấp 4 never goes above MAX_LEVEL.
  - A record dealt at another level is not counted.
  - `parseLevelState` rejects 0, 5, "3" and 3.5, and keeps `t:false`.
  - `levelModes` precedence: under a level the custom toggles are ignored; under Tự chọn `secs` is ignored when speed is off.
- **Stats:**
  - A negative or string `ms` is ignored; a non-boolean `mixed` is not counted.
  - `modesText` shows only the parts with data and formats to 0.1 s.
- **RNG dealing:**
  - With no mixed class, `dealRng` always uses the fallback.
  - **Fails (T-1):** a replay in RNG mode must keep the replayed class.

### `qa/scripts/tb-tester-explore.cjs` (new one-off browser exploration)
- Usage: `node qa/scripts/tb-tester-explore.cjs [baseUrl] [screenshotDir]`.
- Covers every exploration item in this round. Screenshots from this run are in the session scratchpad (`tbshots/`), not in `qa/reports`.
