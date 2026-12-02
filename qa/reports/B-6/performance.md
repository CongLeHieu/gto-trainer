# B-6 performance review — tournament drill (feat/B-6-tournament-drills)

Run: `BENCH_PREV=B-5-simplify npm run bench -- B-6` (Playwright :4176), 3 runs on the QA container. Run 1 and run 3 overlapped other agents' vitest runs (load ~1.3-1.7 on 4 vCPU); run 2 was clean. Saved results (`qa/reports/B-6/bench-results.json`) = run 3. B-6 does not touch the settings, payouts or ICM code, so the micro-bench "regressions" listed under Noise are host contention, not code changes.

## Benchmarks (B-6 relevant)

| benchmark | run 3 (saved) | run 2 (clean) | budget | previous (B-5-simplify) | delta | status |
|---|---|---|---|---|---|---|
| drill.generate.9max.icm.pko.bubble | 0.47 ms | 0.37 ms | ≤ 2 | new | | ok |
| drill.spot.8max.chipEV.early (seed 3) | 1,189 ms | 1,242 ms | ≤ 3,000 | new | | ok |
| drill.spot.9max.icm.pko.bubble (seed 3) | 5,802 ms | 5,768 ms | ≤ 8,000 | new | | ok |
| **drill.spot.9max.icm.pko.bubble.p90** (new, slowest of 8 seeds; min 4.6 s, median 5.9 s) | **8,749 ms** | — | ≤ 8,000 | new | | **FAIL** (F-1) |
| app.drill.firstSpot (8-max chipEV) | 815 ms | 834 ms | ≤ 3,000 | new | | ok |
| app.drill.firstSpot.tbt | 0 ms | 0 ms | ≤ 50 | new | | ok |
| app.drill.next (chipEV, 3 s on the feedback) | 11 ms | 9 ms | ≤ 500 | new | | ok (chipEV only, see F-1) |
| bundle.DrillTab.js raw / gz | 24.47 / 9.42 KB | same | ≤ 27.8 / 11.1 | new | | ok |
| bundle.study.2.js raw / gz (new shared chunk) | 4.16 / 2.02 KB | same | ≤ 4.8 / 2.35 (added) | — | | ok |
| bundle.icm.2.js raw / gz (was bundle.display.js) | 3.02 / 1.57 KB | same | ≤ 3.5 / 1.8 (renamed) | 3.0 / 1.6 | 0% | ok |
| bundle.StudyTab.js raw / gz | 22.27 / 7.73 KB | same | ≤ 28.8 / 10.8 | 26.03 / 9.20 | −14% / −16% | ok (helpers moved to study.2) |
| bundle.index.js raw / gz | 180 / 60.4 KB | same | ≤ 200 / 65 | 179 / 60.0 | +0.6% | ok |
| bundle.index.css raw / gz | 8.03 / 2.46 KB | same | ≤ 9.5 / 2.9 | 6.41 / 2.10 | +25% / +17% REGRESSION (expected: drill styles) | ok |
| bundle.worker.js raw / gz | 7.16 / 3.23 KB | same | ≤ 8 / 4 | 6.84 / 3.16 | +4.8% / +2.3% | ok |
| app.firstLoad.tti | 90 ms | 98 ms | ≤ 300 | 79 ms | +14% / +24% | ok (F-5) |
| app.study.firstSolve | 831 ms | 816 ms | ≤ 3,000 | 814 | +2% | ok (run 1: 1,319, contended) |

Every other benchmark is within budget. Noise (code unchanged, not reproduced in run 2): settings.keystroke.N10000 +55%, payouts.generate.top20.N100000 +139% (run 2: −28%), payouts.parsePaste +32%, icm.tableField.N9.left1000 +39% (run 2: −10%), pushfold.matrix.retained 0.10 → 0.21 MB (GC timing), app.tab.Study.tti +13-31% (25 → 28-33 ms).

Spot cost by config (`qa/scripts/perf-B6-drill-dist.ts`, 8 seeds each, run 1 while the host was contended, so numbers run ~5-10% high):

