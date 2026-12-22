# DRILL-2 fixer report

Branch `claude/project-thread-oh2mth`, worktree `/home/user/wt-drill2`. Inputs: `tester.md`, `reviewer.md` and `performance.md` in this folder.

## Findings

| Finding | Status | Files changed | Test |
|---|---|---|---|
| R-1 / T-1 (major): a cancelled ICM table keeps posting lists, and helpers get terminated | **fixed** | `src/lib/icmPool.ts` | `tests/drill2-fixer.test.ts` "R-1: isCancelled is true for one check only"; the tester's T-1 test now passes |
| R-2 (major): cancelling a queued request lets the grace timer kill a worker that is busy with another request | **fixed** | `src/lib/serial.ts` | `tests/drill2-fixer.test.ts` "R-2" (real `cancellableQueue` + `createWorkerClient`, fake timers): 1 spawn, run once |
| T-2 (minor): cancel points (c) / (d) miss a cancel that arrived during CFR or an inline table | **fixed** | `src/lib/worker.ts` | the tester's T-2 test (real `worker.ts`) now passes; the solve is still cached |
| R-3 (minor): a failed `postMessage` of a result leaves the promise hanging | **fixed** | `src/lib/serial.ts` (`safePost`), `src/lib/worker.ts` | `tests/drill2-fixer.test.ts` "R-3" (safePost, cancellableQueue) |
| F-1 (medium): a covering sub-game hit triggers a full solve | **partly fixed** (urgent requests); the rest is **deferred** to a PM decision, see below | `src/lib/solveCache.ts`, `src/lib/worker.ts`, `docs/BACKLOG.md` | `tests/drill2-fixer.test.ts` "F-1" (3 stub-solver tests); Part B AC 2 rotation test unchanged and passing |
| T-3 (major, perf): Chia lại / Huỷ → next hand is slower than on origin/main | **fixed** (re-measured: parity or better, see A/B) | (from the fixes above) | `qa/scripts/drill2-tester-redeal-ab.cjs` |
| F-6 / AC A-4 wording | **done** | `docs/BACKLOG.md` (Part A AC 4), `bench/budgets.json` (`_doc_drill2`) | — |
| F-2, F-3, F-4, F-5 (low / info) | not in scope (no fix asked; F-4 diagnostics are already in `bench/app.bench.mjs`) | — | — |

## How each finding was fixed

### R-1 / T-1: sticky cancel in `icmTable`
- `icmTable` keeps its own `dead` flag:
  - `stop()` sets it the first time `isCancelled()` is true;
  - the `finally` around `Promise.all` also sets it.
- A helper loop that resumes after `dead` returns:
  - it posts no further list;
  - it does not `put` the reply;
  - it does not terminate the helper when the stale request failed.

### R-2: a queued cancel is answered at once
`cancellableQueue` now tracks two things: the `queued` ids and the one `running` id.
- **A cancel of a queued id** posts `{ id, cancelled: true }` at once. The task skips that id when its turn comes.
- **A cancel of the running id** marks it as cancelled, as before.
- **The grace timer** therefore only ever waits for the request that was actually cancelled.
- **Tests updated:** two existing tests asserted the old reply order: `drill2-cancel` AC 3 and the tester's "cancelling a queued request…".
  - Their `{ id: 2, cancelled: true }` now comes before the running request's result. This is the R-2 behaviour.
  - The tests still check everything else they checked before: the cancelled request never runs, and the other requests are untouched.

### T-2: yield before cancel points (c) and (d)
- `multiSolve` now calls `await yieldToEvents()` before `check()`:
  - after the table (point c);
  - after the solve (point d).
- A cancel message that was queued during synchronous CFR is therefore seen, and no node reports are built for it.
- The cancelled solve is still stored in the cache before the check.

### R-3: replies that cannot be posted
- A new `safePost(post, reply)` turns a throwing post into `{ id, error }`.
- It is used for:
  - the `cancellableQueue` replies;
  - the non-queued kinds in `worker.ts`.

### F-1: conflicts with Part B AC 2
The rule that was asked for, "serve any covering hit (`hit.fromSeat ≤ need.fromSeat`), solve from 0 only when the hit does not cover", **cannot keep "0 solves in rotation 3" in general**.

**Why:**
- A game is solved from opener 6 in rotation 1.
- Rotation 2 needs opener 7, so it is served by the sub-game.
- Rotation 3 needs opener 1, so the game must be solved in full, in rotation 3.

