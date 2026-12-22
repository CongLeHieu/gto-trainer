# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

_DRILL-2 is in progress (branch `claude/project-thread-oh2mth`, worktree `/home/user/wt-drill2`). DRILL-1 shipped in PR #42; its spec is in git history._

### Package DRILL-2: worker lifecycle + drill tidy (B-25, rest of B-32, B-24 modulepreload, DRILL-1 QA leftovers)

**Why now.** DRILL-1 made the drill fast while the user answers, but every Huỷ, Chia lại, Áp dụng & chia lại or Drill lại
still terminates the interactive worker (`workerClient.ts` `abort` → `stop()`). That throws away every cache, the
equity-matrix chunk and the ICM helpers:
- **B-58 R-5 / tester DRILL-1.** "Bàn của tôi" with Xoay button (8-max ICM) waits 2–8.8 s per position. After any
  restart, every button position is solved again.
- **Study.** A Study or Push/Fold solve made before a drill restart is lost too.
- **B-25.** The worker decides what to cache from a caller flag (`cache: cfg.stacks === 'equal'`, `ReplayItem.cache`).
  That rule is wrong for field tables and spread across DrillRun, drillReport.ts and worker.ts.

The rest is the deferred tidy work from B-32 / B-24 and small worker items from the DRILL-1 QA round.

**Scope decision (PM).** Of the "DRILL-2 additions deferred from the DRILL-1 QA round" (in the DRILL-1 spec, git history; fixer list in qa/reports/DRILL-1/fixer.md):
- **In this package:** the worker and bench items R-5, R-6, F-2, F-6 and F-8.
- **Moved to a later package:** the poker-realism items P-4…P-7 (new IDs B-87…B-90), because they need the
  poker-critic and a different reviewer focus.
- **Moved to its own item:** F-3 (B-91), because it needs a real 8-core device.

Of the /simplify skips in `qa/reports/DRILL-1/skills.md`, only those this package touches anyway are taken: the shared
`MessageChannel` yield, a shared idle-timer helper and second-worker idle release. The others stay skipped. They do not
pay for themselves, or they would change behaviour.

| Part | Items | Priority |
|---|---|---|
| **A. Cooperative cancel** | B-25 cancel, B-58 R-5, shared yield helper | **Must-have** |
| **B. Cache admission + one solve path** | B-25 cache policy + merged branches, R-6 | **Must-have** |
| C. Helpers | R-5 (`deviceMemory` cap), F-6 (send the ICM base once), second-worker idle release | Should-have (R-5 is a must; F-6 and idle release go if the PR runs over) |
| D. Tidy | B-32 debounced writes, B-24 modulepreload, B-32 running aggregates, B-32 replay queue | Debounced writes + modulepreload: should-have. Aggregates and replay queue: **cut first** |
| E. Bench | F-2 (rename / real-thread variant), F-8 (5 contexts), new cancel / rotation cases | **Must-have** (it measures A and B) |

Build A → B → C → D as separate commits; each must pass `npx tsc -p .`, `npm run typecheck:tests`, `npm test` and smoke
on its own. Over the size cap (≈ 600 changed lines incl. tests), drop in this order: replay queue, running aggregates, F-6,
second-worker idle release. Record what was dropped in the PR body and leave it in B-32 / Open.

#### User story
As a player drilling my own final table, I want to press Chia lại, change a setting or cancel without the app forgetting
every position it already solved. A position I have seen should come back at once. As a Study user, I do not want a drill
restart to throw away the spot I just solved.

---

### Part A: cooperative cancel (B-25, fixes B-58 R-5)

#### Decided behaviour
1. **Client (`src/lib/workerClient.ts`).**
   - **Option.** `RequestOptions` gains `coop?: boolean`.
   - **Abort with `coop`.** The client posts `{ kind: 'cancel', target: id }` to the same worker and **rejects the promise
     at once** with `signal.reason`, as today. The worker is kept. The pending entry stays, marked `cancelled`, so a late
     `result` / `error` / `progress` for it is dropped.
   - **Grace timer.** A `CANCEL_GRACE_MS = 3000` timer starts at the abort. It is cleared by any reply for that id
     (`{ id, cancelled: true }`, a result or an error).
   - **Grace expired.** Today's abort path runs: `stop()`, then the other pending requests are sent again to a fresh
     worker. Export the constant for tests.
   - **Without `coop`.** Unchanged (terminate). `chartPool.ts` and the ICM helpers do not pass it.
   - **Crash and `terminate()`.** They still fail every pending request, including the cancelled ones whose promises
     already rejected (no double reject: they are skipped).
2. **compute.ts.**
   - `compute` and `computeSecond` pass `coop: true` for `kind` `study`, `drill` and `pushfoldMulti`.
   - Every other kind keeps terminate. That includes `preflop` (its on-demand cancel stays P3-1a F-4) and `equity` /
     `pushfold` / `icm`, which are short or synchronous.
   - Fix the doc comment of `compute` ("the worker is restarted…").
3. **Worker (`src/lib/worker.ts`).**
   - **The cancel message.** `self.onmessage` handles `{ kind: 'cancel', target }` **outside** `solveQueue`, so it is
     seen while a solve waits on the pool. It adds `target` to `cancelled: Set<number>` only while `target` is live:
     queued or running (`live: Set<number>`, added on receipt, removed when the reply is posted). So the set cannot leak.
   - **Cancel points.** A `CancelledError` (`name: 'CancelledError'`) is thrown at each of these points:
     - (a) when the queued task starts, so a cancelled pre-solve waiting in `solveQueue` never runs;
     - (b) between ICM list evaluations, in both the pool loop and the new inline async loop (item 4);
     - (c) after the table is built, before CFR starts;
     - (d) after the solve, before the node reports.

     The `handle` catch posts `{ id, cancelled: true }` for it and no `error`.
   - **A solve that finishes after its cancel arrived.** It is still **stored in the cache** (by the Part B policy), and
     then the reply is `cancelled`. This is the "let the in-flight solve finish, keep it for the cache" option of B-58
     R-5. It costs nothing extra, because CFR cannot be interrupted.
4. **Inline ICM tables become cancellable (`src/lib/icmPool.ts`).** Today, with 0 helpers (2-core devices, the second
   worker) or with no helper able to start, the payoffs are computed synchronously inside `solveMultiPushFold`.
   - **New rule.** When the game's estimated states are ≥ `POOL_MIN_STATES`, `icmPoolTable` always builds the table in
     the worker's own loop, with no helpers when there are none. This makes it cancellable on every device.
   - **Rename.** `icmPoolTable` becomes `icmTable(g, cores, fromSeat, isCancelled)`, which may return null (small or
     chipEV games). `isCancelled` is checked before every list.
   - **Yield cadence.** The own loop yields between lists only when ≥ 50 ms have passed since the last yield, so the
     inline path is not slowed by a `MessageChannel` round trip per list.
   - **Unchanged.** The values come from `icmPartEquity` with the full game's `icmBudget`, so solves stay bit-identical
     (extend the existing deep-equal test to the 0-helper path).
   - **Shared helper.** Move `yieldToEvents` to `src/lib/serial.ts`, exported, as the shared `MessageChannel` yield
     (/simplify skip).
