# T-8 reviewer

Scope: `git diff origin/main...HEAD` at cae1462. Read the diff and the engines it calls; two probes run with
`npx vite-node qa/scripts/t8-reviewer.ts` and `npx vite-node qa/scripts/t8-reviewer-pfd.ts`. Test suites and browser checks
not run (another agent). CONFIRMED (probe) = reproduced; CONFIRMED (code) = follows from the code path, not run.
No critical finding: 1 major, 7 minor.

## R-1 (major, CONFIRMED by probe) Push/fold leak drills mostly miss their own stack band
`src/lib/dailyPlan.ts:105` (`focusConfig`)
- Leaks are grouped by EFFECTIVE stack (`leaks.ts` pushfoldRow: `depthBucket(effectiveOf(rec))`), but the drill sets the HERO stack range (`minBb`/`maxBb`, `stacks: 'field'`).
- Share of drawn spots (first candidate, 400 per group, default settings, bubble / final table) that fall in the drilled group:

| Group | in band |
|---|---|
| call 7–10bb | 64% / 63% |
| call 10–15bb | 57% / 51% |
| call 15–20bb | 26% / 23% |
| open 15–20bb | 75% / 86% |
| other open groups, call ≤ 7bb | 89–100% |

- Satellite at the bubble stage: 16–37% in every group; satelliteSpot ignores the stack range altogether.
- Scenario: the plan says "Luyện điểm yếu — Gặp shove · 15–20bb", 12 hands. About 3 are in that group; the rest are other depths. The step still ends 12/12, and the leak keeps its old rows, so it stays in the next plans.
- Fix: carry the band into the drill and keep only spots / candidate nodes whose `effectiveStack` is in it (redraw, bounded attempts), also for the satellite scenario. Or, for satellites, choose a non-bubble stage. Add a test on the share in band.

## R-2 (minor, CONFIRMED by code) Plan state is not told about a user change outside the plan view
`src/components/planRun.ts:49` (`load`), `src/components/TrainerTab.tsx:44` (`PlanBar`), `src/components/preflopDrillRun.ts:112` (`loadUser`)
- `planStore.uid` changes only when TrainingPlan mounts. `playing` and `planBar` keep the old user's step, and `trainRows` filters answers by the old uid.
- Scenario A: start a step while the session is still being restored (uid ''), then the account arrives. The bar freezes at its count, since later answers are logged under the account. Earlier answers stay under '' in decisionLog; if the plan loads the account before they are saved, they are missing until a reload.
- Scenario B: user A signs out during a step. The bar still shows A's step, a skipped card is stored in A's skip map, and the preflop `active.focus` stays on, so the next user's hands are tagged `plan:` and do not count for the level.
- Same gap in `startStep` / `startReview`: after `await import(...)` nothing checks that the uid is unchanged (narrow window).
- Fix: run `load(uid)` / `closeBar()` from TrainerTab on a uid change, `quit()` a focus run in `loadUser` when the user changes, and recheck the uid after each await.

## R-3 (minor, CONFIRMED by code) `startReview` does not claim the push/fold session
`src/components/DrillTab.tsx:118`
- `startCustom` and `startNow` call `claimSession`; `startReview` does not. After "Thoát bài", `sessionDrill` still names the old drill.
- Scenario: play a T-9 drill with its own payouts, "Thoát bài", start a review step, go on with free hands. They join the custom drill's session; the current report (`ofReport = sessionDrill`) rebuilds and replays them on the custom drill's settings, so ICM grades can differ.
- Fix: `if (!store.get().active) claimSession();` at the start of `startReview`.

## R-4 (minor, CONFIRMED by probe) A preflop leak drill can have no spot, but the start reports success
`src/components/planRun.ts:163` (`startFocus`, preflop branch)
- Heads-up settings have no node for `vs3bet` or `vs4betJam` at 15–20bb; these exist at 6–9 seats.
- Scenario: leaks found at 9-max, settings changed to HU, "Luyện". The view switches to an error without "Thử lại", the bar stays 0/12 and the step cannot be finished that day. The push/fold branch returns false and shows the NOTHING message.
- Fix: return false when `preflopGameErrors` has errors or `pfdUnits(...)` is empty; use the same test when the plan is built.

## R-5 (minor, CONFIRMED by probe) One bad date hides the whole weekly table of a drill
`src/lib/leaks.ts:234` (`wholeWeeksFrom`)
- `Math.min` over `dayOf` gives NaN when one row has an unparsable `created_at` (readRecord / readPfdDecision only check that it is a string). `monday(r) >= NaN` is false for every row. Probe: 500 rows with one bad date give 0 weeks; without it, 3.
- Only reachable signed out with a full 500-row, damaged localStorage; the DB column is a timestamp.
- Fix: drop NaN days before the minimum.

## R-6 (minor, CONFIRMED by code) A failed chunk load leaves the step marked as playing
`src/components/planRun.ts:208` (`startStep`)
- `playing` is set before the dynamic imports. If one rejects (offline, redeploy), the error is shown but `closeBar()` is not called, so the next answer in any drill opens the bar of a step that never started.
- Related: if DrillTab loads but DrillRun fails in `startReview`, "Thử lại" calls `start(..., 'resume')` with no replay run: free hands are dealt under the "Ôn … tay" bar. "Drill lại" has the same older limit.
- Fix: try/catch that closes the bar and rethrows; keep the groups for the retry.

## R-7 (minor, PLAUSIBLE) Midnight with the page left visible
`src/components/TrainingPlan.tsx:22` (`useToday`), `src/components/planRun.ts` (`playing.day`)
- The day is refreshed only on `visibilitychange`. With the plan on screen across midnight, a click starts yesterday's step; its answers have today's date and count 0. A step in progress freezes the same way.
- Fix: compare with `dayOf(new Date())` on click and refresh the plan first.

## R-8 (minor, PLAUSIBLE) Deep tables counted as "15–20bb"
`src/lib/leaks.ts:61` (`pushfoldRow`), `DEPTH_BUCKETS`
- The last bucket has no upper limit, and "Bàn của tôi", custom and satellite records may hold stacks above 20bb. A 35bb effective decision then feeds the "15–20bb" leak, and the drill caps the hero at 20bb.
- Fix: leave decisions above 20bb effective out of the leak profile (they can stay in the review cards).

## Checked, no finding
- Card identity: 19,200 generated push/fold spots (default event, PKO, satellite) rebuilt by `replaySpot`: none failed, every card key unchanged. Preflop by reading: table size, ante, open, stack, node and model are kept.
- `rowKey`: session + node + hand + seats + action + ms. Old rows without `ms` could collide inside one session; negligible.
- `preflopDrillRun`: `runLevel`, `quit`, `start`, `startReplay` guard stale work through `gen` / `turn` / `waiting`; `startReplay` before the view mounts is safe (`loadUser` runs in a layout effect).
- Account loads in flight are dropped on a user change by the uid check in `load`.
- Local-day and Monday maths (no DST drift). `readPlan` and `readSkips` validate their input.
- `.or('grade.in.(mistake,blunder),spot->>replay.eq.true')` is a constant filter with valid PostgREST syntax by reading; not run against a server.
- Security: no schema change, reads go through the existing own-rows RLS, no HTML injection, no secret in the diff.
- No duplication big enough to be worth a change.