**Evidence:**
- I simulated the existing AC 2 stub test with seeds 1–8. The rotation-3 solves were 1, 3, 1, 0, 0, 1, 1 and 1. Seed 5, the seed the test uses, passes only by luck.
- The test's own deterministic 9-max schedule produces this case: game g5 is solved in rotation 3.
- The perf report's claim that the rotation test "still holds" is therefore wrong.

**What I implemented (keeps AC 2 strict):**
- **`urgent` requests** (the user waits for this hand) are served from a covering sub-game entry.
- **Every other request** on a seen sub-game is solved in full, as before. This covers pre-solves, table / rotation requests and replays.
- Tests:
  - the AC 2 test is unchanged and passes;
  - 3 new stub tests cover both rules.

**What this leaves open:**
- **Drill lại.** Its first replay hand is not sent as `urgent` (DrillRun's replay request has no such flag; `urgent` also shrinks the solve plan), so the perf case "Drill lại worst first hand 11.6 s vs 5.9 s" is **not addressed**.
- **The PM must choose between:**
  - (a) a strict AC 2, which is the current state;
  - (b) the literal F-1 rule, a one-line change in `cachedSolve`: drop the `need.urgent &&`. Its cost: about 1 full solve per 8 games in rotation 3, so AC B-1 (every rotation-3 hand ≤ 500 ms) would likely fail in the browser.
  - (c) a replay-specific hint.

  This is recorded in `docs/BACKLOG.md` Part B item 3.

## T-3: re-measured A/B (after the fixes)
- **Command:** `SEEDED=1 node qa/scripts/drill2-tester-redeal-ab.cjs http://localhost:4173/ http://localhost:4183/ 6`.
- **Builds:**
  - HEAD: the working tree on port 4173.
  - origin/main: `git archive origin/main`, built in `/tmp` and served on port 4183. The build was removed afterwards.
- **Conditions:** interleaved, seeded so both builds deal the same spots. Load average was about 1.8–2.3 at the start, with no other QA agents running.

| Config | Measure | HEAD median (max) | origin/main median (max) | Before the fixes (tester: HEAD vs main) |
|---|---|---|---|---|
| Cấp 2 | Chia lại during the pre-solve → hand (18 samples) | **2,498** (5,007) | 3,312 (6,074) | 4,955 vs 3,046 |
| Cấp 2 | Huỷ → Thử lại → hand (6 samples) | **4,358** | 4,634 | 6,666 vs 4,063 |
| U-9 bubble | Chia lại → hand (18 samples) | **2,537** (5,788) | 2,567 (5,782) | 4,596 vs 2,784 |
| U-9 bubble | Huỷ → Thử lại → hand (6 samples) | **3,078** | 3,249 | 4,635 vs 3,581 |

- **Result:** the branch is now at parity with, or faster than, origin/main on every measure. No further redeal work was needed.
- **Budget:** the bubble Chia lại median (2,537 ms) is also under the old absolute 3,000 ms.

## AC A-4 wording
- The absolute 3,000 ms depends on the host: the wait is the new random spot's cold solve, and origin/main measured 3,127 ms in the perf run.
- **New AC wording** (`docs/BACKLOG.md`): "within 10% of origin/main measured interleaved, and 0 new Workers".
- **`bench/budgets.json`:** a note in `_doc_drill2` records the change. The `max` of 3,000 ms stays as the reference for this host.

## Checks (final tree)
- `npx tsc -p .`: pass.
- `npm run typecheck:tests`: pass.
- `npm test`: pass (82 files, 1,435 tests). This includes all 15 tests in `tests/drill2-tester.test.ts` (T-1 and T-2 now pass) and 7 new tests in `tests/drill2-fixer.test.ts`.
  - The new R-1, R-2 and R-3 tests were also run against the pre-fix sources, and they fail there.
- `npm run build`: pass. Sizes: `worker.js` 9.36 KB raw (budget 10.2); DrillTab and index unchanged by this fix.
- `qa/scripts/smoke.cjs` (preview on 4173): 155/155 pass, no pageerror or console error. The preview servers on 4173 and 4183 were stopped.
- `/code-review`, `/simplify` and `/security-review` are not available to this agent. I reviewed the diff by hand: no new inputs, no secrets, no new dependencies.
