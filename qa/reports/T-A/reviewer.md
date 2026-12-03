# T-A reviewer report (T-2 difficulty levels, T-4 session report and replay)

Scope: `git diff origin/main...HEAD -- src supabase` on `feat/T-trainer-phase2` (worktree `/home/user/wt-T-trainer`).
Read: `src/lib/drillLevel.ts`, `src/lib/drillReport.ts`, `src/lib/db.ts` (loadDrillSession), `src/lib/drill.ts` (record options),
`src/components/DrillTab.tsx`, `SessionReport.tsx`, `DrillHistory.tsx`, `DrillStatsLine.tsx`, `lazyRetry.tsx`, `ErrorBoundary.tsx`,
`supabase/schema.sql` (drill_decisions), and `tests/t4-report.test.ts`.
Repro scripts are in the session scratchpad (`lv.mts`, `rp.mts`), run with `npx tsx`. Nothing under `src/` was modified.
I did not run vitest in this round (that tool call was declined). Test status comes from the developer/tester rounds.

No critical findings. Overall: the pure layers (`adaptStep`, `parseLevelState`, `sessionReport`, `replaySpot`) are well structured and
validated. `replaySpot` has round-trip tests for PKO, ICM bubble with field, short-handed SNG, recorded field size and recorded ante.
RLS covers `loadDrillSession`: the `for all using (auth.uid() = user_id)` policy, anon is revoked, and there is no DDL. The findings
below are mostly about lifecycle edges in DrillTab.

---

## R-1 (major): a config with no node types can be started at Cấp 1, then breaks the running drill after auto-promotion
- **Where:** `src/components/DrillTab.tsx:353` (errors computed on `levelConfig(draft, level)`), `:393` (start enabled), `:167` (`prepare` re-applies `levelConfig` with the *current* level); `src/lib/drillLevel.ts:46-49`.
- **What:** at Cấp 1, `levelConfig` overrides `nodes` to `['open']`, so a draft with `nodes: []` passes validation. The active config keeps `nodes: []`. When the level later becomes 2 (auto-promotion or a manual select change), `levelConfig(active.config, 2)` passes `nodes: []` through, and `generateSpot` throws.
- **Scenario:** under Tự chọn, untick both "Open shove" and "Call vs shove" (the start button disables). Switch to Cấp 1: the errors disappear (checkboxes are disabled and show "open" ticked), so press Bắt đầu. Play 30 good answers and get promoted to Cấp 2. The pre-fetched spot was generated at Cấp 1 and is fine. The following `prepare` throws `DrillSetupError('Chọn ít nhất một loại tình huống', retry=false)`. The drill stops with no "Thử lại", in the middle of a promotion the user earned. The same happens on a manual switch to Cấp 2 or to Tự chọn.
- **Repro (CONFIRMED):** with `draft = {...defaultDrillConfig(gg), nodes: []}`, `drillConfigErrors(levelConfig(draft,1), gg)` returns `[]`, `drillConfigErrors(levelConfig(draft,2), gg)` returns `['Chọn ít nhất một loại tình huống']`, and `generateSpot(gg, levelConfig(draft,2))` throws with `retry=false`.
- **Fix:** validate the raw draft's `nodes` regardless of level, i.e. compute the errors on the draft, not on `levelConfig(draft, level)` (or validate both). Alternatively, make `levelConfig(c, 2)` fall back to `['open','call']` when `c.nodes` is empty. Add a test: at Cấp 1 with `nodes: []`, `levelConfig(...,2)` still validates.