5. **What a cancel still costs.**
   - CFR after the table (from ≈ 10% of an ICM solve up to ≈ 1–3 s for field tables with deep seats) and chipEV solves
     run to the end.
   - A new request queued behind them waits at most that long. If that is longer than `CANCEL_GRACE_MS`, the old
     terminate path takes over.
   - This is a deliberate trade-off: a fresh worker today costs the matrix chunk reload plus all the caches.
   - A `SharedArrayBuffer` flag checked inside CFR needs COOP / COEP headers. That is out of scope (see "Needs a user
     decision").
6. **DrillRun / DrillTab.**
   - **No code change in `stopRun` / `newGen`.** `ctl.abort()` now cancels cooperatively through compute.ts.
   - **Comments.** Update the header comment of DrillRun.tsx (lines 10–12: "an abort restarts the shared worker and loses
     the Study caches") and the comment at worker.ts:40.
   - **Leaving the view.** It still aborts nothing.

#### Acceptance criteria (Part A)
1. **No new Worker on restart.** Huỷ, Chia lại, Áp dụng & chia lại and Drill lại pressed during a running solve or
   pre-solve construct **no new `Worker`** on the page.
   - Count `new Worker` calls with a Playwright `addInitScript` wrapper around `window.Worker`.
   - The count after the first hand equals the count after 3 Chia lại presses plus 1 Huỷ / Tiếp.
   - Check this on the default Cấp 1 and on Tự chọn, Bubble, ICM, 1,000 runners.
2. **Grace fallback.** In a unit test with a fake `Worker` that never answers `cancel`, the client terminates the worker
   and re-posts the other pending requests after `CANCEL_GRACE_MS` (vitest fake timers). With a fake worker that acks, it
   never terminates.
3. **Queued requests are skipped.** A cancelled request still waiting in `solveQueue` posts `{ id, cancelled: true }`
   without calling the solver. Unit test: worker-side handler with a stub solver and a call counter.
4. **Cancel latency.** Chia lại pressed while a Tự chọn bubble ICM pre-solve is in its table phase shows the next hand
   **within 10% of origin/main measured interleaved** (same run, same host), **and with 0 new Workers**
   (`app.worker.constructs.redeal`).
   - New bench id `app.drill.redeal.cancel`: median of 5 contexts.
   - Record the origin/main value in the same run (`app.drill.redeal.cancel.base`, `BENCH_COMPARE_DIST`).
   - Restated after QA DRILL-2 (perf F-6): the former absolute ≤ 3,000 ms is host-bound (the wait is the new random
     spot's cold solve; origin/main measured 3,127 ms in the same run), so it stays only as the host reference in
     bench/budgets.json.
5. **2-core devices.** With `navigator.hardwareConcurrency = 2`:
   - a Huỷ during the first Cấp 1 solve creates no new Worker;
   - Tiếp then shows a hand;
   - no helper worker is created (DRILL-1 AC 9 still holds).

---

### Part B: cache admission + one solve path (B-25, R-6)

#### Decided behaviour
1. **Admission policy, a new pure module `src/lib/solveCache.ts`.**
   - **API.** `solveCache<V>({ main: 24, probation: 16 })` with `get(key)`, `set(key, v, tier)` and `has(key)`. It is
     imported statically by worker.ts. Keep it small: the `bundle.worker.js` budget has ≈ 0.2 KB raw left; a re-base
     needs a written reason.
   - **Tiers.**
     - `tier: 'main'`: `study` and `pushfoldMulti` solves.
     - `tier: 'probation'`: `drill` solves.
   - **Promotion.** A `get` hit in probation **promotes** the entry to main. Repeated drill games (rotation, equal stacks,
     a replayed game, a Study spot opened from the drill) promote on their second use. Random field spots never touch
     main, so they never evict Study / Push/Fold solves.
   - **Why probation is 16.** It must hold a full 9-max rotation (9 positions) plus the pre-solves in flight. A probation
     of 8 would evict a 9-max rotation's first position before its second visit.
2. **Remove the caller `cache` flag.**
   - Drop it from the `drill` request (`WorkerRequest`), from `SolveNeed`, from `ReplayItem` (drillReport.ts:209–213,
     :344) and from DrillRun (`prepare`, `prepareTable`, `produce`).
   - `cachedSolveFrom(need, cached, store)` loses `store`, because every solve is now stored in some tier.
   - Update tests/ta-simplify.test.ts:103 ("replay cache flag (C)"): it now asserts that `replaySpot` has no `cache`
     field. Do not keep a dead test.
3. **Known games are solved in full.** A `drill` solve of a key already held in either tier whose entry does not cover
   the need (`fromSeat` too high) is solved from `fromSeat 0` and stored, which promotes it.
   - Then the second time a game is solved, the entry covers every later request. Without this rule, a rotation whose
     shuffled candidates need a different opener each time keeps re-solving (DRILL-1 reviewer R-2 fixed the eviction,
     not the repetition).
   - The first solve of a game keeps the DRILL-1 sub-game sizing, so first hands stay fast.
   - Exception (QA DRILL-2 F-1, fixer): an `urgent` drill request (the user waits for this hand) is served from a
     covering sub-game entry (its `fromSeat` ≤ the request's); the next non-urgent request on that game solves it in
     full. Serving covering entries for every request would break AC 2 (a game served in rotation 2 by its sub-game
     can need an earlier opener in rotation 3), so pre-solves and table requests keep the full solve. Decided (option c): Drill lại replay requests send `reuse`,
     which the worker maps to the same cache rule as `urgent` without sizing the solve for one node (perf F-1 worst
     replay wait 11.6 s came from a forced full solve).
4. **One solve path (`src/lib/study.ts`, worker.ts).**
   - The `study` and `drill` branches of `handle` become one branch over a shared `reportsFor(m, game, nodes, pick,
     solve)` helper in study.ts. `studyReports` and `drillReports` become thin wrappers around it, or are replaced.
   - The `pushfoldMulti` branch stays separate, because it returns the raw result without the EVs.
   - Each branch passes its tier to `multiSolve`.
5. **R-6, sub-game reach.** A report from a solve with `fromSeat > 0` gets `reach: NaN`, and the doc comment on
   `StudyReport.reach` says so.
   - The drill does not read `reach`. Study always solves from 0, so nothing visible changes.
   - `rare` keeps using `nodeReach`.

#### Acceptance criteria (Part B)
1. **Rotation is served from the cache.** Bàn của tôi, Xoay button, 8-max, ICM, settings stage bubble, 1,000 runners.
   Answer at a 1 s cadence.
   - In the **third** rotation and later, every hand is shown ≤ 500 ms after Space.
   - After two full rotations, **Chia lại** shows its first hand ≤ 500 ms.
   - Bench ids: `app.drill.table.rotate.p90` (rotation 3) and `app.drill.table.rotate.redeal` (median of 3), both with a
     500 ms budget. Record rotation 1 and 2 as info.
   - **Why the third rotation.** The first rotation is cold. In the second, each position is solved at most once more
     (item 3).
2. **Solve counts.** Unit test on `multiSolve` with a stub solver: 8 games × 3 rotations with shuffled candidates gives
   ≤ 16 solves, and 0 in rotation 3.
3. **Study keeps its solves.**
   - Unit: 24 `study` entries, then 200 distinct `drill` solves: all 24 still hit.
   - Browser: solve a Study spot, run the drill and press Chia lại twice, return to Study. The same spot shows
     `(cache)` in the timing line (StudyTab.tsx:302).
4. **No caller flag.** No `cache` field remains in `WorkerRequest`, `ReplayItem` or DrillRun (grep in a test, like the
   schema scan tests).
5. **Bit-identical output.** Reports of a drill request are deep-equal before and after the merge of the branches (fixed
   seed, ICM PKO bubble 8-max, `fromSeat` 0 and > 0). The only exception is `reach`, which is NaN for `fromSeat > 0`.

---

### Part C: ICM helpers (R-5, F-6, idle release)
1. **R-5, memory cap.**
   - compute.ts sends `mem: navigator.deviceMemory` (undefined where unsupported) next to `cores`.
   - `icmPoolSize(cores, mem)` caps the helpers at 1 when `mem ≤ 4`. Unit test.
   - The kept DP layers (F-7) stay as they are. Record the decision in the icmPool header.
2. **F-6, send the ICM base once.** Each helper gets `{ payouts, field, budget }` once per solve, as a `setup` message
   with a solve id. Then it gets only `lists`. `icmWorker.ts` keeps the last setup.
   - **Measure:** the bytes cloned per solve for a 100k field drop from ≈ 16–21 MB to ≤ 1 MB. Record it in
     performance.md.
   - The values are unchanged (the deep-equal test from Part A).
3. **Second-worker idle release (/simplify skip).**
   - `computeSecond`'s worker (satellite `dualSolver`) is terminated after 60 s with no request. The next request starts
     it again.
   - Share one `idleTimer(ms, onIdle)` helper between chartPool.ts, icmPool.ts and compute.ts. This is the "shared
     idle-pool helper" /simplify skip, done only if it removes code.

### Part D: tidy (B-32 rest, B-24 modulepreload)
1. **Debounced localStorage (should-have).**
   - **Writes.** `setLevelState` and `appendLocal` (DrillTab.tsx:135–163) update the stores at once. They write
     `browserStore` at most once per second per key.
   - **Flush.** Pending writes are flushed on `pagehide`, on `visibilitychange` to hidden, and before `loadLevel` /
     `loadHistory` switch keys (sign in / out), so a write never lands under the wrong user.
   - **Where.** Put the helper in a small `src/lib/debouncedStore.ts`, tested with fake timers:
     - 10 writes in 1 s make 1 `setItem`;
     - a flush writes at once;
     - a key switch flushes the old key first.
2. **modulepreload for the drill chunk (B-24, perf B-6 F-5; should-have).**
   - A small plugin in vite.config.ts (`transformIndexHtml` with the bundle in `ctx`) injects `<link rel="modulepreload">`
     for the DrillTab chunk and its static imports. It does not preload DrillRun, which DrillTab already prefetches on
     mount.
   - **Pass:**
     - `dist/index.html` has the links;
     - `app.firstLoad.tti` and `app.tab.Trainer.tti` do not regress by more than 10% (A/B against origin/main,
       interleaved);
     - the bench records whether the DrillTab chunk is requested before the React root mounts (`app.firstLoad.drillPreloaded`,
       info);
     - `bundle.index.js` is unchanged.
   - If it does not help TTI, ship nothing and close the B-24 rest as measured.
3. **Running aggregates (B-32; cut first).**
   - Split `drillStats` into `emptyStats()`, `addStats(acc, row)` and the derived fields, so that
     `drillStats(rows) === statsOf(rows.reduce(addStats, emptyStats()))`.
   - The store keeps `sessionAcc`, updated in `answerSpot` and reset by `newSession`. `SessionPanel` reads it.
   - Test: it is deep-equal to `drillStats(rows)` on 1,000 random rows.
4. **Replay queue (B-32; cut first).**
   - A FIFO of groups plus the `left` set replaces `ReplayRun.at`. 'resume' re-queues the unfinished groups in order.
   - The existing T-A replay tests pass unchanged.

### Part E: bench (must-have)
1. **F-2.**
   - Rename `drill.payoffs.split3.max` to `drill.payoffs.pull3.model.max`, with the same budget. The old id is listed as
     renamed in the `_doc`.
   - Add `drill.payoffs.pull3.threads.max`, which uses real `worker_threads` like qa/scripts/drill1-perf-pool.mts, on the
     same seeds. Its budget is 1.15× the measured value.
   - Add `drill.payoffs.subgame.typical`, the payoff table of a typical drill sub-game (BTN-designated, 8-max bubble
     field), informational.
2. **F-8.** `app.drill.firstSpot.bubble` and the satellite 1 s case use 5 fresh contexts instead of 3, and report the
   median and p90 of the samples. No seed hook.
3. **New ids** (`_doc_drill2` paragraph in bench/budgets.json):
   - `app.drill.redeal.cancel` (≤ 3,000 ms);
   - `app.drill.table.rotate.p90` (≤ 500 ms);
   - `app.drill.table.rotate.redeal` (≤ 500 ms);
   - `app.worker.constructs.redeal` (= main-thread Worker constructions across 3 Chia lại + 1 Huỷ; budget 0 new).
4. **No regression.** All DRILL-1 ids keep their budgets:
   - `app.drill.next.icm.1s.p90` / `.max`, `.next.field.1s.p90`, `.next.mid.1s.p90`, `.satellite.next.1s.p90`,
     `.firstSpot`, `.firstSpot.bubble`;
   - the older `app.drill.next`, `.next.icm`, `.satellite.next`, `.table.first` / `.next`, `.timer.*`,
     `.report.open`;
   - the `app.study.*` ICM cases.

   Bundle: `bundle.worker.js` stays ≤ 8 / 4 KB, or is re-based with a written reason. `bundle.icmPool.js`,
   `bundle.icmWorker.js` and `bundle.study.js` stay within 1.15× of the DRILL-1 measurements.

#### Poker / maths notes and assumptions
- **Solver output does not change.** No solver change. The cancel points sit between ICM list evaluations and around
  CFR, never inside them. The cache policy changes only *which* solves are reused, and a reused solve already had to
  cover the request (same target, EVs, `fromSeat` rule). The deep-equal tests guard this.
- **Full re-solves of known games.** These are exact for every node (a full solve). The DRILL-1 sub-game solves were
  exact for their nodes only. Grades do not change.
- **R-6.** `reach` of a sub-game report was too high for every seat ≥ `fromSeat`. NaN makes a future misuse visible
  instead of silently wrong.

#### Test plan
1. **New unit tests:**
   - `tests/drill2-cancel.test.ts`: workerClient with a fake Worker. It covers ack, no ack (grace), a late result after
     cancel dropped, a crash during grace, and a non-coop abort unchanged. It also covers the worker handler: skip a
     queued cancelled request; cancel between lists (`icmTable` with `isCancelled` flipping after 2 lists throws
     `CancelledError`, and the table is not returned); and a 0-helper `icmTable` deep-equal to inline.
   - `tests/drill2-cache.test.ts`: `solveCache` tiers, promotion and eviction; Part B AC 2–4; R-6 reach NaN; the
     merged-branch deep-equal.
   - `tests/drill2-tidy.test.ts`: `icmPoolSize(cores, mem)`; the debounced store; `addStats` (if built); the idle timer.
2. **Tests to update:** tests/ta-simplify.test.ts:103 (cache flag); any test calling `cachedSolveFrom` with 3 arguments
   (tests/drill1-fix.test.ts R-2); tests that build `drill` requests with `cache:`; `icmPoolTable` → `icmTable` in
   tests/drill1-speed.test.ts.
3. **`qa/scripts/smoke.cjs`:**
   - Before `page.goto`, add an init script that counts `new Worker` on `window`.
   - In the drill section, start → Chia lại twice → Huỷ → Tiếp (around today's Huỷ at line 472), then assert:
     - the count did not grow;
     - a hand is shown;
     - the session still counts.
   - The existing expectations stay.
4. **`bench/app.bench.mjs` / `bench/core.bench.ts`:** Part E.
5. **QA round:**
   - **reviewer:** the cancel protocol (races: a cancel after the reply, a cancel of an id never seen, grace vs crash,
     `computeLatest` channels with coop), the cache tiers and the debounced flush on key switch.
   - **tester:** Part A–B AC in the browser, Bàn của tôi Xoay 8- and 9-max for 3 rotations, 2-core mode, sign in / out
     during a debounced write.
   - **performance-engineer:** Part E table, the F-6 bytes, the modulepreload A/B.
   - **poker-critic:** light. Confirm that grades are unchanged on 50 seeded spots before / after (deep-equal script).

#### Out of scope
- **Needs a user decision (not in DRILL-2):** interrupting CFR mid-solve through a `SharedArrayBuffer` flag. It needs
  `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp` on Vercel, which can break
  third-party embeds and the Supabase / analytics loading. Only worth it if `app.drill.redeal.cancel` fails.
- P3-1a F-4 (cooperative cancel for preflop solves) and F-5 (abort superseded solves < 50% done).
- Poker realism from the DRILL-1 QA round: B-87…B-90 (P-4…P-7). F-3 pool sizing on 8 cores: B-91.
- The remaining /simplify skips: the drillSatellite re-export, removing `cores` from requests, the outcome-set memo, the
  `poolOrder` cost reuse, the pooled table copy, and the `levelHardShare` / `levelConfigErrors` cleanup.
- An IndexedDB spot pool, a looser solve target, compact `spot` (dropped in DRILL-1), B-26 (level sync), B-41.
- No schema change. None is expected; if one turns up, it must be idempotent with explicit grants (CLAUDE.md).

#### Estimate
| Part | Changed lines (incl. tests) | Effort |
|---|---|---|
| A Cooperative cancel | ≈ 170 (workerClient ≈ 45, worker ≈ 30, icmPool ≈ 25, compute ≈ 5, tests ≈ 65) | M |
| B Cache + one path + R-6 | ≈ 150 (solveCache ≈ 35, worker / study ≈ 40, DrillRun / drillReport ≈ −15, tests ≈ 90) | M |
| C Helpers | ≈ 70 (R-5 ≈ 15, F-6 ≈ 35, idle ≈ 20) | S |
| D Tidy | ≈ 110 for debounce + modulepreload (+ ≈ 90 aggregates and replay queue) | S/M |
| E Bench + smoke | ≈ 90 | S |
| **This PR** | **≈ 590 without the cut-first items** | one developer cycle; the cut-first items only if there is room |

#### Files
- **A:** src/lib/{workerClient, compute, worker, icmPool, serial}.ts, src/components/DrillRun.tsx (comments).
- **B:** new src/lib/solveCache.ts; src/lib/{worker, study, pushfoldMulti, drillReport}.ts; src/components/DrillRun.tsx.
- **C:** src/lib/{icmPool, icmWorker, compute, chartPool}.ts.
- **D:** new src/lib/debouncedStore.ts; src/components/{DrillTab, DrillRun}.tsx; src/lib/drill.ts; vite.config.ts.
- **E:** bench/{app.bench.mjs, core.bench.ts, budgets.json}; qa/scripts/smoke.cjs; tests as listed.

#### Order after DRILL-2
1. **DRILL-2** (this spec), in progress. B-79 (toolchain majors) can run in parallel.
2. **Phase 3 batch 2: B-44**, in its own thread. B-80 (React 19) can run in parallel.
3. **Phase 3 batch 3: B-45.**
4. **DRILL-3 realism II** (B-87…B-90, poker-critic first), then **T-7**, then **T-9**.
5. **UX-2** (B-73 + B-72) and B-75 by score between these.

_Earlier "Next" specs (DRILL-1, FIX-3, FIX-2, FIX-1, "Bàn của tôi", UX-1, B-43, …) are in git history._

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-44 | P3-2: 4-bet to size + 5-bet jam branches, Study nodes vs 3-bet / vs 4-bet / vs 5-bet jam, ICM + PKO terminal payoffs (pot lottery through ICM, PREFLOP.md §2.4), chipEV ↔ ICM comparison | feature | user plan Phase 3 batch 2 (+ dogfood U-15 "no ICM / bounty at 15–60bb", U-4 "BB vs BTN 25bb 3-bet 0%" = known P3-1a P-5) | high | 3 |
| B-45 | P3-3: Trainer drills for every preflop node (Fold / Call / Raise / 3-bet / 4-bet / All-in) | feature | user plan Phase 3 batch 3 (+ dogfood U-15: the grinder's #2 request) | high | 3 |
| B-46 | Preflop: SB limp-or-raise tree (BB vs limp check / iso / jam; SB vs iso fold / call / jam), honours `open.sb` | feature | PM P3-1 (ROADMAP "SB complete") | med | 3 |
| B-47 | Preflop: multiway (cold call + squeeze, BB overcall) beyond the one-responder model | feature | PM P3-1 (+ dogfood U-4 "SB vs BTN 40bb all-in 16%" = known P3-1a P-2, BB-only flats) | med | 3 |
| B-48 | Preflop: per-seat stacks (final table) in the preflop solver | feature | PM P3-1 | med | 3 |
| B-49 | Preflop: calibrate the equity-realization factors against our own postflop solver, then replace them by postflop sub-solves | feature | PM P3-1 | med | 4 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills; spot builder (pick position, stacks, action, then drill) | feature | user + docs/TRAINER.md (+ dogfood U-15) | med | 3 |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-24 | **In progress: DRILL-2 Part D** (modulepreload for the drill chunk, perf B-6 F-5; ships nothing if TTI does not improve). Retention shipped in DRILL-1 (PR #42); compact `spot` dropped (PM decision, DRILL-1 spec) | perf | QA B-6 perf | low | — |
| B-25 | **In progress: DRILL-2 Parts A–B.** Worker: shared-cache admission policy (main + probation tiers) instead of the caller `cache` flag; merge the drill / study worker branches; cooperative cancel instead of terminating the worker, which also fixes B-58 reviewer R-5 (rotation cache lost on Chia lại / Huỷ; tester DRILL-1: Xoay waits 2–8.8 s per position) | chore | simplify B-6 + QA B-58 R-5 + QA DRILL-1 tester | 3 (3×2÷2; raised: user-visible) | — |
| B-26 | Trainer: sync the difficulty level + adaptive window to Supabase (v1 keeps it in localStorage per user/device) | feature | PM T-A | low | — |
| B-27 | Session report: filters (stage/stack/position/grade) and export/share a hand (TRAINER.md §5) | feature | PM T-A | low | 6 |
| B-29 | Session report: per-node weakness map ("too loose / too tight" per hand class) and a leak summary splitting EV lost into played −EV vs folded +EV hands | feature | QA T-A poker-critic ideas | med | 6 |
| B-30 | "Drill lại" spaced repetition: re-queue a replayed spot still answered wrong a few hands later, retire it after two correct answers (with T-8) | feature | QA T-A poker-critic ideas | med | 6 |
| B-31 | Trainer: separate adaptive level per node type (open vs call; ICM bubble calls are much harder than opens) | feature | QA T-A poker-critic ideas | low | 2 |
| B-32 | **In progress: DRILL-2 Part D** (rest; the level policy object and the stale-spot filter after a level change shipped in DRILL-1, PR #42). Debounced localStorage writes (level state, local history; flush on pagehide / hidden / key switch); running aggregates for the session panel instead of recomputing over every record per answer; a replay queue instead of the replay run's cursor + `left` set (the last two are cut first if the PR runs over) | chore | simplify T-A | low | 2 |
| B-33 | Drill RNG: mixed status stability-aware (QA T-B P-1 option c): the solver reports a class's frequency at an intermediate CFR+ checkpoint (e.g. the average over the last half of the iterations) next to the final one, and a class is mixed only when both are in 10–90% and agree within 0.10; needs a snapshot in `solveMultiPushFold`, a new result field through the worker, study reports and caches. Until then RNG grading is EV only and "Đúng tần suất" is informational | feature | QA T-B poker-critic P-1 / fixer | med | 2 |
| B-34 | Drill: frequency-answer mode ("bao nhiêu % shove?" on borderline hands, scored by the distance to the solver frequency, same convergence caveat), paired with the B-6 range-paint mode | feature | QA T-B poker-critic ideas | low | 6 |
| B-35 | Study: stability-tagged charts (solver frequency ± the last-half vs full average), so students see which cells are noise (with B-33) | feature | QA T-B poker-critic ideas | low | 2 |
| B-36 | Drill speed analytics: decision-time distribution per node type and per grade ("slow but correct" vs "fast and wrong"), flag wrong answers in < 1 s (autopilot leaks), per-hand time column in the session report | feature | QA T-B poker-critic ideas | low | 6 |
| B-37 | Drill: progressive timebank (15 → 10 → 8 → 5 s as the speed stats improve) instead of Cấp 4's fixed 10 s | feature | QA T-B poker-critic ideas | low | 2 |
| B-38 | Drill Cấp 4: bias dealing toward bubble / ITM call nodes (ICM pressure at speed; with B-31) | feature | QA T-B poker-critic ideas | low | 2 |
| B-41 | Drill: persist the Tự chọn RNG / speed toggles and timebank seconds (localStorage per user, like the level state; in memory only since T-B) | feature | QA T-B tester note / fixer | low | 2 |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-68 | ICM: Future Game Simulation (FGS) option next to Malmuth–Harville (ROADMAP "FGS later") | feature | dogfood U-15 | 1 (2×2÷4) | 2 |
| B-72 | A11y II: roving tabindex + arrow keys on 13×13 grids (169 tab stops today), Ranges cells as buttons with keyboard paint, sub-mode toggles as tablists / `aria-pressed`, `aria-live` on Study / ICM status lines | a11y | dogfood D-11 rest | 4.5 (3×3÷2) | — |
| B-73 | Design system (docs/DESIGN-TOKENS.md Part 2): `HandGrid` replacing the 4 grid implementations, `ActionLegend` on every grid (Push/Fold and the drill mini grid have none), single-hue Nash ramp (colour-blind safe), Preflop label contrast, grid + detail side by side ≥ 1100px, larger phone labels, type / space / radius scales, 40px touch targets, drawer field groups (hide "Tốc độ"), active tab ≠ primary button. Retire the `--raise` / `--call` aliases | ux | dogfood D-1 rest, D-5 rest, D-9 rest, D-10, critic "design system" | 2 (4×2÷4) | — |
| B-75 | Brand identity (ROADMAP "Brand identity"): name, logo, display font with Vietnamese diacritics, signature colour that is not an action colour, Vietnamese grade names / badge shapes; user approves name and logo | feature | dogfood D-13 + ROADMAP | 1.5 (3×2÷4) | — |
| B-76 | Push/Fold + Study: one-click "Bàn PKO mẫu" (realistic mixed-stack table drawn like the drill: log-normal around the average, bounties from `drawBounties`) — writes to the saved settings, needs a UX decision (confirm / undo) | feature | dogfood PC §B-61 rec. 1 | 3 (3×2÷2) | 2 |
| B-77 | PKO "cover map" in drill / Study feedback: who covers whom, each seat's bounty in bb | feature | dogfood PC idea 2 | 3 (3×2÷2) | 2 |
| B-78 | Drill "AA fold" challenge pack: ~20 curated satellite / FT-bubble spots where premiums fold, mixed with "call AA vs a tiny stack" counter-examples (needs T-9 saved drills) | feature | dogfood PC idea 4 | 2 (2×2÷2) | 6 |
| B-79 | Toolchain majors: vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 (clears 6 dev-only `npm audit` findings incl. 2 critical tinypool via vitest; prod audit 0); bench / build:preflop must stop calling `node_modules/vite-node/vite-node.mjs` | chore | PM FIX-1 triage (stale Dependabot major branches) | 4.5 (3×3÷2) | — |
| B-80 | React 18→19 (+ @types/react, @types/react-dom), @vercel/analytics 2, @vercel/speed-insights 2; full smoke + tester re-run (after B-79) | chore | PM FIX-1 triage (stale Dependabot major branches) | 2 (2×2÷2) | — |
| B-81a | Ranges import: a running import that finishes while the Ranges tab is closed, after the tournament settings changed, lands on an empty grid with the old settings (its name still states the table/stack). Needs the settings readable outside React | bug | B-81 review-final | low | — |
| B-81b | Ranges import: make "Study → Preflop 15–60bb" in the approximation note a real link (needs tab routing, e.g. a hash/route per tab) | feature | B-81 poker-critic P-7 | low | — |
| B-81c | qa/scripts/verify-round1-extra.cjs fails 3 checks on main too (equity: editing hand / board clears result; trainer: F after other tabs): stale script or real regression — check | chore | B-81 tester + fixer | low | — |
| **DRILL-1 QA round leftovers** (qa/reports/DRILL-1/; worker / bench items R-5, R-6, F-2, F-6, F-8 are in DRILL-2) | | | | | |
| B-87 | Drill node-type share (PC P-4): with open + call on, ≈ 64% of hands are calls (call tables have more extra candidates). Draw the node type per hand, or cap call extras so the open : call share follows the checkboxes | feature | QA DRILL-1 poker-critic P-4 | 6 (3×2÷1) | 2 |
| B-88 | Drill players left per stage (PC P-5): final table in [3, tableSize] (Cấp 4 never drills 3–6-handed FTs today), mid in [≈ 2× paid, 0.6× field], ITM from paid down to ≈ 0.6× paid | feature | QA DRILL-1 poker-critic P-5 | 3 (3×2÷2) | 2 |
| B-89 | Drill field dispersion (PC P-6): biggest stack averages only 1.8×A (σ 0.6); at the final table rescale the drawn stacks to sum to left × A; σ ≈ 0.8 for mid / ITM once calibrated data exists | feature | QA DRILL-1 poker-critic P-6 | 1 (2×1÷2) | 2 |
| B-90 | Cấp 1 realism (PC P-7): both blinds are always 10–15bb; draw the non-hero blind from the field or limit Cấp 1 to 8–13bb; level copy may say "≤ 15bb: mô hình push/fold" | feature | QA DRILL-1 poker-critic P-7 | 4 (2×2÷1) | 2 |
| B-91 | ICM helper pool sizing (perf F-3): measure on a real 8-core device; if scaling holds, allow `min(5, cores − 2)` helpers | perf | QA DRILL-1 perf F-3 | 2 (2×1÷1) | — |
| B-66c | Drill (owner: drill session): while a stored session is still being restored at startup (header "Đang khôi phục phiên…", `authLoadState.get().startup === 'restoring'` in `src/lib/db.ts`; seconds on a slow link) a drill decision goes to anonymous local history (`gto.drillHistory:anon`), not to the account; hold the save until the restore settles, or re-home it after sign-in | bug | QA B-66a tester T-2 (fixer: header state added, drill code not touched) | low | — |
| B-66d | Bench: `app.firstLoad.session.prod` (preview of `bench/results/dist-prod`, Supabase faked by `page.route`, CDP Fast 3G, nav start → `.hdr-user`), budget ≈ origin/main + 10% (~2,100 ms), so a startup waterfall that only exists with env (B-66a perf F-1) is caught by `npm run bench` | chore | QA B-66a perf F-3 | low | — |
| B-66e | Expired / used magic link (`#error=access_denied&error_code=otp_expired&error_description=…`): no message is shown and the hash stays in the URL (same before B-66a); show the error (Vietnamese) near "Đăng nhập" and clear the hash | bug | QA B-66a tester (info) | med | — |

### Deferred from the P3-1a QA round (fixer, 2026-12-04; reports in qa/reports/P3-1a/)
- **B-43 (1b grid):**
  - Perf F-7: canonical sub-game keys. With a BB ante or no ante, opener k's sub-game depends only on the seats behind
    it, so 9-max LJ ≡ 6-max UTG (tested, PREFLOP.md §5.3). Key on `[behind = n − 1 − k, HU flag, ante, S, open, model…]`
    and remap seats when serving. This saves re-solves on a table-size change and cuts the grid by ×0.58 (not for
    classic antes).
  - Perf F-8: the §8 format (all infosets, base64) is 9.0 MB raw, over the 4 MB budget, and 8- / 9-max files exceed
    12 KB gz. Decide: (1) mask unreached classes to a canonical action before quantizing; (2) F-7 dedup; (3) reach-sparse
    rows or binary assets; or restate the budget as total gz (≈ 1.9 MB gz unmasked, no dedup).
  - Perf F-9: recompute EVs on load lazily per requested opener (a whole 9-max file costs ≈ 30–40 ms, over the 20 ms of
    §8; one opener ≤ 6 ms), in the worker. Build-time estimate ≈ 27 min single-thread before the P3-1a alternating-update
    speedup, which needs 1.3–2.5× fewer iterations (re-measure).
  - Poker-critic idea 4: a fast sanity dashboard script (RFI per position, BB defence per opener, reshove share at 20 / 25
    / 40 / 60bb) to check the grid against the §5.4 bands before files are generated.
- **B-44 (4-bet to size, ICM):**
  - Poker-critic P-5: small 3-bets are rare at 20–30bb (BTN vs CO 0.8%, BB vs BTN 0.1% at 25bb). Consider IP 3-bets of
    2.5× at ≤ 40bb (modern MTT ≈ 2.2–2.7×) once 4-bets to size exist. Measured with IP 2.5×: 1.9 / 1.8 / 2.6%, so the
    sizing is not the main cause (the flat rule and the post-3-bet truncation are). Until then the UI could say "3-bet
    nhỏ hiếm ở 20–30bb trong mô hình này; phần lớn là all-in". Knife-edge worth a comment: at 25bb with a 1bb BB ante the
    BB's small 3-bet exists only by equality (8 ≤ 24/3); a 1.25bb ante removes it.
  - Poker-critic P-3 remainder: at 40bb the BB still jams 14.4% over a BTN open (small 3-bet 0.7%), and the BTN 4-bet-jams
    16% of its range over an 8bb 3-bet. This comes from the fold / call / jam truncation after a 3-bet (labelled in the
    UI). Re-check it with 4-bet to size.
  - Perf F-4: Huỷ terminates the worker and drops every cache (push/fold, Study, preflop). Use cooperative cancellation
    (a SharedArrayBuffer flag checked in onProgress; needs COOP / COEP) or keep the caches in a long-lived second worker.
    Once that exists, also abort a superseded solve that is < 50% done (F-5; today it finishes and lands in the cache).
- **B-46 (SB limp):** poker-critic P-6: the SB is raise-or-fold, so the BB-vs-SB node is the least representative one.
  Add to the SB notice "BB vs SB cũng dựa trên SB chỉ raise".
- **B-47 (multiway):**
  - Poker-critic P-2: BB-only flats make the IP jams / 3-bets of the responders before the BB too wide (deviation
    recorded in PREFLOP.md §1.3).
  - Poker-critic idea 5: IP flats with a realization penalty per player left to act (e.g. −0.05 per seat behind) as a
    cheap step before real multiway trees.
  - Poker-critic P-6: with the P-1 fix, UTG at 40–60bb is 19–19.5%, about 1–3 points wider than the references, because
    there are no IP flats or squeezes. It is labelled; no change.
- **B-49 (calibration):**
  - Poker-critic idea 3: `gamma` and the SPR ramp are in `REALIZATION` (P3-1a P-1), ready to fit per role and hand bucket
    against our postflop solver.
  - Poker-critic idea 1: show the break-even share next to the equity on facing nodes ("Cần 18.2% pot share để call; tay
    này nhận ≈ 14% sau hiện thực hoá").
  - Poker-critic idea 2: a "realization off" teaching toggle (gamma = ip = oop = 1).
  - With no ante the BB defence vs BTN at 25bb is 44.8% (a little tight, right direction).
  - EVs of actions a class never takes depend on barely trained later nodes. Up to ≈ 1bb apart between two
    0.002-equilibria, e.g. J2s UTG raise, while fold is clearly best in both. Consider showing "—" for an action whose
    EV rests on unreached nodes.

### Deferred from the P3-1b QA round (fixer, 2026-12-10; reports in qa/reports/P3-1b/)
- **B-49 (calibration):**
  - Poker-critic P-1 (suited connectors): at every stack the BTN folds 87s–54s while it opens K2o / Q7o / J8o (8-max BB
    ante, open 2: 87s–54s 0–2% at 20–60bb; K2o 99%, Q7o 99%, J8o 84–98% at 40–60bb). At 40–60bb the reshove share is
    in or below the references, so the cause there is the realization model: suited gets one flat +4% and there is no
    connectedness / playability term. Add a per-class playability term and fit it against our postflop solver. Add a
    dashboard band with it: BTN 40bb (8-max BB ante, open 2) opens ≥ 4 of {98s, 87s, 76s, 65s, 54s} at ≥ 50%; the grid
    must then be regenerated. The "Vì sao xấp xỉ?" copy already names the cause (fixed in the QA round).
  - Poker-critic P-2 (open size): BB defence vs the BTN drops 21 points from a 2bb to a 2.5bb open (25bb BB ante 65.7 →
    44.8; 40bb 70.2 → 48.9; vs UTG 25bb 38.8 → 20.6) where the references show ≈ 8–12 points. A block of BB hands sits
    on the 18.2% → 23.1% pot-share threshold after γ = 2.3 stretching and OOP ×0.88. Calibrate the slope of the BB's
    realization near a 20% share (γ per role, the OOP factor of SRP calls). Magnitude band for the dashboard (warns
    today): BB defence vs BTN 2.5bb ≥ vs 2bb − 14 points at 25 / 40bb with a BB ante.
  - Poker-critic P-3 residue: the shown EVs below 2% own reach now use best-response continuations (PREFLOP_DISPLAY_EPS).
    Rows above 2% can still read up to ≈ 0.1bb below their best-continuation EV (counts in qa/reports/P3-1b/fixer.md).
    The clean fix is in the solver: discount the early uniform iterates in the average (weights t² or delayed
    averaging).
  - Poker-critic P-9 / idea 3: deep-stack open-jam nodes below 2% (SB 40bb 1.2%, BTN 25bb 0.8%) are indifference noise
    between raise and jam; consider folding them into "tình huống hiếm" with an explanation.
- **Perf F-5 (repo growth):** policy written in PREFLOP.md §8.9 (one data commit per PR, built last; revisit at
  ~25 MB packed history or a > 5 MB raw generation, then move the data out of git).
- **Perf F-6 (bench tooling):** `host.cpu.control` (integer ALU loop) does not see allocation / GC / memory-bandwidth
  noise (equity.2way −31%, icm.report +60%, drill.report +127% on unchanged code). Add an allocation-heavy second control,
  raise app `RUNS` 3 → 5 (or min-of-medians over two passes), and flag a regression only beyond the controls' delta
  + 10%. → FIX-2 QA perf round (with B-58 F-8).
- **Perf F-8 (headroom):** `preflop.grid.file.max.gzip` and `preflop.grid.total.raw` sit at 92–93% of budget; the next
  model changes (B-44 / B-47 / B-49) may cross them. Fallbacks in PREFLOP.md §8.2 (1/100 rows for late nodes, split
  `ring`); a binary payload would be −23% gz (771 vs 1,005 KB) but loses CDN JSON compression — last resort.
- **Tester T-5:** `qa/scripts/tb-tester.cjs` "timeout shows as hết giờ in the worst list" is flaky (random drill spots);
  assert on a deterministic spot. → **in FIX-2** (with B-65(c)).
- **Poker-critic P-6 polish:** the footer's "/ lượt tới BTN" would read better as "khi fold tới BTN" (1a copy, shared
  by the on-demand footer and tests). → shipped in FIX-1.

### Deferred from the B-58 QA round (fixer, 2026-12-10; reports in qa/reports/B-58/)
Triage 2026-12-11 (FIX-2): R-5 → B-25; F-3 → FIX-2 (developer); F-7 and F-8 → FIX-2 QA perf round (bench only).
- **Reviewer R-5 (rotation cache loss on abort):** with Xoay button, "Chia lại" / "Áp dụng & chia lại" / "Huỷ" during
  the prefetch terminates the worker (`stopRun` → `ctl.abort()`), and every table solve already cached (LRU 24) is lost,
  so the next rotation re-solves each button position (seconds each with ICM 8–9-max). Options: in table mode let the
  in-flight prefetch finish and drop its result (same game set, useful for the cache), or a cooperative "cancel" message
  the solver checks between iterations instead of terminating the worker.
- **Perf F-3 (lazy drillTable import):** DrillRun imports `lib/drillTable` statically, so every random-drill user
  downloads its 1.3 KB gz chunk. Load it in `prepareTable` with `memoImport(() => import('../lib/drillTable'))`, like
  the satellite chunk. Bytes only (DrillRun is prefetched on mount).
- **Perf F-7 (satellite next-hand bench):** satellite spots return fewer than 3 drillable reports in ~40% of solves, so
  the next hand needs a new solve more often (cold solve median 2.5 s, p90 3.7 s). Add `app.drill.satellite.next`
  (budget 500 ms, like `app.drill.next.icm`) in the next perf round.
- **Perf F-8 (bench method):** `host.cpu.control` (single-thread loop) reads normal under multi-agent contention that
  slows unchanged code up to 2×. Until the control measures contention (a 4-thread worker loop, or the load average
  recorded with each run), confirm drill / app deltas with an interleaved origin/main A/B. (Related: P3-1b perf F-6.)

### Dogfood 2026-12-10: finding → backlog map (PM, 2026-12-10)
Every finding is mapped. Report IDs: player U-1…U-16, ux-critic D-1…D-13.

**Player findings**
- U-1 → B-58 (drill on the settings' table) and B-56 (UI note + drawer copy, UX-1).
- U-2 → B-61 (PC).
- U-3 → B-60 (PC).
- U-4 → split by cause; see "U-4 cross-check" below.
- U-5 → B-51.
- U-6 → B-50 (a, b), B-53 (c, d) and B-70 (e).
- U-7 → B-70.
- U-8 → B-59 (PC), plus the bounty part in B-61 and the FT bounties in B-58.
- U-9 (slow bubble deals) → B-22 (existing perf item, updated).
- U-10 (ICM field groups) → B-64. The hand-off called this "U-9"; in the report it is U-10.
- U-11 (Equity errors in English) → B-9 (existing, now UX-1). The hand-off called this "U-10"; in the report it is
  U-11.
- U-12 → B-65.
- U-13 → B-52 (landing, UX-1) and B-66 (beginner mode).
- U-14 → B-67.
- U-15 → existing items: B-45 (15–60bb drills), B-44 (preflop ICM / PKO), T-9 (spot builder), B-58 ("play my FT"),
  B-46 (SB limp), T-8 / Phase 6 (leak tracking), Phase 7 (HH import), Phase 4 (postflop). New: B-68 (FGS).
- U-16 → B-69.

**UX-critic findings**
- D-1 → B-55 (tokens and non-preflop grids, UX-1) and B-73 (rest, Nash ramp).
- D-2 → B-52.
- D-3 → B-70.
- D-4 → B-50.
- D-5 → B-54 (UX-1) and B-73 (Preflop labels); the disabled buttons go to B-52 / B-74.
- D-6 → B-51.
- D-7 → B-71 (copy), B-66 (jargon) and B-67 (legacy cash).
- D-8 → B-56 (UI) and B-59 (mid stage).
- D-9 → B-57 (UX-1) and B-73 (field groups).
- D-10 → B-73.
- D-11 → B-54 (UX-1) and B-72.
- D-12 → B-74.
- D-13 → B-75.

**U-4 cross-check against the P3-1a labelled limits**
The labelled limits are: BB-only flats, no squeeze, chipEV, the realization model, and the fold / call / jam truncation
after a 3-bet.
- **"SB vs BTN 40bb all-in 16%":** explained by BB-only flats. The SB cannot flat, so it continues by jamming
  (P3-1a P-2, PREFLOP.md §1.3). This is labelled, so it goes to B-47 with no new item.
- **"BB vs BTN 25bb: T7s jams 98%, 3-bet 0.0%":** explained by P3-1a P-5 (small 3-bets are rare at 20–30bb in this
  model) plus the truncation after a 3-bet. This is labelled and goes to B-44, with no new item.
- **"BTN RFI 25bb folds 98s–54s, T7s, T9o but opens K2o, K3o, Q8o, Q5s, J9o; 22 jams 100%":** the labelled limits do
  **not** explain this hand-class ordering. It is a genuine open question and goes to **B-62** for the poker-critic.
  - Likely suspects: the realization model gives no playability credit to suited connectors (B-49), and reshove-heavy
    defence favours blocker / high-card hands at 25bb.
  - Ranges are not changed until the report.
- **Default nodes:** a UX issue, B-63 (after B-43, because it touches `PreflopStudy.tsx`).

**Needs poker-critic input before any change**
- B-60 (satellite scenarios and the bb equivalent).
- B-61 (PKO default: model or default?).
- B-62 (BTN 25bb ordering).
- B-59 (mid-stage model).
- Light checks, which can run alongside the implementation: B-58 (nodes of a fixed table), B-64 (display rule), and
  B-65 part (a).

Done: the poker-critic preflight is in `qa/reports/dogfood-2026-12-10/poker-critic.md` (verdicts for B-58…B-65(a) and the
new P-1, fixed in B-43).

**Queue (updated 2026-12-10 after B-43 and UX-1 shipped; PC preflight done)**
1. Package "Bàn của tôi": B-58 + B-60 + B-61 + B-65(a) (spec under "## Next").
2. B-59 (mid stage, realistic field, level progression; schema change).
3. B-63, then B-70.

Updated 2026-12-22: B-82 (PR #36) and B-86 (PR #37) shipped. DRILL-1 (B-59 + B-22, with B-24, B-25, B-32 and B-83) is in progress on `claude/project-thread-oh2mth`; Parts 3–4 become DRILL-2 if they do not fit (superseded by the next line).

Updated 2026-12-22 (PM, after PR #42): DRILL-1 shipped (B-59, B-22, B-83, the B-24 retention part and the B-32 policy object; see Done). DRILL-2 (B-25 + the rest of B-32 + B-24 modulepreload + DRILL-1 QA worker / bench leftovers) is in progress on `claude/project-thread-oh2mth` (worktree `/home/user/wt-drill2`); B-44 follows in its own thread. DRILL-1 QA poker leftovers P-4…P-7 → B-87…B-90, perf F-3 → B-91 (see "Order after DRILL-2").

## Done
| ID | Title | PR/commit |
|---|---|---|
| — | QA round 1 fixes, exact equity matrix, QA + improvement agents | merge 33ad6cd |
| B-1 | Tournament settings model + settings panel | PR #12 |
| B-2 | ICM engine + bubble factors + ICM calculator tab | PR #14 |
| B-3 | Multiway push/fold solver (≤ 20bb): shove + call-off from every seat, antes, chipEV / ICM / PKO | PR #17 |
| B-4 | Nash chart view: max stack to shove / call per hand per position | PR #19 |
| B-5 | Study view: spot picker, shove/call grid, EV per hand, chipEV ↔ ICM and bounty comparisons | PR #21 |
| B-6 + T-1 | Tournament drills (shove/call/fold by stage, EV-loss grades, history) | PR #22 |
| T-2 + T-4 | Difficulty levels 1–2 with adaptive gates, session report + "Drill lại" (package T-A; spec in git history) | PR #24 |
| T-5 + T-3 | RNG mode + timebank, drill levels 3–4 (package T-B; spec in git history) | PR #26 |
| B-42 | P3-1a: tournament preflop solver + Study "Preflop 15–60bb" (chipEV, logit realization model; spec in git history + docs/PREFLOP.md) | feat/P3-1-preflop-solver |
| UX-1 (B-50..B-57, B-9) | Dogfood quick wins: mobile overflow, drill landing/focus/marking, touch, contrast + focus ring, action-colour tokens, stage note, sticky drawer footer, Vietnamese errors | PR #29 |
| B-43 | P3-1b: shipped preflop grid (189 files, content-hash dir), lazy loader, instant stack switching, P-1 off-path EV fix | PR #30 |
| B-62 | BTN 25bb RFI ordering: PC report (not a solver bug; one-responder reshove pressure + no playability term); labelled in "Vì sao xấp xỉ?" in B-43. Root-cause fix tracked in B-44 / B-47 / B-49 | PR #30 |
| B-28 | `drill_decisions_session_idx` index | T-A code-review (schema.sql) |
| B-40 | `bundle.display.js` budget: verified on main (0.35 KB raw / 0.3 KB gz in bench/budgets.json; measured 0.29 / 0.25 KB 2026-12-10) | closed in FIX-1 triage (already on main) |
| B-39 | Bench noise note (hover.max / tableField near budget on a slow host): closed, no code change; re-open only if both fail with a normal `host.cpu.control` (perf F-6 tooling note stays) | closed in FIX-1 triage (not a bug) |
| FIX-1 (B-7, B-8, B-11, B-19, B-63, B-70, B-74a) | Range round-trip + strict frequencies, dead-worker restart, shipped Nash charts win, Preflop Study defaults, header/nav redesign, empty states | PR #31 |
| FIX-2 (B-16, B-17, B-20, B-21, B-23, B-10, B-64, B-65, B-67, B-69, B-74) | Cash content removed (B-67), all-seated rule (ICM/drill), effective-stack titles, merged ICM field row, worst-list threshold, paste-box errors, `<0.01%`, shared GridPlaceholder, tests typechecked in CI | PR #33 |
| FIX-3 (B-71) | Copy pass: one Vietnamese name per spot ("Open shove", "Gặp shove", "Gặp open shove"), "Solve" → "Giải", tab "Push/Fold", one "xấp xỉ" disclosure per view (Preflop on the first screen), session report "fold → shove" | PR #35 |
| B-85 | Stale QA scripts fixed (no real app bugs found): p3a-tester-stacks / -explore / -probe-stale (P3-1b snapping grid slider, "Stack khác", title badge; superseded-solve latency now info-only), fix1-tester-explore (99:1.00 → 99 accepted, third round trip must be identical), b5-tester (PKO needs per-seat stacks, B-61), ta-tester-explore (only `.scroll-x` / `header nav` may overflow), fix2-tester-explore ("min-cash" is a tournament term; payout fixture sums to 100%), b3-fixer-ui (B-61 bounty copy), ux1-tester-explore (skip `.nc-placeholder` grids) | PR fix/b85-qa-scripts |
| B-81 | Ranges: "Nạp range giải đấu" — one-click import from Preflop 15–60bb (shipped grid first, live solve otherwise; effective-stack default, honest names such as "3-bet/shove", SB-limp / ICM / model notes) and from the Nash chart (push / call at 1–20bb, edge hands listed); confirm before replacing a painted range. Spec docs/specs/B-81.md | PR feat/b81-range-import |
| B-66 | Beginner mode: 27-term Vietnamese glossary (poker-checked, tied to the scoring constants by tests), click/tap/keyboard <Term> popovers, one short intro per tab, header "?" → "Thuật ngữ" dialog with search; default ON on a fresh device, OFF for existing users; prefs per device + account (Supabase user metadata, validated, no schema change); drill timebank pauses while the glossary is open. Spec docs/specs/B-66.md | PR feat/b66-beginner |
| B-58 + B-60 + B-61 + B-65a | "Bàn của tôi" drill on the settings table (rotating button, plan preview), satellite scenarios incl. safe-vs-medium fold-AA spots and "% một ghế", PKO defaults (bountyMean, ratio warnings, PKO off for uniform stacks), call verdict copy | feat/B-58-my-table |
| B-66a | Perf: @supabase/supabase-js is a lazy chunk (getSupabase accessor; loaded at startup only for a stored session / auth callback URL, else on sign-in or data use); production-env index.js 123.1 → 64.8 KB gz (spec docs/specs/B-66a.md) | feat/b66a-lazy-supabase |
| B-66b | Bench: dummy-Supabase-env build records bundle.index.js.prod.* and bundle.supabaseClient.js.prod.* with budgets | feat/b66a-lazy-supabase |
| B-84 | Dropped the unused cash `drill_results` table and `drill_stats` view from `supabase/schema.sql` (idempotent `drop … if exists`; fresh encrypted DB backup taken first; migration dry-run on production in a rolled-back transaction) | chore/b84-drop-drill-results |
| B-82 | Ranges keeps the painted range across tab switches (`rangesWork` module store) | PR #36 |
| B-86 | Equity keeps its inputs and result across tab switches (`equityWork` module store) | PR #37 |
| B-59 | Drill realism: `mid` stage (ICM, "gần chipEV"), realistic `field` table stacks (drillField.ts, no 20bb cap off the drilled confrontation), levels mid → bubble → ITM / FT bubble → FT (+ PKO / satellite), `drill_decisions_stage_check` with 'mid' (package DRILL-1 Part 1) | PR #42 |
| B-22 | Drill speed: ICM payoff pool in nested helper workers (icmPool.ts / icmWorker.ts, bit-identical), sub-game solves for the drilled nodes (drillSolvePlan), FIFO solve queue, hand buffer (3 / 6 hands, up to 2 jobs), second solver for satellite runs; 1 s-cadence budgets (package DRILL-1 Part 2) | PR #42 |
| B-83 | Satellite drill at fast answers: the hand buffer starts the next solve at once when a job gives fewer hands than expected (needsPrefetch, DEEP_BUFFER_HANDS, dualSolver) | PR #42 |
| B-24 (retention) | `drill_decisions` retention: keep the newest 5,000 decisions per user (`drill_decisions_trim` trigger, security invoker, `search_path = ''`, EXECUTE revoked; `DRILL_DB_KEEP`). Compact `spot` dropped (PM decision). modulepreload part stays open (DRILL-2) | PR #42 |
| B-32 (policy) | Drill level policy object (`LEVEL_POLICY`, `levelSpotConfig`, `policyAllows`): levels choose stage / stacks / model / PKO; stale queued spots dropped after a level change. Aggregates / replay queue / debounced writes stay open (DRILL-2) | PR #42 |
- Note (FIX-2): qa/scripts/b2-verify.cjs fails at `fill("NaN")` on a number input in the ICM tab (Playwright refuses it) on main too — fix the script. → in FIX-2 (QA-1; cause: `.panel.first()` no longer holds the "(N entry" text).
