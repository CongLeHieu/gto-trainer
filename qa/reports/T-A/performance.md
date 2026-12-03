# T-A performance review: levels, session report, replay

Branch `feat/T-trainer-phase2` (worktree `/home/user/wt-T-trainer`, HEAD `cad641f`). Spec: "## Next" in `docs/BACKLOG.md`.
Run: `BENCH_PREV=B-6-fix npm run bench -- T-A-perf`. The full table is in `qa/reports/T-A-perf/bench-results.json`.
The developer's own run on the same code is `qa/reports/T-A/bench-results.json`.
Preview port 4176.

## Host caveat (read first)
This run went to a freshly booted VM, and that VM is much slower on code T-A does not touch:
- `evaluator.7card` −26%;
- `nashChart.build.*` +28–31%;
- `pushfold.solve.*` +10–40%;
- every `icm.*` +21–54%.

The developer's run of the same commit matched B-6-fix within noise (evaluator 8.06 M/s vs 7.99 M/s; nashChart 9-max 49.6 s vs 50.2 s). So the blanket ">10% REGRESSION" flags on CPU-bound benchmarks come from the host, not from T-A. Do not re-baseline time budgets from this run. The real T-A deltas are the bundle sizes and the new benchmarks, and those are deterministic.

## Benchmarks (T-A-relevant rows)
| benchmark | value (this run) | budget | previous (B-6-fix) | delta | T-A dev run | status |
|---|---|---|---|---|---|---|
| evaluator.7card (host control) | 5,899,433 ops/s | ≥ 4,500,000 | 7,992,210 | −26.2% (host) | 8,059,847 | ok |
| nashChart.build.9max.bb (host control) | 65,808 ms | ≤ 80,000 | 50,181 | +31.1% (host) | 49,600 | ok |
| drill.generate.9max.icm.pko.bubble | 0.98 ms | ≤ 2.00 | 0.55 | +80.5% (host) | 0.44 | ok |
| drill.spot.8max.chipEV.early | 1,597 ms | ≤ 3,000 | 1,087 | +46.9% (host) | 1,510 | ok |
| drill.spot.9max.icm.pko.bubble | 5,993 ms | ≤ 8,000 | 4,462 | +34.3% (host) | 4,787 | ok |
| drill.spot.9max.icm.pko.bubble.p90 | 14,012 ms | ≤ 8,000 | 9,865 | +42.0% (host) | 9,564 | **FAIL** (known, B-22) |
| drill.report.1000 | 1.85 ms | ≤ 10 | — (new) | — | 1.61 | ok |
| drill.replay.rebuild10 (new, this review) | 1.29 ms* | ≤ 10 | — | — | — | ok |
| app.drill.firstSpot | 1,332 ms | ≤ 3,000 | 1,318 | +1.1% | 1,334 | ok |
| app.drill.firstSpot.tbt | 0 ms | ≤ 50 | 0 | — | 0 | ok |
| app.drill.next (dealing moved to show time) | 13.9 ms | ≤ 500 | 9.8 | +41.8% (host; abs. +4 ms) | 11.6 | ok |
| app.drill.next.icm | 17.6 ms | ≤ 500 | 16.3 | +8.0% | 13.1 | ok |
| app.drill.report.open (chunk cold) | 68.9 ms | ≤ 300 | — (new) | — | 61.1 | ok |
| app.tab.Trainer.tti | 51.0 ms | ≤ 150 | 44.5 | +14.6% (host) | 43.0 | ok |
| bundle.DrillTab.js.raw | 32.47 KB | ≤ 32.80 | 28.49 | +14.0% (feature) | 32.47 | ok (0.33 KB left) |
| bundle.DrillTab.js.gzip | 12.55 KB | ≤ 12.60 | 10.97 | +14.4% (feature) | 12.55 | ok (**51 B left**) |
| bundle.SessionReport.js.raw / gzip | 7.84 / 3.30 KB | ≤ 9.0 / 3.8 | — (new) | — | same | ok |
| bundle.DrillHistory.js.raw / gzip | 1.92 / 0.83 KB | ≤ 2.2 / 0.95 | — (new) | — | same | ok |
| bundle.pushfoldMulti.js.raw (worker) | 15.53 KB | ≤ 14.00 | 12.78 | +21.5% | 15.53 | **FAIL** (pre-existing on main, F-1) |
| bundle.pushfoldMulti.js.gzip (worker) | 6.93 KB | ≤ 6.00 | 5.81 | +19.2% | 6.93 | **FAIL** (pre-existing on main, F-1) |
| bundle.drill.js.raw / gzip (worker) | 11.66 / 5.55 KB | **none** | — | — | same | unbudgeted (F-1) |
| bundle.worker.js.raw | 7.38 KB | ≤ 8.00 | 7.21 | +2.4% | 7.38 | ok |
| bundle.index.js.gzip | 60.67 KB | ≤ 65 | 60.39 | +0.5% | 60.67 | ok |
| bundle.index.css.gzip | 2.52 KB | ≤ 2.90 | 2.46 | +2.4% | 2.52 | ok |

