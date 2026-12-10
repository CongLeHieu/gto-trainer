# Reviewer: package "Bàn của tôi" (B-58, B-60, B-61, B-65a)

Branch `feat/B-58-my-table` (worktree `/home/user/wt-B-58`). Scope: `git diff origin/main...HEAD -- src`. Read-only. The repro scripts are in the session scratchpad and were run with `vite-node` against the worktree sources. Nothing was written under `src/` or `qa/scripts/`.

Summary: there are 2 major bugs, both in the "Xoay button" path of table mode. Satellite generation, premium dealing, the bounded unit, the B-65(a) verdict, table record and replay rebuild, and the PKO `effectiveChoice` change all checked out. The merge with `origin/fix/backlog-bugs-1` conflicts only in `docs/BACKLOG.md`.

---

## R-1 (major, CONFIRMED): with rotation on, the drill dies with no "Thử lại" as soon as a turn has no drillable node

- **Where:**
  - `src/components/DrillRun.tsx:135-147` (`prepareTable`)
  - `src/lib/drillTable.ts:72` and `:82`
- **What's wrong:** `prepareTable` loops over `n` turns (`attempts = settings.stacks.length`) to skip turns that have no real decision. `generateTableSpot` is called inside that loop, and it throws `DrillSetupError(NO_NODE, retry=false)` whenever the plan for that turn has no nodes. The throw is not caught, so it ends the whole run instead of moving on to the next button position. It is common for some turn to have no nodes:
  - With the hero at UTG there are no call nodes.
  - An open there needs an effective stack ≤ 12bb.
- **Repro:** 6-max, every stack 15bb, hero seat 1, button seat 1, rotate on.
  - `tablePlan` gives nodes `4, 2, 1, 0, 5, 5` for turns 0..5.
  - `generateTableSpot(s, c, 3)` throws `DrillSetupError "Bàn này không có tình huống push/fold …"` with `retry=false`.
  - In the app, the 4th generated spot is the prefetch after the 3rd hand. When the user clicks Tiếp, `land` shows the error with no "Thử lại".
  - "Chia lại" resets `tableTurn = 0` (`DrillRun.tsx:256`), so the run fails again at the same turn.
- **Related:** `start(..., 'resume')` also resets `tableTurn` to 0. That happens on "Thử lại", or on `next()` when there is no prefetch job, and the rotation restarts at the settings' button.
- **Fix:**
  - In `prepareTable`, with `rotate`, build the plan per turn and skip turns with no nodes, for at most `n` turns. Throw `NO_NODE` only when every turn is empty.
  - The simplest way: catch `DrillSetupError` inside the loop when `config.rotate`. A better way: a `nextTableSpot(turn)` helper in `drillTable.ts` that advances `turn` past empty plans.
  - Do not reset `tableTurn` on `'resume'`.
  - Add a regression test with the 15bb fixture above: 12 consecutive turns must all yield a spot.

## R-2 (major, CONFIRMED): with rotation on, the start button stays disabled when the current button gives the hero no node, even though other turns have some

- **Where:**
  - `src/components/DrillTable.tsx:34-39` (`planInfo` returns the turn-0 `p.errors`)
  - `src/lib/drillTable.ts:72`
  - `src/components/DrillTab.tsx` (`blockedStart`)
- **What's wrong:** `planInfo` counts nodes over the whole rotation for the summary, but returns only the turn-0 plan's errors, and those disable "Bắt đầu drill". With rotation off, the error even says "— thử bật Xoay button". The user turns rotation on and the button stays disabled.
- **Repro:** 6-max, every stack 15bb, hero seat 1, button seat 4, `rotate: true`. `planInfo` returns:
  - summary `"… · xoay button · chipEV, PKO · 17 tình huống"`
  - errors `["Bàn này không có tình huống push/fold (người shove ≤ 20bb) cho ghế của bạn"]`
  - So the summary says there are 17 spots, and Start is disabled.
- **Fix:**
  - With `rotate`, `planInfo` should report `NO_NODE` only when `nodeCount(s, c) === 0`, and keep game errors as they are.
  - `generateTableSpot` / `prepareTable` must then start from the first non-empty turn (see R-1).

## R-3 (minor, CONFIRMED by code): unrounded default bounties shown in the drill ("bounty 1.4142135623730951×")

- **Where:**
  - `src/components/DrillRun.tsx:414` (`bounty {bounties[pos]}×`)
  - `src/lib/drillExplain.ts:50` (`${bounties[best]}×`)
- **What's wrong:** B-61 makes a missing per-seat bounty default to `bountyMean` = (field / left)^progressive, which is irrational in general (1.41421…, 11.1803…).
  - Before, the drill only showed drawn bounties, which were already rounded.
  - Table mode on a PKO event without per-seat bounties now shows the raw float on every seat and in the "Bounty: … cover …" explanation.
  - The plan preview already uses `fmtBb` (`DrillTable.tsx:66`).
- **Scenario:** GG PKO at the mid stage, per-seat stacks entered, no bounties, drill "Bàn của tôi". Each seat shows "bounty 1.4142135623730951×".
- **Fix:** format with `fmtBb(...)` (or 2 decimals) in both places.

