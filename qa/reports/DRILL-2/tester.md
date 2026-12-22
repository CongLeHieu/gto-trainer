# DRILL-2 tester report

Branch `claude/project-thread-oh2mth`, worktree `/home/user/wt-drill2`, HEAD `28dcc8d`. Change under test: `git diff origin/main...HEAD`.
Host: 4 cores, 16 GB (headless Chromium reports `deviceMemory` 16). The performance engineer's `bench/core.bench.ts` ran at the same time (load average 2.4–3.8), so absolute timings are noisy. Every latency comparison below is an interleaved A/B against an `origin/main` build served on port 4183.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` (incl. new tests) | pass |
| `npm test` before the new tests | pass (80 files, 1413 tests) |
| `npm test` with the new tests | **2 fail** (T-1, T-2: real bugs, left failing on purpose); 1426 pass |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass (155/155) |
| No new Worker / no terminate: Chia lại ×3 + Huỷ + Thử lại during the first solve, then Chia lại during the pre-solve, then Áp dụng & chia lại ×2 (Cấp 1, 2, 3, 4, Tự chọn bubble ICM 1,000 runners) | pass (main-thread Workers 1 → 1, 0 terminate at every level) |
| Every cancel answered within the 3 s grace (cancel → reply) | pass (max 1.5 s; some replies are `result`, not `cancelled`: see T-2) |
| Drill lại ×2 + Huỷ + Thử lại (resumes "Drill lại lỗi 1/6") + Chia lại | pass, no new Worker |
| Bàn của tôi, Xoay, 8-max ICM bubble, 1,000 runners, 1 s cadence: rotations 3 and 4 every hand ≤ 500 ms | pass (r3 p90 32 ms, r4 p90 39 ms; r1 p90 317 ms, r2 p90 966 ms with a 3.7 s first hand) |
| Chia lại after the rotations, first hand ≤ 500 ms | pass (54 / 72 / 55 ms) |
| Study default spot still `(cache)` after 45 random-stack drill hands + 3 Chia lại | pass, no new Worker |
| Push/Fold multi ICM: Giải, Huỷ ×2, Giải again | pass: Workers 1 → 1, cancels answered in 593 / 525 ms |
| Level state + local history: immediate reload (pagehide), page close, `visibilitychange` hidden, plain 1 s debounce | pass (4/4) |
| Sign-in key switch | not exercised in a browser: the local build has no Supabase env. Code review: every write is keyed by the key captured at `set` time, and `loadLevel` / `loadHistory` flush before reading the new key |
| 2-core emulation (bubble ICM, Chia lại / Huỷ): no new Worker, no helper | pass (no `icmWorker` seen) |
| `deviceMemory` 2 on 8 cores: at most 1 ICM helper | pass (1 helper alive at a time) |
| Chia lại / Huỷ → next hand latency vs origin/main | **regressed** (T-3) |
| ICM helpers kept across solves (no respawn before the 30 s idle) | **fail** (T-1) |
| No pageerror / console error in any run | pass |

## Findings (severity-ranked)