\* `drill.replay.rebuild10` was added to `bench/core.bench.ts` with a budget in `bench/budgets.json` during this review. Its value comes from the same computation in `bench/ta-review.scratch.ts` and will appear in the next full run.

Budget failures: 3. These are the p90 drill solve (known, B-22) and `bundle.pushfoldMulti.js` raw and gzip (F-1, not caused by T-A).

### Review micro-benchmarks (`bench/ta-review.scratch.ts`, one-off, same slow host)
| measurement | value |
|---|---|
| replay item solve, 9-max ICM PKO bubble (seeds 100–103) | 5,827 / 6,299 / 6,378 / 7,349 ms |
| replay item solve, 8-max chipEV early (seeds 100–103) | 1,053 / 1,237 / 1,443 / 1,472 ms |
| replaySpot rebuild per item | 0.12–1.6 ms |
| rebuilt game == original game (`gameKey`), settings unchanged | 4/4 ICM, 4/4 chipEV |
| sessionReport, 1,000 records (typical / all mistakes in one spot) | 1.30 / 1.73 ms |
| sessionReport, 10,000 records | 13.7 ms |
| replaySpot × 10 (worst list) | 1.29 ms |
| level state JSON written per counted answer | 1,391 B; adaptStep + stringify 7 µs |
| deal at show time, Cấp 1 (clearClasses) / Cấp 2 (dealHand) | 9.3 µs / 5.2 µs |
| signed-out history write per answer (B-6, for scale) | 500 records = 237 KB JSON, stringify 0.9 ms |

## Findings

### F-1 (medium; budget FAIL, pre-existing on `main`): the worker loads all of `drill.ts` + `tournament.ts` for an 8-line function
- **Where:** `src/lib/worker.ts:95` does `import('./drill')` only to get `pickDrillNodes` (`src/lib/drill.ts:303`).
- **Effect:** the worker's `drill` request pulls in two things it does not need:
  - a 11.66 KB raw / 5.55 KB gz chunk `bundle.drill.js`, which has no budget;
  - `drill.ts`'s dependency `tournament.ts`, which Rollup moves into the shared worker chunk `bundle.pushfoldMulti.js` (12.78 → 15.53 KB raw, 5.81 → 6.93 KB gz). That is the budget failure.
- **Verified on main:** `origin/main` (00228c6) and the B-6 merge (8c2715c) both build a byte-identical `pushfoldMulti-ClyqvkSd.js` of 15,904 B.
  - The growth came in the B-6 code-review / simplify commits, after the B-6-fix bench (010a37b, which notes "no drill chunk in the worker").
  - T-A did not cause it.
- **Cost:** the first drill spot in a fresh worker downloads and parses about 14.4 KB raw / 6.7 KB gz of extra JS. Scale is not affected; this is a budget and hygiene issue.
- **Proposed fix (preferred over re-baselining):**
  - move `pickDrillNodes` into `src/lib/study.ts`, which the worker already loads for `studyReport`;
  - re-export it from `drill.ts` so that no caller changes;
  - have the worker take it from `./study`.

  I proved this on a scratch copy of HEAD (src in the worktree not edited):

  | worker chunk | before | after |
  |---|---|---|
  | `pushfoldMulti.js` | 15.53 / 6.93 KB | **12.78 / 5.81 KB** (within the existing 14 / 6 budget, equal to B-6-fix) |
  | `drill.js` | 11.66 / 5.55 KB | **gone** |
  | `worker.js` | 7.38 KB | 7.21 KB |
  | `DrillTab.js` / `index.js` | 32.47 / 181.13 KB | unchanged |

  `tsc` passes and `vitest` passes 524/524. The behaviour is identical (a pure function moved).
- **Only if the fix is not taken:** re-baseline `bundle.pushfoldMulti.js` to 18.0 / 8.0 KB (1.15×) and add `bundle.drill.js` 13.4 / 6.4 KB. I do not recommend this: it pays 6.7 KB gz for nothing.

### F-2 (medium): DrillTab chunk headroom is 51 B gzip, and T-B is next
- **Where:** `bench/budgets.json` `bundle.DrillTab.js.gzip` ≤ 12.6 KB; measured 12.5498 KB.
- **Composition** (rendered, pre-minify): `DrillTab.tsx` 34.3 KB, `drill.ts` 15.5 KB, `drillLevel.ts` 2.8 KB, `DrillStatsLine.tsx` 2.2 KB.
- **Where it breaks:** package T-B adds the RNG roll and mixed-hand grading, the timebank, two more levels and new copy, all in DrillTab. Any of these alone exceeds 51 B, so the budget fails on the first T-B commit.
- **The budget is already shaping the code in a perf-negative way:**
  - `DrillHistory.tsx` was split into a 0.83 KB gz lazy chunk only to stay under the budget;
  - the history panel renders on every Drill view, so this split adds a second, serial request (an extra round trip) for less than 1 KB, without a visible benefit.
