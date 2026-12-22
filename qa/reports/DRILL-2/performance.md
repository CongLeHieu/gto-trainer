# DRILL-2 performance review (branch claude/project-thread-oh2mth, 28dcc8d vs origin/main beb5942)

Scope: `git diff origin/main...HEAD` (spec "## Next", Package DRILL-2: cooperative cancel, two-tier solve cache, ICM
helper cap / base-once / idle release, debounced drill writes, bench F-2 / F-8 / new cases). No source changes were made
in this round (read-only); only `bench/` and `qa/` were written.

## Host conditions (read before the numbers)

- 4 vCPU container. Other QA agents (tester redeal A/B, reviewer `tsc`) ran Playwright and node in parallel for most of
  this round: the 1-min load went from 0.7 to 3.5–4.5 several times (`ps` showed `drill2-tester-redeal-ab.cjs`, `tsc -p
  tsconfig.tests.json`).
- Core run (15:21–15:40): load 1.4 at start, about 4 by the end. `host.cpu.control` 142 ms (same as DRILL-1), but
  `host.alloc.control` 134 ms vs 71 ms (+89%). Unchanged code ran 1.5–3× slower than in DRILL-1 (for example
  `evaluator.7card` −61% and `nashChart.build.*` +101–137%). **The core regressions vs DRILL-1 come from the host, not
  this diff.** No core module those ids use changed. The only core-path changes are `icmPool.ts` / `serial.ts`, which
  are measured only by `drill.payoffs.pull3.threads.max`.
- App run: `host.loadavg.app` median 1.66 (0.81–1.75 at run starts).
- Full app run #1 aborted on the satellite first hand (120 s timeout, under load around 3–4); see F-4. Run #2 is the one
  reported.
- Every timing compared with origin/main below is an **interleaved A/B**: same browser, alternating builds. The
  origin/main build is `git archive origin/main` built into /tmp/perfd2-main/dist and served via `BENCH_COMPARE_DIST` or
  on port 4177.

## Benchmark table (budget-relevant and DRILL-2 / DRILL-1 drill ids)

Previous = qa/reports/DRILL-1/bench-results.json. The full table (all ids) is in `qa/reports/DRILL-2/bench-results.json`
(written by `BENCH_PREV=DRILL-1 node bench/check.mjs DRILL-2`).

