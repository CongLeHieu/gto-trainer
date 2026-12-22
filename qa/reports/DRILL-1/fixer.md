# DRILL-1 fixer report

Worktree `/home/user/wt-drill`, branch `claude/project-thread-oh2mth` (base 3de1337). Reports: `tester.md`, `poker-critic.md`, `reviewer.md`, `performance.md` in this folder. Decisions came from the orchestrator (honour the hero-range label; ICM + PKO wording; defer list below).

## Findings

| ID | Status | Files changed | Regression test |
|---|---|---|---|
| P-1 (major) "ICM (gần chipEV)" shown in PKO events; PKO missing from the Cấp 1–3 descriptions | fixed | `src/lib/drill.ts` (`modeLabel(mode, stage, bounty)`: "ICM + PKO" whenever bounties are on), `src/lib/drillLevel.ts` (`stageText` is now the stage name only; `levelDesc` adds "(ICM + PKO)" at every level in a bounty event, "(ICM gần chipEV)" at Cấp 1 otherwise, else "(ICM)"), `src/components/DrillRun.tsx` (spot summary passes `!!spot.game.bounty`), `qa/scripts/smoke.cjs` (Cấp 1 GG hand reads "ICM + PKO", not "gần chipEV") | `tests/drill1-fix.test.ts` "P-1" (20 GG Cấp 1 spots, plus a freezeout keeping "ICM (gần chipEV)"); `tests/drill1-field.test.ts` modeLabel + levelDesc cases. The old `levelDesc(1, pko)` expectation encoded the bug and was updated. |
| T-1 / P-2 (major) the drilled hero stack is outside "Stack của bạn từ … đến … bb" | fixed (honour the label) | `src/lib/drillField.ts`: `FieldDraw` carries `heroRange`; `fieldCandidates` keeps other nodes only when their hero stack is in that range. Fewer hands per solve are covered by the buffer (see F-1). | `tests/drill1-tester-edge.test.ts` "QA DRILL-1 T-1" (4 cases, unchanged, now pass) |
| T-2 (minor) Cấp 3 ↔ 4 keep each other's queued FT-bubble / final-table hands | fixed | `src/lib/drillPolicy.ts`: `policyAllows` tells the FT bubble (`playersLeft > seats`, the `spotStageLabel` rule) from the final table and matches the policy stage's `ftBubble` | `tests/drill1-tester-edge.test.ts` "T-2" (unchanged, now pass); `tests/drill1-field.test.ts` policyAllows: the test helper now passes `settings.playersLeft`, with Cấp 3 / 4 positive and negative cases (the old line accepted a plain final-table spot at Cấp 3, which was the bug) |
| T-3 (minor) small satellites at Cấp 3–4 drill field spots; 100-runner 9-max "ITM" is really the bubble | fixed | `src/lib/drillLevel.ts` `levelStages`: in a satellite event, Cấp 2–4 always draw the satellite bubble (when valid), matching the "bubble satellite" level copy and spec AC 3 | `tests/drill1-tester-edge.test.ts` "T-3" (unchanged, now pass); existing 100-runner satellite test still passes |
| T-4 (minor, UX) disabled stack inputs show the draft range, not the level's | fixed | `src/components/DrillTab.tsx`: when locked, the inputs show `LEVEL_POLICY[level].hero` | `qa/scripts/smoke.cjs` "Cấp 1 stack inputs show the level range 10–15"; `tests/drill1-fix.test.ts` "T-4" pins the level ranges |
| P-3 (minor) stale model copy | fixed | `src/components/DrillTable.tsx:64` → "Mô hình tự động: chipEV ở đầu giải, ICM từ giữa giải."; `src/components/DrillTab.tsx` config summary uses `modeLabel` (mid → "ICM (gần chipEV)", PKO → "ICM + PKO"; chipEV keeps ", PKO") | covered by the P-1 modeLabel tests (UI copy) |
| R-1 (major) concurrent drill jobs interleave in the worker | fixed | `src/lib/serial.ts` (new `serialQueue`); `src/lib/worker.ts`: `pushfoldMulti`, `study` and `drill` requests go through one FIFO (equity / icm / preflop stay direct); `src/components/DrillRun.tsx`: a new job counts `expectedHands(config, level)` (the mode's `handsPerSolve`) instead of 1 | `tests/drill1-fix.test.ts` "R-1" (a task that yields to the event loop is not interleaved; errors stay per task) and `expectedHands` cases |
| R-2 (minor) a drill sub-game solve evicts a fuller cached solve | fixed | `src/lib/pushfoldMulti.ts` `cachedSolveFrom`; `src/lib/worker.ts` `multiSolve`: a solve that will be stored starts at most at the cached entry's `fromSeat`, so the stored entry is always a superset | `tests/drill1-fix.test.ts` "R-2" |
| R-3 (minor) stale hands count toward the buffer after a level change | fixed | `src/components/DrillRun.tsx`: `prefetch()` drops hands that no longer fit (`fits`) before counting, and a `levelStore` subscription calls `prefetch()` on every level change (answer or Độ khó select); `src/components/moduleStore.ts` exposes `subscribe` | `tests/drill1-fix.test.ts` "R-3" (demotion with call hands queued starts a Cấp 1 job without Tiếp; fails on the old DrillRun) |
| R-4 (minor) one failed background job stops prefetching | fixed | `src/components/DrillRun.tsx`: a transient background failure (not a `DrillSetupError` / abort) is retried once; a second failure in a row (or a setup error) is latched as before and shown when the queue runs dry; a successful job resets the counter | `tests/drill1-fix.test.ts` "R-4" (fails on the old DrillRun) |
| F-1 (medium) satellite drill at a 1 s cadence: p90 over 500 ms | fixed (measured below) | `src/components/DrillRun.tsx`: (1) `bufferHands`: 6 hands (`DEEP_BUFFER_HANDS`) for ICM runs and satellite events, 3 for chipEV and "Bàn của tôi"; (2) the buffer counts a job in flight at the run's mean hands per solve when it is under `handsPerSolve` (field tables now give 1–2 hands, T-1); (3) `dualSolver`: a satellite run on ≥ 4 cores solves the second job in flight on a second interactive worker (`computeSecond` in `src/lib/compute.ts`, started on first use). Satellite games are 50x under `POOL_MIN_STATES`, so the ICM helper cores are idle there; probe: one thread gives ~0.6 hands/s vs ~0.75 needed. Buffer alone (try 1) passed 2 of 3 runs; the second worker made it pass every run. | `tests/drill1-fix.test.ts` "pure parts" (`bufferHands`, `needsPrefetch` with a buffer), "F-1" (`dualSolver`), "the buffer counts a job at the run's mean" (fails on the old DrillRun) |
| F-4 bundle.study.js gz over by 9 bytes; bundle.worker.js 7 bytes left | fixed (written reason) | The bodies of the worker's `study` and `drill` requests moved into `src/lib/study.ts` (`studyReports`, `drillReports`); one shared `onProgress` in the worker. worker.js 7.99 → 7.83 KB raw (3.62 KB gz) with the FIFO added. study.js 8.50 / 4.10 KB, re-based to 9.8 / 4.75 KB with the reason in `bench/budgets.json` `_doc_drill1fix` (code moved there on purpose, worker-only chunk, off the first-paint path) | bundle ids (deterministic) |
| F-5 moduleStore budget key renamed | fixed | `bench/budgets.json`: `bundle.moduleStore.js.*` → `bundle.pushfoldMulti.2.js.*` (same 6.6 / 3.2 KB; measured 5.35 / 2.53 KB) | bundle ids |
| P-4, P-5, P-6, P-7, R-5, R-6, F-2 (split3 model), F-3, F-6, F-8 | deferred to DRILL-2 | `docs/BACKLOG.md` "DRILL-2 additions deferred from the DRILL-1 QA round" | — |
| F-7 (info), poker-critic Ideas 1–5 | no action (info / ideas) | — | — |

Tester tests: `tests/drill1-tester-edge.test.ts` is unchanged; its 8 failing tests (T-1 ×4, T-2 ×2, T-3 ×2) now pass by code changes. No tester test encoded the rejected "change the label" option.

Changed existing tests (not weakened):
- `tests/drill1-field.test.ts`: the `levelDesc(1, pko)` expectation ("gần chipEV" in a PKO event) was the P-1 bug.
- `tests/drill1-field.test.ts`: the policyAllows helper now carries `settings.playersLeft` (required by the T-2 fix), and Cấp 3 / 4 FT-bubble cases were added.
- `tests/drill1-speed.test.ts`: the compute mock exports `pageCores` (DrillRun imports it now).

## Measured (4 vCPU container, quiet host, `BENCH_ONLY=drill1 node bench/app.bench.mjs`, 24 hands, budget p90 ≤ 500 ms)

| id | before (3de1337) | after: run 1 / 2 / 3 | final run |
|---|---|---|---|
| app.drill.satellite.next.1s.p90 | 785 ms (max 8,158, 3/24 > 500); perf: 1,356 / 935 / 1,474 | 15 / 14 / 15 ms (max 25 / 1,304 / 19) | 18 ms (max 23) |
| app.drill.next.icm.1s.p90 | 21 ms | 25 / 19 / 21 ms (max 33 / 20 / 22) | 19 ms (max 985, ≤ 2,000) |
| app.drill.next.field.1s.p90 | 17 ms | 16 / 23 / 17 ms (max 23 / 429 / 21) | 20 ms |
| app.drill.next.mid.1s.p90 | 21 ms | 19 / 24 / 18 ms | 23 ms |
| app.drill.firstSpot.bubble (median of 3) | 2,601 ms | 1,903 / 782 / 1,930 ms | 1,968 ms |

The final run is after the last two small edits (table runs stay on one worker; the yield mean ignores stale generations). The T-1 fix alone (fewer hands per solve) made `next.field.1s` flaky (p90 950 / 647 ms in 2 of 6 runs) before the deep ICM buffer and the mean-yield counting; with them the field case passed 3 of 3. Intermediate runs: satellite with the 6-hand buffer only: 353 / 17 / 2,515 ms; plus the second worker: 16 / 388 / 13 ms; plus the mean-yield counting: 13 / 18 / 20 ms.

## Checks

- `npx tsc -p .`: pass
- `npm test`: pass (72 files, 1,237 tests)
- `npm run build`: pass. Bundles (KB raw / gz, bench method): worker 7.83 / 3.62 (≤ 8 / 4), study 8.50 / 4.10 (≤ 9.8 / 4.75, re-based), DrillRun 16.40 / 7.09 (≤ 17.9 / 7.75), DrillTab 40.66 / 15.40 (≤ 41.6 / 15.7), drillField 1.93 / 1.07, pushfoldMulti.2 5.35 / 2.53, index 180.0 / 60.2
- `qa/scripts/smoke.cjs` against `vite preview --port 4173`: 146/146 pass (preview stopped afterwards)
- Not run by this agent: `/code-review --fix`, `/simplify`, `/security-review` (orchestrator slash commands), full `npm run bench` (only the drill ids).