## R-2 (major): an aborted or errored replay run is silently dropped, and its partial result is never reported
- **Where:** `src/components/DrillTab.tsx:205-211` (`stopRun` sets `rp = null`), `:294-299` (`cancel`), `:414` ("Thử lại" calls `start(config, settings)` without the replay items), `:179-182` (`replayDone` is only set when a normal spot is shown).
- **What:** the replay state only finishes through `show()` of a normal spot. Huỷ during a replay solve, a worker error on one item (ICM solve failure, worker crash), or Chia lại all null `rp`. "Thử lại" then restarts a *normal* drill. The remaining items are lost, and the user never sees "Drill lại xong: g/k". Similarly, if every item is skipped and the following `prepare` fails (for example because of R-1, or NO_SPOT), `replayDone` is never shown, so the skipped note is lost too.
- **Scenario:** the user clicks "Drill lại 10 lỗi này" and answers 4 replays. Item 5 is a slow ICM solve, so the user presses Huỷ, then Thử lại. A random normal spot appears. The other 6 mistakes and the 4 graded replays have vanished from the session panel. AC 6 ("then returns to normal drilling") only holds on the happy path.
- **Fix:** in `cancel()` and on a worker error, keep the unfinished items. For example, stash `{items, k, pos, good, n, skipped}` and make "Thử lại" resume the replay with them. At minimum, publish `replayDone` (with the counts so far) whenever `rp` is dropped with `rp.n + rp.skipped > 0`.

## R-3 (minor): the report ErrorBoundary is not keyed, and its fallback has no "Đóng báo cáo"
- **Where:** `src/components/DrillTab.tsx:689-701` (`ReportPanel`), `src/components/ErrorBoundary.tsx` (fallback has only "Thử lại").
- **What:** if the `SessionReport` chunk fails to load (offline, or a redeploy replaced the hash) or the report throws on render, the panel shows the error with only "Thử lại". `store.report` stays set, so the panel cannot be closed. The boundary also survives a change of `view`, because `ReportPanel` stays mounted, so opening a different session from history still shows the old error.
- **Scenario:** the user is offline and clicks "Báo cáo phiên". An error panel appears and stays in the right column until the network returns. "Phiên mới" closes it only for the current session's report.
- **Fix:** use `<ErrorBoundary key={view.current ? 'cur' : view.id} onReset={...}>`, and render a close action in the fallback. For example, add an optional `onClose` prop to ErrorBoundary that shows "Đóng" and runs `store.set({ report: null })`. PLAUSIBLE (reasoned from the code; it needs a chunk failure to trigger).

## R-4 (minor): an open past-session report survives sign-out / account switch
- **Where:** `src/components/DrillTab.tsx:90` (`store.report` is module state), `:339-340`, `:696` (`key = view.id`); `SessionReport.tsx:26-35`.
- **What:** `report: {id}` is not cleared when `uid` changes. If the rows were already loaded, the `SessionReport` instance keeps showing them (its `db` state, same key) after sign-out or after another user signs in on the same browser. If they were not loaded yet, the request runs under the new identity: for anon it fails with "permission denied" (anon is revoked), and for another user it returns 0 rows, shown as a "0 quyết định" report.
- **Fix:** close the report when the user changes, e.g. `useEffect(() => store.set({ report: null }), [uid])`, or store the owner uid in `ReportView` and ignore a view whose owner differs. PLAUSIBLE.

## R-5 (minor): `loadDrillSession` silently truncates at 1000 rows, and the signed-out report can be partial
- **Where:** `src/lib/db.ts:131-141`; `DrillTab.tsx:340` (signed-out uses `local`, capped at `LOCAL_HISTORY_MAX = 500` across all sessions).
- **What:** the report header shows `n`, accuracy, worst-N and so on as if they were complete. For a signed-in session with more than 1000 decisions, only the first 1000 are counted. Signed out, the oldest session in history may have been partly evicted from the 500-entry buffer, and its report covers only the surviving tail, with no note.
- **Fix:** when `rows.length === limit` (DB) or when the session's first record is the oldest in `local`, show a note such as "Chỉ hiển thị {n} quyết định đầu / cuối của phiên". Low effort. PLAUSIBLE (by construction).

## R-6 (minor): "Drill lại" starts a run with an unvalidated fallback config
- **Where:** `src/components/DrillTab.tsx:269-274` (`startReplay`), `:422` (`fallback={{ config: draft, settings }}`); `SessionReport.tsx:93` (button gated only by `items.length`).
- **What:** when no drill is active (a report opened from history), the replay starts with `draft` even if `errors.length > 0` (e.g. min > max). The replay items themselves run fine. When the queue ends, `prepare` throws the config error (`retry=false`), so the drill ends in an error right after the replay. Combined with R-2, the "Drill lại xong" line is also lost.
- **Fix:** pass `errors.length === 0` down and disable the button with a hint, or after the replay fall back to `levelConfig(defaultDrillConfig(settings), level)` when the draft is invalid. PLAUSIBLE.