| id | value | budget | previous (DRILL-1) | delta | status / note |
|---|---|---|---|---|---|
| app.worker.constructs.redeal | 0 | ≤ 0 | — | new | ok (origin/main constructs 1 per abort) |
| app.drill.redeal.cancel | 3,025 ms | ≤ 3,000 | — | new | FAIL by 0.8%. origin/main in the same run: **3,127 ms** (parity; see F-6) |
| app.drill.table.rotate.p90 (rotation 3) | 25.8 ms | ≤ 500 | — | new | ok |
| app.drill.table.rotate.redeal | 49.3 ms | ≤ 500 | — | new | ok |
| app.drill.table.rotate.r1.p90 / r2.p90 | 953 / 409 ms | info | — | new | 20 / 21 / 21 hands per rotation |
| app.drill.firstSpot.bubble | 2,287 ms | ≤ 3,000 | 1,534 | +49% (host?) | ok. origin/main interleaved: **2,807 ms** |
| app.drill.firstSpot.bubble.p90 | 3,329 ms | info | — | new | origin/main worst of 5: 6,761 ms |
| app.drill.next.icm.1s.p90 / .max | 39.5 / 56 ms | ≤ 500 / ≤ 2,000 | 25.5 / 31.4 | host? | ok. The developer's 2.5 s max did not reproduce |
| app.drill.next.field.1s.p90 | 694 ms | ≤ 500 | 22.1 | REGRESSION flag | FAIL. A/B shows no regression (origin/main is worse); see F-6 |
| app.drill.next.mid.1s.p90 | 29.1 ms | ≤ 500 | 28.7 | +1.4% | ok |
| app.drill.satellite.next.1s.p90 | 41.8 ms | ≤ 500 | 1,356 | −97% | ok (F-8: 5 contexts; per-context p90 1,203 / 49 / 443 / 35 / 36) |
| app.drill.satellite.next.1s.max | 4,507 ms | info | — | new | 9 / 120 waits > 500 ms |
| app.drill.firstSpot | 1,383 ms | ≤ 3,000 | 869 | +59% (host?) | ok |
| app.drill.next | 23.9 ms | ≤ 500 | 13.8 | host? | ok |
| app.drill.next.icm | 44.5 ms | ≤ 500 | 27.8 | host? | ok |
| app.drill.table.first / .next | 698 / 26 ms | ≤ 8,000 / ≤ 500 | 384 / 16.1 | host? | ok |
| app.drill.timer.tbt / .outsideMutations | 0 / 0 | ≤ 50 / ≤ 0 | 0 / 0 | — | ok |
| app.drill.report.open | 81.9 ms | ≤ 300 | 72.7 | +12.7% (host?) | ok |
| app.drill.satellite.first / .next | 748 / 41.8 ms | info / ≤ 500 | 874 / 24.4 | — | ok |
| app.study.firstSolve | 2,381 ms | ≤ 3,000 | 1,329 | +79% (host?) | ok |
| app.study.compareIcm | 3,436 ms | ≤ 8,000 | 2,350 | host? | ok |
| app.study.preflop.first / switchHero / switchStack / offGrid | 257 / 38.7 / 98.4 / 566 ms | 500 / 150 / 150 / 4,000 | 237 / 18.2 / 74.1 / 419 | host? | ok |
| app.firstLoad.tti | 179 ms | ≤ 300 | 164 | +9.1% | ok |
| app.worker.startup | 16.8 ms | ≤ 50 | 12.0 | host? | ok |
| app.nashChart.onDemand.6max | 13,489 ms | ≤ 12,000 | 8,417 | +60% (host?) | FAIL. Host: core `nashChart.build.6max` was +137% in the same session, and the chartPool change is behaviour-equivalent (idleTimer). Recheck on a quiet host |
| drill.payoffs.pull3.threads.max | 6,209 ms (full run, load ~4) / **5,141 ms** (rerun) | ≤ 5,600 | — | new | ok on the rerun (seeds 3,377–5,141) |
| drill.payoffs.pull3.model.max | 5,608 / 5,605 ms | ≤ 2,500 | (split3 3,131) | renamed | FAIL, pre-existing: an unchanged serial-list model that fails on this host (DRILL-1 noted it) |
| drill.payoffs.subgame.typical | 1,576 ms | info | — | new | |
| bundle.worker.js raw / gz | 8.90 / 4.16 KB | ≤ 10.2 / 4.8 (re-based from 8 / 4) | 7.99 / 3.70 | +11–12% | ok. origin/main 7.83 / 3.62 |
| bundle.icmPool.js raw / gz | 3.20 / 1.74 KB | ≤ 3.7 / 2.0 (re-based from 3.05 / 1.75) | 2.88 / 1.59 | +11% / +9% | ok |
| bundle.icmWorker.js raw / gz | 9.55 / 4.43 KB | ≤ 10.7 / 4.9 | 9.33 / 4.31 | +2.4% | ok |
| bundle.index.js raw / gz | 190 / 63.47 KB | ≤ 200 / 65 | 180 / 60.18 | +5.5% gz | ok (**near budget, 97.6%**). origin/main 188.9 / 63.0 (gzip -6) |
| bundle.DrillTab.js raw / gz | 41.46 / 15.68 KB | ≤ 41.6 / 15.7 | 40.62 / 15.37 | +2% | ok (**99.7% / 99.9% of budget**) |
| bundle.study.js raw / gz | 8.29 / 4.03 KB | ≤ 9.8 / 4.75 | 8.08 / 3.91 | +3% | ok |

Every other app id (tab TTI / TBT, Ranges import, glossary, nash chart open / switch / hover, settings drawer, ICM
field, B-81 / B-66 ids) is within budget. Their deltas vs DRILL-1 are all tagged "(host?)" by check.mjs.

## Interleaved A/B vs origin/main (the developer's "no regression" claim)

| case | branch | origin/main | verdict |
|---|---|---|---|
| app.drill.firstSpot.bubble (5 pairs, in bench) | 3,329 / 1,941 / 2,396 / 2,287 / 1,279 ms; median **2,287** | 1,001 / 6,761 / 2,473 / 2,807 / 5,451 ms; median **2,807** | **No regression confirmed.** The 3.5–4.1 s the developer saw is random-spot spread (±2–3 s on both builds) |
| app.drill.redeal.cancel (5 pairs, in bench) | 3,025 / 4,705 / 891 / 5,916 / 2,019 ms; median **3,025**; new Workers 0 | 3,899 / 1,623 / 1,156 / 4,393 / 3,127 ms; median **3,127** | Parity on latency. Main gain is the kept worker (0 constructions) |
| next.field.1s, 4 pairs × 24 hands (qa/scripts/drill2-perf-cadence-ab.cjs; load 0.05→3.5) | p90 33 / 36 / 32 / 2,695 ms; **6 / 96** waits > 500 ms | p90 635 / 33 / 1,256 / 771 ms; **13 / 96** waits > 500 ms | No regression. The budget fails on both builds (random field-stack spots) |
| satellite first + 6 next at 3 s, 4 pairs (qa/scripts/drill2-perf-sat.cjs; load 0.7–1.2) | first 2,298 / 8,482 / 1,508 / 1,623 ms; next ≤ 1,447 ms | first 4,029 / 6,154 / 391 / 5,489 ms; next ≤ 509 ms | No regression; no stall in 8 runs |
| Drill lại → first replay hand, 8 pairs (qa/scripts/drill2-perf-replay-ab.cjs; load 1–4.5) | 11,598 / 6,083 / 5,622 / 311 / 178 / 1,051 / 3,216 / 388 ms; median ≈ 2.1 s | 5,904 / 4,001 / 4,803 / 5,389 / 4,164 / 5,344 / 1,188 / 1,810 ms; median ≈ 4.5 s | Median better (probation hits). Worst case worse: 11.6 s first, and a 10.5 s wait inside the replay vs 5.9 / 4.2 s on main. See F-1 |
| app.drill.next.icm.1s.max | 56 ms (full run) | — | The developer's 2.5 s did not reproduce (DRILL-1: 31 ms) |

