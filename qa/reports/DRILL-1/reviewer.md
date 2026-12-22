# DRILL-1 reviewer report

Scope: `git diff origin/main...HEAD` on `claude/project-thread-oh2mth` (worktree `/home/user/wt-drill`). I focused on the ICM helper pool
(`icmPool.ts`, `icmWorker.ts`, `worker.ts`, `compute.ts`), the `icm.ts` layer reuse, the sub-game solve and the worker cache
(`fromSeat`), the DrillRun hand buffer, the DrillTab level lock, `drillField.ts`, and `supabase/schema.sql`.

What I checked and ran:
- `npx tsc -p .` is clean.
- `npx vitest run tests/drill1-*.test.ts`: 49/49 pass. This includes "pool table = inline solve" and "sub-game = full solve for the covered openers".
- `qa/scripts/schema-rls-check.sh` against a local Postgres 16, run as `postgres`. It passes: the schema applies 3 times, including over a pre-`mid` stage
  check; RLS still isolates users; `mid` is accepted and `late` rejected; the trim cuts A to 5,000 rows and leaves B alone;
  `has_function_privilege` on the trim function is false for authenticated and for anon; inserts as `authenticated` still fire the trigger.
- New script: `qa/scripts/drill1-interleave.mjs`. It reproduces the request interleaving behind R-1.

No critical issues. The schema change is sound (details at the end).

---

## R-1 (major, perf, the package's main goal): concurrent drill jobs now run interleaved in the worker, so the hand the user waits for arrives later. Mechanism CONFIRMED, size of the impact PLAUSIBLE

- `src/lib/icmPool.ts:69` (`await ... h.ready`) and `:96-103` (`ownLoop` → `yieldToEvents`), `src/lib/worker.ts:88`
- `src/components/DrillRun.tsx:263` (`const job: Job = { hands: 1 }`) and `:284` (`prefetch` loop)

**What's wrong.** Before this branch, `multiSolve` had no `await` that gave up the event loop (resolved imports run as microtasks), so the worker
handled one solve at a time, in order. `icmPoolTable` now yields to the event loop for the whole ICM payoff phase (about 90% of an ICM solve).
While it yields, the worker's `onmessage` picks up the next queued request. That request either starts its own pool phase, which shares the
helpers and the worker's own share, or, if it is small, chipEV or a Study/Push-Fold solve, runs `solveMultiPushFold` synchronously and holds up the first
job's helper refills.

The hand buffer makes two jobs in flight the normal case. `spawn()` creates each job with `hands: 1` and only learns `handsPerSolve` = 3 after
`await fieldChunk()`, which is a later tick. So the `while` loop in `prefetch()` starts a second job at once whenever `queued ≤ 1`.
Examples: after the urgent first job returns 1–2 hands (common at Cấp 1 BTN/SB sub-games), or each time the queue drops to 1. Both
requests are posted together.

**Reproduction.** `node qa/scripts/drill1-interleave.mjs` simulates the worker with worker_threads and the same `yieldToEvents`. It prints
`start job1, start job2, job1 list 0, job2 list 0, …, end job1, job2 list 4, end job2`. Job 1's pool phase is stretched by job 2's lists.

**Failure scenario.** A 1,000-runner bubble with a 1 s answer cadence. The queue is down to 1 hand, so jobs A and B (both ICM, about 4 s of payoffs on
one thread) start together. Before, A was ready at about T and B at about 2T. Now both are ready at about 2T. When the user presses Tiếp at T + ε,
they wait about another T. This is the U-9 symptom the package is meant to fix. The comment on `prefetch()` says "the job then gets the
worker to itself", but that stops being true once a second job is already in flight. `urgent` is also never applied to jobs already sent.

**Suggested fix (either, or both).**
1. In `worker.ts`, handle solve requests (`pushfoldMulti`, `study`, `drill`, `preflop`) through a FIFO promise chain. Keep `equity` and `icm` direct if you want.
   This restores the old one-at-a-time behaviour, and the pool still parallelises inside each solve.