## R-4 (minor, CONFIRMED by reasoning): if the DrillTable chunk fails to load, table mode stays disabled even after a successful retry

- **Where:** `src/components/DrillTab.tsx:218-219`
- **What's wrong:**
  - `useEffect(() => { if (table && !T) tableReady().then(loadedTable, () => {}); }, [table])` swallows the failure and runs only when `table` changes.
  - After a failure, the `TablePanel` `LazySlot` shows the error boundary. Its "Thử lại" calls `retryFailedLoads()`, and the lazy panel loads the chunk again, which sets `T`.
  - Nothing calls `loadedTable()`, so `tableLoaded` stays false and `plan` stays null. `blockedStart` stays true and the summary stays "Bàn của tôi".
  - Switching the select away and back does not help either, because the effect is guarded by `!T`. Only remounting DrillTab (switching tabs) recovers.
- **Scenario:** a deploy replaces the hashed chunk while the tab is open. The user selects "Bàn của tôi", the load fails, they click Thử lại in the panel, the panel appears, and Start stays disabled.
- **Fix:**
  - Drop the `!T` guard, i.e. `if (table) tableReady().then(loadedTable, …)` (memoised, so it is cheap). Or derive the flag as `tableLoaded || T !== null` and re-render when the lazy panel mounts.
  - Also show the load error near Start instead of `() => {}`.

## R-5 (minor, PLAUSIBLE): with rotation, an abort during the prefetch throws away every cached table solve

- **Where:** `src/components/DrillRun.tsx` (`stopRun` → `ctl.abort()`); `src/lib/workerClient.ts:72-79` (an abort terminates the worker, and its cache is lost).
- **What's wrong:** AC 6 relies on "the same game repeats, so later spots are worker cache hits".
  - With rotation, the prefetch is usually a new solve for the next turn, and with ICM 8–9-max it can take seconds.
  - "Chia lại", "Áp dụng & chia lại" or "Huỷ" during that prefetch terminates the worker. All turns already solved (LRU 24) are lost, so the next rotation re-solves every seat.
  - With a fixed table this rarely matters, because the prefetch is a fast cache hit.
- **Fix:** not a blocker. Options:
  - For table mode, let the in-flight prefetch finish and drop its result instead of aborting it. It is the same game set, so the result is useful for the cache.
  - Or send a "cancel" message that the solver checks between iterations instead of terminating the worker.

## R-6 (minor, CONFIRMED by code): `spot.sat` is not validated

- **Where:**
  - `src/lib/drillReport.ts:328` (`isInt(s.sat)`)
  - `src/components/SessionReport.tsx:137` (`typeof r.spot?.sat === 'number'`)
  - `src/lib/drill.ts:798` (`readRecord` does not look at spot keys)
- **What's wrong:**
  - A tampered or corrupt local record with `sat: 0`, `-3` or `1e9` is accepted. The replay then sets `spot.sat`, and `ownAvg` turns the own-average unit on for any `sat !== undefined`, including 0.
  - The feedback and the session report print "0.0% ghế" or a huge number.
  - It cannot be used to attack anything: the text is escaped by React, and the DB caps the spot at 4,000 bytes.
- **Fix:**
  - Accept `sat` only when `isInt(sat) && sat >= 1 && sat < playersLeft`, in the same place that validates `table`.
  - Use the same check in SessionReport, e.g. through a `satOf(r)` helper in `drillReport.ts`.

## R-7 (minor, CONFIRMED latent): satellite bucket ranges invert outside A ≈ 4..61bb

- **Where:** `src/lib/drillSatellite.ts:50-53` (`satRange`), `:84-85` (the tiny shover).
- **What's wrong:**
  - `[max(MIN_BB, lo·A), min(80, hi·A)]` has lo > hi when A < 4 (short bucket, and tiny `MIN_BB..0.3·A` when A < 6.7) or when A > 61.5 (safe bucket: 1.3·A > 80).
  - `uniform(lo, hi)` then draws outside the range. Fuzz results:
    - A = 2–5 gives seats at 1.5bb (< MIN_BB).
    - A = 100 gives a hero at 103–126bb (> MAX_STACK_BB, which `gameFromSettings` rejects).
    - The "last try always passes" fallback is not guaranteed there.
  - It does not happen today, because A is always the bubble preset average (28bb, `withStage`): a fuzz at A = 7..60 over n ∈ {2,3,4,6,9} and every node type gave 0 failures. It would bite once B-59 or the settings' own average feed A.
- **Fix:** clamp after the draw (`Math.min(hi, Math.max(lo, …))` with `lo = min(lo, hi)`), or assert `7 ≤ A ≤ 60` in `satelliteSpot`.

## Note (design risk, by spec, no change requested): table mode is the default whenever per-seat stacks exist