## Findings

### F-1 (Medium): a seen game's next request triggers a full solve, even when the cached sub-game already covers it

- **Where:** `src/lib/solveCache.ts:54` and `:59` (`cachedSolve`).
- **What happens:** a hit is served only when `hit.res.fromSeat === 0`. Any other hit runs `solve(0)`, a full solve.
  origin/main served a covering sub-game hit (`hit.res.fromSeat <= need.fromSeat`). The branch therefore turns some
  requests that used to be **instant cache hits** into **full solves**. One example is the second request of an
  equal-stack game or a fixed Bàn của tôi (no rotation) whose nodes need the same opener as before.
- **Cost:** `qa/scripts/drill2-perf-fullsolve.mts`, one thread, 8-max bubble ICM, 1,000 runners, field stacks 5–20bb,
  STUDY_SOLVE. A full solve costs **5.9–7.6× the drill's sub-game** (BTN opener): sub-game 1.8–2.1 s, full 10.8–15.8 s.
  With 2 ICM helpers that is roughly 4–6 s, while the user waits whenever the request is `urgent` or the pre-solve has
  not finished.
- **Scale:** the full-solve work grows with n openers × their caller subsets × field size. 9-max PKO with a 100k field is
  the worst case (core `drill.spot.9max.icm.pko.bubble` 15 s serial).
- **Where it breaks:**
  - "Drill lại" of a session's recent spots: they are still in probation (the last 16 solves), so each replayed game is
    solved in full. A/B worst first hand 11.6 s vs 5.9 s on main.
  - Equal-stack drills.
  - Bàn của tôi without Xoay, hero not in the BB.
  - A cancelled pre-solve whose game comes back.
- **What it does not break:** the rotation case, which the rule was written for; it passes its budgets.
- **Proposed fix (local, keeps AC B-1 / B-2):** serve a hit when it covers the request (`hit.res.fromSeat <=
  (need.fromSeat ?? 0)` plus the existing EV / target checks), as origin/main did. Solve from 0 only when the hit does not
  cover the request. The number of solves is then never higher than now (a covering hit costs nothing), so the rotation
  test (≤ 16 solves, 0 in rotation 3) still holds. Study requests (`fromSeat` 0) are unaffected.
- **Test:** a stub-solver test, "sub-game hit with the same fromSeat → no solve call".

### F-2 (Low): if CFR runs longer than the 3 s grace, a cancel still loses every cache

- **Where:** `src/lib/workerClient.ts:20` and `:109`, `src/lib/worker.ts` multiSolve.
- **What happens:**
  - A cancel lands at the next ICM list (≤ 50 ms inline, or one list with helpers) or after CFR.
  - CFR is ≈ 10% of an ICM solve: about 1–1.5 s for a full 8-max field solve on this host. On a phone about 2× slower,
    or behind a full solve forced by F-1, the in-flight CFR can exceed `CANCEL_GRACE_MS = 3000`.
  - The client then terminates the worker. The Study / rotation caches that Part A meant to keep are lost, and the user
    still waits the full grace period first.
- **Proposed fix:** none needed now; F-1's fix removes most of the long solves. Track grace-expiry terminations: count
  them in the bench via `__workers` on a CPU-throttled context (CDP `Emulation.setCPUThrottlingRate` 4) before tuning
  the grace.

### F-3 (Info): cache memory stays bounded

- **What changed:** `multiSolved` is now 24 main + 16 probation entries (`src/lib/worker.ts:54`), and every drill solve
  is stored (origin/main skipped random-stack spots).
- **Size:** structured size of one entry (`qa/scripts/drill2-perf-entry-size.mts`): 8-max full solve with EVs 177 KB,
  BTN sub-game 49 KB. Worst case is ≈ 40 × 0.25 MB ≈ 10 MB of worker heap at 9-max: fine on every target device.