2. In DrillRun, set a job's initial `hands` to the mode the config will produce (`handsPerSolve(drillMode(levelSpotConfig/cfg))`) instead of 1.
   Then a single ICM job fills the buffer and a second one is not started at the same moment.

Add a bench case: two back-to-back `drill` requests, measuring the time until the first one's result.

## R-2 (minor, perf): a drill sub-game solve replaces a fuller cached solve under the same key

- `src/lib/worker.ts:81` and `:91`

The cache has one entry per `gameKey` (no `fromSeat` in the key). Say the Push/Fold tab has cached a full solve without EVs. A drill request for the same game with
`cache: true` (equal stacks or "Bàn của tôi") misses, because it needs `evs`. It solves from `fromSeat > 0` and `multiSolved.set` overwrites the full
entry. The next Push/Fold or Study request for that game (it needs `fromSeat 0`) misses and solves the whole game again.

Table mode without rotation is affected too: `plan.fromSeat` follows the shuffled candidates, so the entry is re-solved each time a request needs a lower opener
(at most n−2 times, because `fromSeat` only goes down). Results stay correct; the cost is extra solves of several seconds.

Fix: keep the cached entry when the new result has a higher `fromSeat` and the old one already covers it, or put `fromSeat` in the key
(`${key}|${fromSeat}`) and look up the lowest `fromSeat` that is ≤ the request's. PLAUSIBLE (found by reading the code; the logic is direct).

## R-3 (minor, perf/UX): after a level change, hands that no longer fit still count as buffered, so no hands for the new level are prepared

- `src/components/DrillRun.tsx:284` (`needsPrefetch(queue.length, …)`) and `:294-302` (`fits` runs only in `showNext`)

Hands from the old level are only removed when one is shown. Until then, `queue.length` counts them, so `needsPrefetch` reports a full buffer and no
job for the new level starts. Scenario: at Cấp 2 with 2 call hands queued, the user is demoted to Cấp 1 (open only). On Tiếp, `showNext` drops both,
`waitForHand` starts a cold, urgent solve, and the user waits the full solve time (several seconds on ICM).

Fix: subscribe to `levelStore` level changes inside DrillRun, or filter in `prefetch()`: `queue = fits(queue)` before `needsPrefetch`. PLAUSIBLE.

## R-4 (minor, robustness/UX): one failed background job stops all prefetching until the error is shown

- `src/components/DrillRun.tsx:277` (`failed ??= e`) and `:284` (`!failed` in `prefetch`)

A single transient failure, for example a helper or worker crash that the client reports as an error, sets `failed`. From then on `prefetch()` does
nothing. The queued hands drain without a refill, and when they run out the user gets the old error ("Thử lại") instead of the next hand. The error was
for a job that later work could have replaced. Old behaviour: one failed prefetch was reported on the next Tiếp too, so this keeps that behaviour but now
also starves the buffer for the rest of the queue.

Option: retry once in the background (`spawn()`) before latching `failed`, or only latch `failed` for non-retryable errors (`DrillSetupError`). PLAUSIBLE.

## R-5 (minor, robustness): parallel helpers multiply peak ICM memory, and 32 MB stays allocated in each thread

- `src/lib/icmPool.ts:30` (`icmPoolSize`), `src/lib/icm.ts:300-301` and `:407-409`

Each evaluation allocates DP layers of up to `nNext × 2^t` doubles (bounded by `SOLVER_STATE_BUDGET` = 4M states, so about 32 MB per layer).
With 3 helpers plus the solving worker, about 4 of these run at once, so peak use is roughly 4× the inline case. `layers` also keeps up to 2 × 16 MB per thread after each
evaluation: forever in the interactive worker, and for 30 s in the helpers.