## R-7 (minor, maintainability): level banner and progress copy hardcode level 2
- **Where:** `src/components/DrillTab.tsx:399-401` (banner text "Lên Cấp 2" / "Xuống Cấp 1"), and the `'up' | 'down'` change with no target level.
- **What:** this is correct while `MAX_LEVEL = 2`. With T-B (levels 3–4), going up from 2 to 3 would still print "Lên Cấp 2 — Trung bình …" and going down from 4 would print "Xuống Cấp 1".
- **Fix:** carry the new level in the change (e.g. `change: { dir: 'up', to: 3 }`) and build the copy from a `LEVEL_BANNERS: Record<DrillLevel, …>` table next to `LEVEL_LABELS`. Do it now while the surface is small.

## R-8 (minor, perf): the current-session report rebuilds all replay spots after every answer
- **Where:** `src/components/SessionReport.tsx:45-46`.
- **What:** with the current-session report open, `records` changes on every answer. That reruns `sessionReport` and then `replaySpot` for up to 10 worst spots. For ICM spots each call runs `gameFromSettings` (realistic field and merge).
- **Measured:** about 13.5 ms for 10 rebuilt 9-max ICM PKO bubble spots, and about 3.3 ms for `sessionReport` on 500 records, both on the main thread for each answer while the report is open. This is acceptable today but sits on the answer path.
- **Fix (optional):** build the items lazily in the "Drill lại" click handler. Only `items.length` is needed for the label, and a cheap validity pre-check, or memoising per record `id`/`created_at`, would provide it.

---

### Checked and OK (no finding)
- **`adaptStep`:**
  - demotion is checked before promotion;
  - the window is cleared on a change;
  - replays, Tự chọn answers and answers dealt at a different level (`spot.level !== state.level`) are ignored;
  - with auto off, the window updates but the level does not change;
  - the bounds at Cấp 1 and at MAX_LEVEL hold.
- **`parseLevelState`:**
  - malformed JSON, the wrong `v`, an unknown level (including 3+) or a bad entry fall back to the default;
  - the window is trimmed to 30 and entries are copied field by field (extra keys are stripped);
  - the key is per uid / `anon`, and `useLayoutEffect` loads it before paint.
- **Abort/run lifecycle:**
  - `startReplay` goes through `newGen()`, so the solve, the pre-solve and the ICM queue are aborted;
  - `produce` captures `run` so that late results of an old generation are dropped by the `g !== gen` checks;
  - the pre-solve during the last replay item correctly falls through to `prepare`.
- **`loadDrillSession`:**
  - there is no explicit `user_id` filter, but RLS (`for all using ((select auth.uid()) = user_id)`) restricts reads to the user's own rows;
  - `session_id` is a uuid, and `newSessionId` always produces a valid v4;
  - rows go through `readRecord`;
  - `drill_decisions_user_idx (user_id, created_at desc)` bounds the scan to the user's rows, so no new index is needed.
- **The report never crashes on malformed `spot` jsonb:**
  - `spotNode` validates n, hero, opener and stacks, and the position and stack tables fall back to "Không rõ";
  - `levelGroupOf` tolerates any `level` value;
  - in `replaySpot`, the validation list and the PKO-without-bounty check both return null.
- **lazyRetry:**
  - `SessionReport` and `DrillHistory` each have a stable wrapper and share the retry generation;
  - the ErrorBoundary "Thử lại" path reloads a failed chunk (but see R-3 for closing).
- **Keyboard:** the report heading takes focus with `tabIndex=-1`, which is not a CONTROL, so Space and S/C/F keep working. The CONTROL guard on report buttons is unchanged.
- **Records:** `level: null` (Tự chọn) and absent `level` (B-6, "Không rõ") are kept distinct, which AC 8 requires. The spec text says "absent means Tự chọn", but the implementation's null/absent split is the better reading. Suggest updating the BACKLOG wording.