- **Helpers:** the 1-helper cap at `deviceMemory ≤ 4` and base-once (F-6: 13–16.6 MB → 0.54 MB cloned per solve) reduce
  the helpers' share. The second worker is released after 60 s idle (`compute.ts:40`). No unbounded structure was added.
  `debouncedStore` keeps at most one thunk per key.

### F-4 (Low, unconfirmed): one satellite first hand never appeared within 120 s

- **Where:** `bench/app.bench.mjs` main loop (B-58 satellite case).
- **What happened:** full app run #1 failed with `waitForFunction` timeout 120 s waiting for the first satellite hand.
  This was under load around 3–4 from parallel agents. Which run it was, and what the page showed, were not recorded.
- **Not reproduced** in 13 later branch runs:
  - 5 main-loop satellite runs (run #2);
  - 25 satellite 1 s-cadence contexts (run #2);
  - 4 standalone A/B runs, with origin/main also 4 / 4.
- **Possible causes:**
  - a status message that never clears, for example an error or "no spot found" text (the bench waits for no
    `[role=status]`);
  - a solve that hung.
- **Done in this round:** the satellite case now reports the page's status text and run index on timeout
  (`bench/app.bench.mjs`, satellite `ready()`).
- **Proposed next step:** the tester repeats the satellite start ~20× on the branch with the cancel / second-worker
  paths in play (Chia lại during the first satellite solve). That was not covered here.

### F-5 (Low): bundle headroom is almost gone

- **DrillTab.js** is at 99.7% (raw) and 99.9% (gz) of its budget after the debounced-writes change. The next DrillTab
  feature needs a lazy split or a written re-base.
- **index.js gz** is at 97.6% (+0.33 KB gz vs origin/main from the compute.ts coop kinds, deviceMemory, second-worker
  idle and workerClient coop code).
- **Re-bases checked:**
  - `worker.js` 10.2 / 4.8 = 1.15 × 8.90 / 4.16. The growth is +1.07 / +0.54 KB vs origin/main, not the ≈ 0.2 KB the
    spec expected. It is real: cancellableQueue, CancelledError, the MessageChannel yield, solveCache, cachedSolve, and
    `idleTimer`, which sits in the worker chunk because icmPool imports it from there. I checked the built chunk for dead
    code: none. Acceptable, since the chunk is off the first-paint path.
  - `icmPool.js` 3.7 / 2.0 = 1.15 × 3.20 / 1.74: the shared workerClient coop code plus the own loop. Acceptable.

### F-6 (Info): budget FAILs in this run that are not regressions

- **app.drill.next.field.1s.p90 694 ms:** the random field-stack spots fail on origin/main too (A/B: 13 / 96 slow waits
  on main vs 6 / 96 on the branch).
- **app.drill.redeal.cancel 3,025 ms:** origin/main 3,127 ms interleaved. The wait is dominated by the new spot's cold
  solve, so spec AC A-4 (≤ 3,000 ms) cannot be met reliably on this host by either build.
  - Suggestion for the PM: re-state AC A-4 as "within 10% of origin/main interleaved" plus "0 new Workers", which is what
    the change controls.
- **drill.payoffs.pull3.model.max:** fails on this host; it is unchanged code and failed in DRILL-1 too.
- **app.nashChart.onDemand.6max:** host (see the table).
- **Core FAILs** (evaluator, equity, push/fold, ICM, multiway, nashChart, preflop.grid.decode, drill.spot): host
  contention. Those modules are unchanged by the diff; alloc control +89%.

## Optimizations done

None: this round was read-only for `src/`. The F-1 fix is local and safe (it restores the origin/main covering-hit rule
and adds a stub test). It is proposed for the fixer, with these acceptance numbers:

- "Drill lại" A/B worst first hand ≤ origin/main;
- `app.drill.table.rotate.*` unchanged;
- the rotation unit test still ≤ 16 solves.

## Bench / QA files added or changed (this round)

- `bench/app.bench.mjs`: the satellite case reports the page status on a 120 s timeout (F-4).
- `qa/scripts/drill2-perf-cadence-ab.cjs`: 1 s cadence A/B (field / icm / mid), two builds interleaved.
- `qa/scripts/drill2-perf-sat.cjs`: satellite first hand + next hands A/B, with stall diagnostics.
- `qa/scripts/drill2-perf-replay-ab.cjs`: "Drill lại" first replay hand A/B.
- `qa/scripts/drill2-perf-fullsolve.mts`: sub-game vs full solve cost (F-1).
- `qa/scripts/drill2-perf-entry-size.mts`: cache entry size (F-3).
- `qa/reports/DRILL-2/bench-results.json`: this round's results (core run under load + app run #2).