On a 4-core phone, which gets 2 helpers, that is an extra 100–200 MB at peak. An out-of-memory error in a helper is handled (its list is computed inline). An out-of-memory error in the
interactive worker restarts it and drops the caches. Consider capping the helpers at 1 when `navigator.deviceMemory ≤ 4` (send it with
`cores`). PLAUSIBLE (not measured on a device).

## R-6 (info, latent): reports from a sub-game solve carry a `reach` that is not the equilibrium value

- `src/lib/pushfoldMulti.ts:385-395`; consumer: `src/lib/study.ts:432` (`reach: res.reach[k] * pNode`)

With `fromSeat > 0`, the seats before it are forced to fold, so `res.reach[k]` is too high for every k ≥ fromSeat. Drill does not read
`report.reach` today; only StudyTab shows it, and Study requests always ask for `fromSeat 0`. `rare` uses `nodeReach` (folded to the opener), which is
correct. No user-visible effect. A comment on `StudyReport.reach`, or setting it to NaN for sub-game reports, would stop a future consumer
from showing the wrong number. PLAUSIBLE.

---

## Checked and found sound (no finding)

- **Schema idempotency:** the drop is guarded by `pg_get_constraintdef … not like '%''mid''%'` and the constraint is re-added by the existing loop. Running it 3 times
  succeeds, including over a stage check from before `mid` (CONFIRMED with the RLS script).
- **`drill_decisions_trim`:** it is **security invoker** (correct; definer would bypass RLS). It has `set search_path = ''` and every name is qualified.
  EXECUTE is revoked from public, anon and authenticated, and the trigger still fires for `authenticated` inserts, because Postgres does not check EXECUTE when a trigger fires (CONFIRMED). It cannot be
  called through `/rest/v1/rpc` (it returns `trigger`, and has no grant). It only deletes `new.user_id` rows, under the `own drill decisions` policy. `with check` has already
  made sure `new.user_id = auth.uid()`, so one user cannot trim another's rows (CONFIRMED: B's 10 rows were untouched).
  The trigger depends on `id`, which is `generated always`, so a client cannot steer `id % 50`. A client can set `created_at` (insert is granted on all columns).
  A user who back-dates their own rows can only cause their own rows to be trimmed. That is acceptable.
- **Grants:** they are unchanged (select, insert, delete for authenticated; nothing for anon). The trim needs the delete grant, which exists.
- **Pool correctness:** the table is keyed by `stackKey` of the same sorted lists `icmUtilities` builds. A missing key falls back to an inline evaluation
  (`newIcmCtx` copies the table into the cache). The budget is the full game's `icmBudget`, so values are identical (tested).
  `next++` is shared safely between loops because JS runs on one thread. On a helper crash, every in-flight request rejects (`failAll`), each one is computed inline,
  and the helper is dropped from every concurrent call (`helpers.includes`). A helper that cannot start resolves `ready` (caught) and then fails over to inline.
  Abort terminates the interactive worker, and with it its nested helpers. Without nested `Worker` support (older Safari), the pool falls back to inline.
- **`icm.ts` layer reuse:** `cur` is zeroed over `[0, size)` and `next` over `[0, need)` before use. The two layers are always distinct arrays. `dp` is
  synchronous, so the module-level buffer cannot be entered twice at once.
- **Sub-game cache rule:** `hit.res.fromSeat <= need.fromSeat` stops a sub-game solve from answering Study or Push/Fold (which need `fromSeat 0`). `exploitabilityBySeat` of
  the fixed seats is 0, so the looser-target reuse only applies when the request needs seats the cached solve covers.
- **`fieldDraw`:** a call node passes `pushFoldNodeOk` on the first try (the shover is redrawn ≤ 20bb). An open at the BTN always passes. The loop is bounded (51 tries).
- **DrillTab level lock:** the controlled `<select value="">` has a matching option only while locked, and `level!` is only reached when
  `locked`. I found no hook-dependency or stale-closure issues in the diff.