- **Where:** `src/lib/drill.ts` `defaultDrillConfig`.
- **Risk:** a user who entered a deep table for Study (for example a hero at 45bb UTG, or any stack above 100bb) lands on the Trainer tab with "Bắt đầu drill" disabled by a plan error. The error explains why, so this follows the spec (AC 1).
- **Option:** if the product wants it, fall back to `'random'` when the default table plan has errors. This needs the lazy plan, so it can only happen after the chunk loads.

---

## Checked, no issue found

- **`drillTable.ts`:**
  - `turnSettings` modulo is correct.
  - The plan's open/call node rule matches the spec.
  - `consider()` records skipped shovers correctly.
- **`pushFoldSkip`:** matches spec AC 4. It equals `openShoveOk` when every stack is ≤ 20, as the existing test shows.
- **Table replay rebuild:**
  - Every node of all 6 rotation turns was checked on an 8-max PKO bubble table with mixed deep seats and bounties: record → JSON → `readRecord` → `replaySpot` gives the same `gameKey` (0 mismatches).
  - It also rebuilds on base settings that have no per-seat stacks, or a different `tableSize`, and `changed` stays false.
  - `buttonSeat = seats[n-3]` (HU `seats[0]`) is right.
  - The `replayCounts` fingerprint (`tourneyPrint(fs)`) agrees with `replaySpot`'s.
- **Record validation:**
  - `readTable` rejects a bad stage, an `avg` outside 1..1000, and `seats` that are not a permutation (no throw).
  - Stacks are now (0, 100] and bounties > 0.
  - `levelGroupOf` puts replay before table, and table before level.
  - The new keys are optional and only add a few bytes (well under the 4,000-byte DB check).
- **`drillSatellite.ts`:**
  - `satPlayersLeft` covers S+1..hi and handles a field of S+1.
  - Hero positions per bucket are correct.
  - The safe-bucket short-stack repair excludes the hero and the opener.
  - Seats behind a hero over 20bb are capped.
  - The last-try fallback passes `pushFoldNodeOk` at A = 28.
  - `generateDrillSpot` over field sizes 10–1,000 × table sizes 2/6/9 never threw.
- **`drillPremium.ts`:**
  - No PRNG draw at non-premium nodes, so the old dealing sequence is kept.
  - Level 1 is excluded.
  - `prem` reaches the record through `dealRng`'s fallback.
- **Bounded unit:**
  - `ownAvg` / `heroUnitAt` are used the same way in `scoreDecision`, `heroDiffBb` and `hardClasses`.
  - The cap is at the hero's stack.
  - `withSat` is applied on both the new-spot path and the replay path.
- **PKO `effectiveChoice`:**
  - Callers are `MultiPushFold` (memo, `update` merges onto the effective choice), `study.ts` `studyGames` / `bountyCompareAvailable` / `editChoice`, and `gameFromSettings` itself.
  - Drill paths always pass `stackSource: 'settings'`, so they are unaffected.
  - Switching to per-seat stacks turns PKO back on (`setSource` / `editChoice`).
- **`bountyMean` defaults:**
  - `gameFromSettings` uses `defaultBountyUnits(s)` only for missing seats.
  - The ICM prefill uses the same mean (shown to 3 significant digits, a cosmetic difference).
  - Random-drill and satellite spots set bounties explicitly or `pko: false`, so they are unchanged.
- **Worker cache:**
  - Table requests send `cache: true` and the LRU holds 24 entries, enough for a full 9-seat rotation (but see R-5).
  - `skipDegenerate` is passed only for table and satellite requests.
- **Satellite chunk failure:** `memoImport` resets after a failure, and `errorOf` maps a load failure to `LOAD_FAILED` text with retry.
- **Performance:** `planInfo` with rotation on 9 seats at ICM bubble takes 5–8 ms per draft change. That is acceptable.

## Mergeability with `origin/fix/backlog-bugs-1`

- **File overlap** (`git diff origin/main...origin/fix/backlog-bugs-1 --stat`): `docs/BACKLOG.md`, `qa/scripts/smoke.cjs`, `src/styles.css`.
- **Test merge** (`git merge-tree --write-tree origin/fix/backlog-bugs-1 HEAD`): the only conflict is a content conflict in `docs/BACKLOG.md`. `smoke.cjs` and `styles.css` merge automatically:
  - `styles.css`: the fix branch touches the header, `.eq-*` and `.nc-placeholder` rules; B-58 adds 3 `.dr-*` rules. They do not overlap.
  - `smoke.cjs`: the fix branch adds the phone-header check and the preflop footer text; B-58 adds the Bàn select checks and the B-61 Push/Fold checks. They are in different blocks, and neither relies on the other's UI.
- **Merged tree:** after extracting it to the scratchpad (with BACKLOG.md left conflicted), `npx tsc -p .` passed and `npx vitest run` passed: 56 files, 990 tests.
- **Not run on the merged tree:** the Playwright smoke and the bench budgets. Re-run `smoke.cjs` and `bench` (B-58 adds chunk budgets, and the fix branch changes `App.tsx` / `Auth.tsx` in the main chunk) after whichever PR merges second.
- **Resolve:** `docs/BACKLOG.md` by hand. Both branches rewrite the backlog sections.