| config (random per-seat stacks) | p50 | worst of 8 | null spots (retry) |
|---|---|---|---|
| 8-max chipEV early 5-15bb | 1.19 s | 1.28 s | 0 |
| 9-max ICM bubble 5-15bb | 5.5 s | 7.9 s | 0 |
| 9-max ICM PKO bubble 5-15bb | 6.2 s | 9.4 s | 0 |
| 9-max ICM final table 2-20bb | 0.59 s | 0.86 s | 0 |
| 6-max ICM ITM 5-15bb | 5.2 s | 5.6 s | 0 |

Profile (6-max ICM ITM): **89% of the time is the ICM DP (`icm.ts:120 dp`)**, computing the payoffs of the outcome stack multisets. The CFR iterations take ~5%. With random per-seat stacks nearly every outcome is a distinct multiset, so the solve hits `SOLVER_WORK_BUDGET` = 1.6e8 states (`pushfoldMulti.ts:717`, designed as "≈ 5 s worst case"). The drill hits that worst case on most bubble/ITM spots, while the Study tab rarely did. Final tables (no field) and chipEV stay cheap.

## Findings

**F-1 (high for ICM drills): bubble/ITM spots take 5-9 s and are not hidden by the pre-solve.** Files: `src/components/DrillTab.tsx:80` (one spot prefetched), `src/lib/pushfoldMulti.ts:717` (work budget). Scaling: ICM DP states ≈ distinct outcome multisets × 2^t × field tuples, capped at 1.6e8 per solve. The cost depends on field and payout depth, not table size.
- The first spot (≈ 6 s median, 8.7-9.4 s p90 for 9-max PKO bubble) is acceptable once per session behind the progress bar. It exceeds the 8 s ICM spec limit at p90, though; the new p90 bench fails.
- The next spot is not acceptable. A push/fold answer plus reading the feedback takes ~3-5 s, so the user waits **~1-6 s per hand** on every bubble/ITM configuration. The flow of a drill needs under ~0.5 s. `app.drill.next` (11 ms) only covers chipEV, where a 1.2 s solve fits inside the 3 s think time.
- Proposed fixes, all without changing the maths unless stated:
  1. **Solve once, drill several hands.** One solve already holds the reports of every open node (n−1) and every call node (n(n−1)/2). Deal 2-3 hands from different drillable nodes/seats of each solved spot (a cached `studyReport` costs 5-40 ms). That cuts the amortized solve per hand by 2-3x. Variety drops, so pair it with (2).
  2. **Prefetch depth 2 in a dedicated drill worker**, or 2 workers from the chartPool pattern on a 4-core client, for ICM configs. The pipeline then delivers one spot per solve/2 and stops competing with Study and Push/Fold (see F-2).
  3. **Parallel ICM payoffs (exact, same numbers).** The outcome payoffs do not depend on the strategy. Split the distinct multisets across the pool before CFR: about 3x on 4 cores, and it also helps Study and Push/Fold ICM solves. Prove it with identical `res` on fixed seeds.
  4. **Spot pools.**
     - A shipped pool only works for preset settings, because the payouts, field and ante come from the user's tournament settings. Size: the game plus the drillable node reports ≈ 2-3 KB/spot. 200 spots × 12 heavy ICM configs (bubble/ITM × 6/8/9-max × PKO) ≈ 6-7 MB raw (~2-3 MB gz) as lazy per-config chunks, plus ~4 h of offline CPU. That is heavy, and only worth it for the 2-3 most used presets.
     - Better: a **runtime pool in IndexedDB** keyed by `gameKey(settings+config)`, filled in the background (idle worker) and capped, e.g. 50 spots per key and 5 MB total. Repeat sessions start instantly and stay correct for custom settings.
  5. (Accuracy trade-off: needs poker-critic sign-off, not silent.) A drill-specific work budget of about 4e7, which gives about 1.5 s and a coarser field merge. Accept it only if hand grades agree with the full budget on ≥ 99% of (spot, hand) over ≥ 200 spots.
- Also add `app.drill.next.icm` (9-max PKO bubble, 3 s think time) to the app bench. Its budget of 500 ms will fail until (1)-(3) land.

**F-2 (medium): stale drill requests are never aborted. They delay the new spot and block the other tabs in the shared worker.** File: `src/components/DrillTab.tsx`.
- `prefetch()` (`:80-86`) sends its request without a signal.
- `start()` (`:105-116`) replaces `ctl` without aborting the old one, and only sets `nextJob = null`.
- `cancel()` (`:128-133`) aborts `ctl` but not the prefetch. The abort restarts the worker and re-sends the pending prefetch.