### T-1 (major): a cancelled ICM table keeps feeding the helper pool and gets every helper terminated
- **Where:** `src/lib/icmPool.ts:96-126` (the helper loops keep running after `Promise.all` rejects) and `src/lib/serial.ts:56-58` (the `finally` clears the request's cancel flag once its reply is posted).
- **What happens:**
  1. A cancel throws `CancelledError` in `ownLoop`, so `icmTable` rejects at once.
  2. The `2 × helpers` `helperLoop`s are still waiting on replies that are in flight.
  3. When those replies arrive, `isCancelled()` is false again. `cancellableQueue` has already posted `{ id, cancelled: true }` and dropped the id from `cancelled` (serial.ts:58).
  4. So the loops send the cancelled solve's remaining lists (`{ solve: A, lists }`).
- **Consequences:**
  - Before the next solve's setup, the helpers spend their time on the dead solve's lists. The next table's setup (`await Promise.all(hs.map(… lists: [] …))`, icmPool.ts:~84) waits behind them.
  - After the next solve's setup, each stale list is answered with "ICM helper: thiếu dữ liệu ICM của lời giải". The `catch` in `helperLoop` (icmPool.ts:103-107) then terminates the helper and evaluates the list inline on the solving thread, during the next solve. That solve runs with no helpers.
- **Unit repro (fails):** `tests/drill2-tester.test.ts` › "icmTable: a cancelled table stops feeding the helpers". It uses a fake helper Worker.
  - Steps: cancel table A after 30 ms, clear the flag as `cancellableQueue` does, then build table B.
  - Expected: `{ lateA: 0, terminated: 0 }`.
  - Actual: `{ lateA: 6, terminated: 3 }`. Table B then takes ≈ 11 s with 0 helpers.
- **Browser repro:** `node qa/scripts/drill2-tester-helpers.cjs http://localhost:4173/ 8` (Tự chọn, bubble, ICM, 8-max, Stack thực tế; Chia lại every 0.8 s after each hand). `page.on('worker')` shows:
  - 3 `icmWorker`s created at 4.7 s, all 3 closed at 8.8–9.3 s and recreated at 17.4 s, well before the 30 s idle release.
  - 4 cores: 2 helpers closed and respawned 4 times in 44 s.
  - `deviceMemory` 2: the single helper was closed and respawned twice.
- **Suggested direction (for the fixer):** use a per-table `dead` flag that the loops check, set when the table settles. Or have `icmTable` await its helper loops (`allSettled`) before rethrowing. Either way, do not rely on the request's cancel flag after the reply.

### T-2 (minor): cancel points (c) / (d) never see a cancel that arrives during synchronous work, so the reply is `result`, not `cancelled`
- **Where:** `src/lib/worker.ts:89` and `:93` (`check()` right after `icmTable` / `solveMultiPushFold` / `cachedSolve`, with no task yield in between).
- **What happens:** the `cancel` message is a task. It is only dispatched once the event loop is free, but `check()` runs in the same microtask chain as the synchronous CFR. So the check never sees a cancel that arrived during CFR, or during an inline (small or chipEV) ICM evaluation. The worker then builds every node report and posts a full `result`, which the client drops.
- **Spec:** Part A item 3 says "A solve that finishes after its cancel arrived … is stored in the cache … and then the reply is `cancelled`". The caching half holds.
- **Unit repro (fails):** `tests/drill2-tester.test.ts` › "worker.ts: a cancel that arrives during the synchronous solve". It loads the real `worker.ts` in Node, posts a 6-max chipEV `pushfoldMulti`, and queues a `cancel` as a task on the first progress message.
  - Expected: `{ id: 1, cancelled: true }`.
  - Actual: the full result.
  - The cache half passes: the second request comes back `cached: true`.
- **Browser evidence:** `node qa/scripts/drill2-tester-timeline.cjs http://localhost:4173/ 2 1003`.
  - Cấp 2, Chia lại during the pre-solve: request #3 gets `cancel` at +22 ms. Its first CFR progress comes at +114 ms (point c was missed too: an inline table), then `result #3` at +465 ms.
  - Request #6 gets `result` at +907 ms, 880 ms after its cancel.
- **Impact:**
  - Wasted report building on cancelled requests, which adds to T-3.
  - A multi-game `study` request does not stop between games after a cancel that arrives during CFR.
- **Suggested direction:** `await yieldToEvents()` before the cancel points in `multiSolve` (and between Study games).

### T-3 (major, performance): Chia lại / Huỷ → next hand is slower than on origin/main
- **Repro:** `SEEDED=1 node qa/scripts/drill2-tester-redeal-ab.cjs http://localhost:4173/ http://localhost:4183/ 6`. Builds are interleaved, and `Math.random` is seeded on the page, so both builds deal the same spots. Per context: Huỷ 300 ms into the first solve → Thử lại → hand, then 3 × (answer, Space, wait 300 ms, Chia lại → hand).

| Config | Measure | HEAD median / max (ms) | origin/main median / max (ms) |
|---|---|---|---|
| Cấp 2 | Chia lại during the pre-solve → hand (18 samples) | 4955 / 12079 | 3046 / 5703 |
| Cấp 2 | Huỷ → Thử lại → hand (6 samples) | 6666 | 4063 |
| U-9 bubble (Tự chọn, bubble, ICM, 8-max, random 5–20bb) | Chia lại → hand | 4596 / 7438 | 2784 / 6074 |
| U-9 bubble | Huỷ → Thử lại → hand | 4635 | 3581 |

- **Unseeded run:** the same direction (Cấp 2 redeal median 6632 vs 4192; bubble 4007 vs 2721).
- **Spec budget:** AC 4 / `app.drill.redeal.cancel` is ≤ 3,000 ms for the bubble config. HEAD's median here is ≈ 4.0–4.6 s under the shared load, against ≈ 2.7–2.8 s for origin/main on the same host.
- **Causes seen:**
  - The new urgent request waits for the cancelled solve's CFR. This is accepted in the spec (item 5).
  - T-2: reports are still built and the inline / small ICM tables are not cancelled.
  - T-1: helpers are killed and stale lists are evaluated on the solving thread.
- **Why the trade-off fails here:** for random spots, the warm-cache benefit is near zero, because a new spot is a new game. The fresh worker on origin/main reached its first CFR progress about as fast (≈ 0.6–1.5 s).
- **Recommendation:** re-measure after T-1 / T-2 are fixed. If it still misses the budget, consider terminating instead of cancelling when the in-flight request is a random-spot drill solve.
- Rotation, Study and Push/Fold, which are the cases the change targets, did improve (see Summary).

### Notes (no defect)
- **Rotation 2:** the first hand took 3.7 s and three more took 0.9–1.2 s. This is expected by spec: each game is solved in full once more.
- **Equal-stack drill games:** these are promoted to main on their second use (spec B.1). A long Tự chọn equal-stacks session with a wide bb range (≈ 16 games per stage) can therefore still push older Study solves out of the 24-entry main tier. origin/main stored every equal-stack drill solve in main, so this is no worse than before.
- **origin/main (for reference):** an abort there terminated the worker twice per Chia lại and re-posted the sibling aborted request (timeline log). HEAD has no such churn on the main thread.
- **Crash case not exercised:** a renderer crash inside the 1 s debounce window loses the pending write. That is by design, and the test does not run it.

## New tests
`tests/drill2-tester.test.ts`: 15 tests, 13 pass and 2 fail on purpose (T-1, T-2).
- **workerClient:**
  - two unanswered cancels plus one live request: one terminate, the live request re-posted once, and the second grace dropped;
  - a late `cancelled` / result from the old worker after a grace restart is ignored;
  - a coop abort after a failed eager spawn;
  - an abort after resolve is a no-op;
  - an error reply ends the grace.
- **cancellableQueue:** a cancel of a queued request does not touch the running request or the next one.
- **cachedSolve:**
  - a Study request on a game held only as a sub-game re-solves it from seat 0, and the next drill request is a hit;
  - a cancelled solve stores nothing, and the next one keeps the sub-game sizing;
  - a Push/Fold (no EVs) entry upgraded by a drill request stays in main through 200 drill games;
  - re-setting a key at capacity evicts nothing.
- **debouncedStore:**
  - several keys in one flush, each with its last value;
  - a write after a flush gets a new 1 s timer;
  - an empty flush writes nothing.
- **Failing on purpose:**
  - **T-2:** real `worker.ts` in Node, cancel during the synchronous solve → expects `cancelled`.
  - **T-1:** fake helper Workers, cancelled `icmTable` → expects no stale lists and no helper terminated.

## QA scripts added (`qa/scripts/`)
- `drill2-tester-explore.cjs`: phases `levels replay rotate study pfm persist cores`. It wraps `Worker` to count constructions, terminations, cancels and replies.
- `drill2-tester-redeal-ab.cjs`: interleaved HEAD / base A/B of Chia lại and Huỷ → hand (`SEEDED=1` for the same spots).
- `drill2-tester-timeline.cjs`: per-request timeline of posts, cancels, progress and replies around Chia lại.
- `drill2-tester-helpers.cjs`: ICM helper create / close events with emulated cores / `deviceMemory`.

Preview servers on 4173 / 4183 were stopped. The origin/main build in /tmp was removed.