- **Proposed sustainable fix: split what is not needed for the first paint, and prefetch it.**
  1. Make a lazy `DrillFeedback` chunk containing `Feedback`, `MiniGrid` and `explainDecision`.
     - Minified standalone gz estimates: 0.73 + 0.47 + 1.0 KB, so about 1.3–1.8 KB saved inside the chunk.
     - `explainDecision` must move out of `drill.ts` into its own module (for example `drillExplain.ts`), because Rollup does not split a module.
     - Kick off the import from `land()` when the first spot is shown, so the chunk is cached long before the first answer. There is no waterfall at feedback time.
  2. Then fold `DrillHistory` back into DrillTab, or keep it but import it in parallel (`import()` at module top) instead of on render.
  3. After the split, re-base `bundle.DrillTab.js` at 1.15× of the new measured size, add `bundle.DrillFeedback.js` at 1.15×, and record it in `_doc`.
- **Alternative if T-B cannot take the split:** re-baseline DrillTab to 1.15× of the current measured size (37.3 / 14.4 KB), justified like this:
  - `app.tab.Trainer.tti` is 43–51 ms vs a 150 ms budget;
  - `app.drill.firstSpot.tbt` is 0;
  - about 2 KB gz is about 1 ms of parse on this host.

  This must be an explicit PM decision, because the T-A spec says not to raise existing budgets.

### F-3 (medium): replay costs one full uncached solve per item, and the same game is solved several times
- **Where:**
  - `src/components/DrillTab.tsx` `produce()` (diff hunk `@@ -97,33 +142,72`): one `drill` request per item, `count: 1`, `cache: false`;
  - `src/lib/drillReport.ts:223` (`spotKey` includes the hand).
- **Complexity:** there is one solve per replayed mistake.
  - Measured on this host: 1.05–1.47 s for chipEV 8-max, and 5.8–7.3 s for 9-max ICM PKO bubble (B-22 tail: about 10–14 s).
  - Normal ICM drilling amortises one solve over 3 hands (`handsPerSolve`). A replay gets 1 hand per solve, so its waits are about 3× longer.
- **Where it breaks:**
  - The first replay item has no pre-solve: after "Drill lại" the user waits a full solve, 6–14 s for an ICM spot.
  - After that, "one ahead" only hides the solve if the user takes longer than the solve on each spot. With ICM spots at about 6 s and a quick answer plus feedback of about 3–5 s, each item stalls 1–3 s, and 5+ s on tail spots.
  - "Drill lại" also aborts the run, which restarts the shared worker (DrillTab header comment). The pre-solved normal spot is lost and the worker init is paid again. The spec requires this, so it is noted only.
- **Avoidable work:**
  - With unchanged settings, the rebuilt game has the same `gameKey` as the original (4/4 in both configs).
  - Mistakes from one ICM solve (3 hands per solve) are separate worst-list entries, because the dedupe key includes the hand. Each is re-solved from scratch.
- **Proposed fix:**
  - In `produce()`, group the remaining replay items by `gameKey(item.spot.game)`.
  - Send one `drill` request per group with all of its nodes and `count = nodes.length`.
  - Map the returned reports back by `r.node`. An item whose node is missing is skipped, as today.
  - The cost becomes one solve per distinct game, which for ICM sessions saves up to 2/3 of the replay solves.

  Correctness is unchanged: it is the same solve, the same `STUDY_SOLVE` options and the same node report. Proof would be the existing `replaySpot` round-trip tests plus a test that two items with an equal game yield one request.
- **Optional:** the progress line could say "Đang giải tình huống (Drill lại)" so that the first long wait is explained.

### F-4 (low): the report recomputes on every answer while the current-session report is open
- **Where:** `src/components/SessionReport.tsx:45-46`. `records` is `st.session`, a new array per answer, so both memos rerun: `sessionReport` plus `replaySpot` × 10.
- **Cost:**
  - 1.3 + 1.3 ms per answer at 1,000 decisions;
  - 13.7 + 1.3 ms at 10,000. The in-memory session is unbounded, but 10k decisions in one tab is unrealistic.
  - Worst case (every record a mistake on one spot, so 1,000 `JSON.stringify` dedupe keys): 1.73 ms.
- **Action:** none needed. `drill.report.1000` (≤ 10 ms) and the new `drill.replay.rebuild10` (≤ 10 ms) guard it.