Scenario: on a bubble config the user changes the config ("Áp dụng") or cancels while a spot is solving. The new first spot queues behind up to 2 stale ICM solves, which can take **6-18 s** extra. After answering, the user opens Study or Push/Fold: their solve waits behind the prefetch for up to ~9 s.

Fix: give the prefetch its own AbortController, abort it and the old `ctl` in `start()` and `cancel()`, and abort the prefetch when the drill unmounts. Better: run the drill in its own worker, as in F-1 (2).

**F-3 (low): drill solves churn the shared solve cache.** File: `src/lib/worker.ts:36` (`lru(24)`), used by the `drill` branch at `:85-91`. Random-stack spots essentially never repeat, so every drill hand inserts an entry nobody will hit (with action EVs). A 24-hand session evicts all of the user's Study and Push/Fold solves. Fix: skip the cache for drill solves with random stacks (equal stacks do repeat, so keep those), or give the drill a separate small LRU of 2-4 entries.

**F-4 (low now, medium at scale): Supabase grows by one row per decision with no retention.** Files: `src/lib/db.ts` `saveDrillDecision`, `supabase/schema.sql` `drill_decisions`.
- Size and growth: each decision is one INSERT of about 430 B JSON. With the tuple, the jsonb `spot` (≈ 60% of the row), the pkey and the `(user_id, created_at desc)` index, that is ≈ 0.5 KB per decision. The 500 MB free tier holds ≈ 1M decisions: 100 daily users × 200 hands ≈ 10 MB/day, so the tier is full in ~7 weeks.
- Request rate: 1 POST per hand, about 1 every 3-5 s per active user. That is fine.
- Reads are fine: 1000 rows × ~100 B on tab open, the `spot` column is not selected, and the RLS `(select auth.uid())` plus the index covers `order by created_at desc limit`.
- Fixes:
  - Retention: keep the newest ~5k rows per user, via a trigger delete or the nightly job.
  - Shrink `spot`: store n, stacks and bounties in a compact array form, or the seed + config hash.
  - Optionally batch the inserts (every 10 decisions, flushed on session end or `visibilitychange`).

**F-5 (low): the default tab now loads the drill chunks on first visit.** File: `src/components/TrainerTab.tsx:15,20` (Trainer is the default tab and drill the default mode).
- First visit adds a second fetch step: DrillTab 9.4 + study.2 2.0 + pushfoldMulti.2 2.4 + icm.2 1.6 ≈ **15.4 KB gz** on top of the 60 KB index.
- `app.firstLoad.tti` went from 79 to 90-103 ms. The header renders before the lazy chunk arrives, so part of that is noise (the saved100k variant measured 52-100 ms).
- Acceptable. If needed, add `<link rel=modulepreload>` for DrillTab, or keep the RFI-free drill shell in index.

**F-6 (info): local history and CSS are fine.**
- Signed-out history: 500 records ≈ 209 KB in localStorage. Each decision does parse + validate + append + stringify in ≈ 1.1 ms on the main thread, and `historySummary` over 1000 rows takes 0.2 ms.
- Signed-in `rows` grow by 1 per hand above the 1000 loaded. Unbounded, but negligible.
- index.css grew by 1.6 KB raw / 0.36 KB gz, loaded eagerly. Its budget was raised to 9.5 / 2.9 (≈ 1.18x).

## Changes made (bench/ and qa/ only)
- `bench/core.bench.ts`: added `drill.spot.9max.icm.pko.bubble.p90`, the slowest of 8 seeds. The single-seed case (seed 3, 5.8 s) hid the 8.7-9.4 s tail.
- `bench/budgets.json`:
  - budget for the new p90 case: 8 s, the ICM spec limit. It fails until F-1.
  - `bundle.display.js` renamed to `bundle.icm.2.js`, because Rollup flipped the chunk name back; the budget is carried over.
  - new `bundle.study.2.js` budget (4.8 / 2.35 KB, 1.15x).
  - `_doc` updated.
- `qa/scripts/perf-B6-drill-dist.ts`: spot-cost distribution per config (`N=8 ONLY=<substring> node node_modules/vite-node/vite-node.mjs qa/scripts/perf-B6-drill-dist.ts`).
- No src/ changes and no optimizations implemented (as instructed).