### F-5 (low): localStorage level writes per decision
- **Where:** `src/components/DrillTab.tsx` `setLevelState` (diff hunk `@@ -74,6 +102,23`), called from `answerSpot` when `adaptStep` returns a new state.
- **Cost:**
  - one `setItem` of 1.39 KB (30-entry window) per counted answer; with Tự động off it still writes;
  - no write for Tự chọn or replay answers (`adaptStep` returns the same object);
  - `adaptStep` + stringify takes 7 µs;
  - the state is read once per key (`loadLevel` in `useLayoutEffect`).
- **For scale:** the existing signed-out history write (B-6) is 237 KB, plus 0.9 ms stringify, per answer. That one would be the place to optimise, for example by debouncing or by writing on `visibilitychange` / `pagehide`. Not urgent.
- **Action:** none for T-A.

### F-6 (low; DB scale): `loadDrillSession` has no `session_id` index and is never cached
- **Where:** `src/lib/db.ts` `loadDrillSession` (`.eq('session_id', id).order('created_at').limit(1000)`); `supabase/schema.sql:126` (only `drill_decisions_user_idx (user_id, created_at desc)`).
- **Complexity:**
  - RLS adds `user_id = auth.uid()`, so the planner walks `drill_decisions_user_idx` over all of the user's rows and filters on `session_id`. That is O(rows of the user) per report open, not O(rows of the session).
  - It is fine today. At 100k+ decisions per heavy user, each open becomes a full per-user index scan with heap fetches.
- **Payload:** about 474 B per row (spot jsonb 227 B), so a 1,000-row cap is about 0.47 MB and a typical 50–100 decision session is 25–50 KB. This is negligible against Supabase free-tier egress.
- **Repeated reads:**
  - `SessionReport` is keyed by session id and holds the rows in component state, so every reopen refetches.
  - "Báo cáo" on the history row of the **current** session, signed in, goes to the DB (`openReport`: `uid ? { id }`) even though the records are in memory.
- **Proposed fix:**
  - **Client (no DDL):** in `openReport`, use `{ current: true }` when `id === store.sessionId`, and keep a small per-id cache (Map, last 5) of loaded sessions.
  - **DB (later package; the T-A spec forbids DDL):** `create index if not exists drill_decisions_session_idx on public.drill_decisions(user_id, session_id, created_at);`. It is idempotent and needs no grants.
- `drill_decisions` itself is unbounded per user (B-6). Retention or rollup should be tracked with the 500 MB free-tier budget: about 0.5 KB per row is about 1M decisions.

### F-7 (info; known, B-22): first ICM drill spot p90 is over the 8 s spec limit
- **Values:** `drill.spot.9max.icm.pko.bubble.p90` is 14.0 s on this (slow) host, 9.56 s in the developer's run of the same code, and 9.87 s at B-6-fix. T-A does not change the solver.
- **Why it matters more now:** T-A makes the tail more visible. A replay of an ICM bubble mistake pays it per item, without the 3-hands-per-solve amortisation (F-3).
- **Next step:** B-22 options (ICM payoffs computed in parallel across workers, or a runtime spot pool in IndexedDB) remain the fix.

### F-8 (info): the dealing move to show time is free
- Cấp 1 dealing is 9 µs (`clearClasses` = `hardClasses` + a Set over 169 classes) and Cấp 2 is 5 µs.
- `app.drill.next` is 11.6 ms in the developer's run and 13.9 ms here (host), against a 500 ms budget.
- `app.drill.next.icm` is 13–18 ms.
- Within spec.

## Optimizations done
- None in `src` (not allowed in this review). F-1's fix is proven on a scratch copy; the numbers are under F-1.
- Bench:
  - added `drill.replay.rebuild10` to `bench/core.bench.ts`, with a budget of ≤ 10 ms in `bench/budgets.json` and a `_doc` note;
  - added `bench/chunk-modules.config.mjs`, a one-off build config that prints the modules of each chunk (main and worker graphs). Usage is in its header;
  - added `bench/ta-review.scratch.ts`, the one-off micro-benchmarks above.

## Recommended actions (for the fixer / PM)
1. **F-1:** move `pickDrillNodes` into `study.ts`. This clears the pushfoldMulti budget failure without a re-baseline.
2. **F-2:** decide before T-B: either the DrillFeedback lazy split plus a re-baseline at 1.15× of the new size, or an explicit DrillTab re-baseline.
3. **F-3:** group replay solves by `gameKey`. Small, local, and correctness-neutral.
4. **F-6:** current-session shortcut and a per-id cache now; the `session_id` index in the next DDL-allowed package.
5. Rerun `npm run bench` on a quiet host before any time-budget change. This run's CPU-bound deltas are host noise (see the caveat).
