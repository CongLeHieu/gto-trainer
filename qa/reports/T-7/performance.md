# T-7 performance review — tournament run mode (Trainer → Chơi cả giải)

Branch `claude/project-thread-rtof7u` at 672ecab, base 9e28757 (origin/main). Container: 4 vCPU, Node 22, headless Chromium, port 4176.
This review only adds files under `bench/` and this report. Nothing under `src/` was changed. The optimizations below were prototyped in a scratch copy (`/tmp/t7proto`) to get before/after numbers.

New benchmarks:
- `bench/tourneyRun.bench.ts` (Node, writes `bench/results/tourneyRun.json`). It measures the worker `run` request per hand, split into solve, all hero-node reports and the reached-node report on a cold solve. It also measures main-thread prepare and commit per hand, how long runs are, and how the stored state grows up to MAX_HANDS.
- `bench/tourneyRun.app.mjs` (Playwright on the production build, writes `bench/results/tourneyRunApp.json`). It measures:
  - the view switch with the chunk cold;
  - the time from start to the first interactive hand;
  - Space → next interactive hand, after 1.5 s of thinking and 3 s of reading;
  - the worker `run` requests between steps, to check the prefetch;
  - TBT and console errors.

  `Math.random` is seeded, so two builds play the same run (paired A/B). Options: `RUN_APP_DIST` (benchmark another build), `RUN_APP_CASES`, `RUN_APP_STEPS`.
- `bench/check.mjs` now reads both result files. `bench/budgets.json` gets 42 budgets and a `_doc_t7` entry. `npm run bench` (package.json) does not run the two new scripts yet. A writing agent should add `node --expose-gc node_modules/vite-node/vite-node.mjs bench/tourneyRun.bench.ts` and `node bench/tourneyRun.app.mjs` before `node bench/check.mjs`.
- Results: `qa/reports/T-7/bench-results.json`. Command: `BENCH_PREV=P4-1 node bench/check.mjs T-7`. P4-1 is the most recent round with results. The core bench was not re-run, because T-7 does not touch it.

## Benchmark table (T-7 ids + affected bundles)

The Node worker numbers use one thread. In the browser the ICM payoff table runs on the helper pool, so ICM there takes about 1.7–2 s per near-bubble hand (8-max, 1,000 runners) instead of about 5 s.

| benchmark | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| run.hand.finalTable.9max.chipEV (median of 10 hands) | 623 ms | ≤ 1,000 | — | new | ok |
| run.hand.finalTable.9max.chipEV.max | 1,428 ms | ≤ 3,000 | — | new | ok |
| run.hand.finalTable.9max.icm | 219 ms | ≤ 350 | — | new | ok |
| run.hand.finalTable.9max.icm.max | 302 ms | ≤ 600 | — | new | ok |
| run.hand.nearBubble.9max.icm | 5,047 ms | ≤ 8,000 | — | new | ok |
| run.hand.nearBubble.9max.icm.max | 8,202 ms | ≤ 12,500 | — | new | ok |
| run.hand.nearBubble.8max.icm | 5,191 ms | ≤ 8,000 | — | new | ok |
| run.hand.nearBubble.8max.icm.max | 7,991 ms | ≤ 12,500 | — | new | ok |
| run.hand.nearBubble.9max.icm.reports (all hero nodes) | 278 ms | ≤ 420 | — | new | ok |
| run.hand.nearBubble.9max.icm.reportReached (cold, alone) | 275 ms | n/a | — | new | info |
| run.icmExtras.nearBubble.9max.bfMatrix | 234 ms | n/a | — | new | info |
| run.hand.nearBubble.8max.icm.reports | 199 ms | ≤ 300 | — | new | ok |
| run.hand.finalTable.9max.{chipEV,icm}.reports | 2.1 / 5.3 ms | ≤ 5 / 10 | — | new | ok |
| run.main.*.deal (p90, structuredClone + dealPlan) | 0.18–1.8 ms | ≤ 8 | — | new | ok |
| run.main.*.finish (p90, finishHand + JSON.stringify) | 0.19–4.35 ms | ≤ 8 | — | new | ok |
| run.length.mid.9max.p90 (hands per run, 200 seeds) | 93 (median 28, max 499) | n/a | — | new | info |
| run.state.maxHands.kb (stored JSON at 3,000 hands) | 816 KB | ≤ 1,024 | — | new | ok |
| run.main.finish.maxHands | 7.06 ms | ≤ 16 | — | new | ok |
| run.main.deal.maxHands | 4.19 ms | ≤ 16 | — | new | ok |
| run.main.load.maxHands (JSON.parse) | 2.36 ms | ≤ 10 | — | new | ok |
| app.run.ft.chipEV.view (chunk cold) | 65 ms | ≤ 300 | — | new | ok |
| app.run.ft.chipEV.first | 375 ms | ≤ 3,000 | — | new | ok |
| app.run.ft.chipEV.next.p50 | 12 ms | ≤ 500 | — | new | ok |
| app.run.ft.chipEV.next.p90 | 210 ms | ≤ 1,500 | — | new | ok |
| app.run.ft.chipEV.next.max | 1,446 ms | n/a | — | new | info |
| app.run.ft.chipEV.tbt / errors | 0 / 0 | ≤ 50 / 0 | — | new | ok |
| app.run.nearBubble.auto.view | 70 ms | ≤ 300 | — | new | ok |
| app.run.nearBubble.auto.first (seeded run: 1 solve) | 2,425 ms | ≤ 8,000 | — | new | ok |
| app.run.nearBubble.auto.next.p50 | 3,669 ms | ≤ 3,000 | — | new | **FAIL** |
| app.run.nearBubble.auto.next.p90 | 9,634 ms | ≤ 8,000 | — | new | **FAIL** |
| app.run.nearBubble.auto.next.max | 12,017 ms | n/a | — | new | info |
| app.run.nearBubble.auto.tbt / errors | 0 / 0 | ≤ 50 / 0 | — | new | ok |
| bundle.TourneyRun.js raw / gz | 25.38 / 10.12 KB | ≤ 29.2 / 11.6 | — | new lazy chunk | ok |
| bundle.TourneyRun.css raw / gz | 0.39 / 0.24 KB | ≤ 0.45 / 0.3 | — | new | ok |
| bundle.drillUnits.js raw / gz | 0.29 / 0.23 KB | ≤ 0.35 / 0.3 | — | new shared chunk (icmFloor) | ok |
| bundle.worker.js raw / gz | 9.86 / 4.49 KB | ≤ 10.2 / 4.8 | 9.29 / 4.34 | +0.57 / +0.15 KB vs base | ok |
| bundle.index.js gz | 65.17 KB | ≤ 65.5 | 64.80 | +0.16 KB vs base | ok (**99.5 %, near budget**) |
| bundle.index.js.prod gz | 67.41 KB | ≤ 67.5 | 67.01 | +0.16 KB vs base | ok (**99.9 %, near budget**) |
| bundle.DrillRun.js gz | 6.97 KB | ≤ 7.75 | 7.04 | −0.09 (drillUnits split out) | ok |
| app.tab.Trainer.tti / tbt | 42.2 ms / 0 | ≤ 150 / 50 | 43.1 / 0 | −2 % | ok |

An earlier unseeded browser run gave different numbers: near-bubble first hand **14,142 ms (7 solves before the first decision)**, next p50 1,882 / p90 8,158 / max 12,312 ms. In that run, chipEV FT had next p90 1,054 ms. The "first" value depends heavily on the seed.

Other results:
- The only other budget failures (`bundle.index.css.*`) existed before this change: index.css is byte-identical to the base build, and its budget has been stale since earlier rounds.
- The other 25 "REGRESSION" flags against P4-1 come from code T-7 does not touch, e.g. `app.study.firstSolve`, `app.nashChart.onDemand.6max`, `app.drill.*.1s.p90`. P4-1 ran on another host/day and no CPU control was recorded this run, so I treat them as host noise. Confirm with an interleaved A/B if any of them matters.
- T-7 diff against the base build, sizes in KB raw / gz:
  - index.js: +0.43 / +0.16 (TrainerTab view switch and PRELOAD map);
  - worker.js: +0.57 / +0.15 (the `run` branch);
  - TourneyRun is a new lazy chunk (lib/tourneyRun.ts 28 KB source, TourneyRun.tsx 23 KB, plus a main-thread copy of evaluator.ts);
  - DrillTab is unchanged.

## Is the prefetch working?

Yes, for the one hand it prefetches. When the prefetched hand is the next decision, Space → next takes 5–30 ms, with 0 extra `run` requests. It fails to help in the common case: the hands after it where the hero is not asked are solved one after another only after Space. That is F-1.

How often the hero is not asked (worker requests per user step):
- Near bubble, ICM, browser: 3/7/4/8/1/3/0/0/1/6/8/0.
- Final table, chipEV: 6/1/0/0/2/0/2/0/0/2/0/1.
- Node, 10 hands each:
  - near bubble 9-max (seed 5): 0 decisions;
  - near bubble 8-max (seed 5): 0 decisions;
  - FT ICM (seed 11): 0 decisions;
  - FT chipEV (seed 11): 5 decisions.

The reasons are `pushFoldSkip` (a shover over 20bb, or an open from UTG–CO with an effective stack over 12bb) and auto-fold. This is a product/poker question for poker-critic and ux-critic. For performance, it multiplies the latency of each step by the length of the chain.

## Findings

**F-1 — High — only one hand is prefetched; hands where the hero is not asked are solved serially after Space**
- Where: `src/components/TourneyRun.tsx:71-82` (`pre` holds one hand), `:91-121` (the `advance` loop), `:144`.
- Complexity: wait per step = (number of unasked hands before the next decision) × one solve.
- Where it breaks:
  - Near bubble, ICM, 1,000 runners: each solve takes about 1.7–2 s in the browser. Measured waits: next p90 9.6 s, max 12 s, first hand up to 14 s. This fails the 8 s ICM spec budget.
  - FT chipEV: worst step 1.4 s.
- Fix, step 1 (prototyped): chain the speculative hands. Prepared hands live in a `Map<RunState, Prep>`. When a prepared hand's solve resolves and the hero is not asked and not shown, `finishHand` runs in the background and the next hand is prepared, up to CHAIN_MAX = 8. Nothing is committed until `advance` uses the result: it calls `p.next ?? finishHand(...)`, so `prepare(next)` finds the hand by identity.
  - Output is unchanged. `finishHand` is deterministic: it works on a clone and the rng is in the state. The paired runs produced the same request count (26 FT / 51 near bubble), the same final header and the same stored bytes.
  - Before/after on the same seeded runs:

    | case | before | after |
    |---|---|---|
    | FT chipEV, all 12 waits | 1446/19/6/10/210/5/148/8/6/148/7/12 ms | 21/12/7/7/8/8/10/9/8/9/9/9 ms |
    | FT chipEV, p90 / max | 210 / 1,446 ms | 12 / 21 ms |
    | Near bubble, sum of 12 waits | 45.3 s | 37.7 s (−17 %) |
    | Near bubble, first hand | 2,425 ms | 1,634 ms |
    | Near bubble, worst step | 12.0 s | 10.0 s |

    Near bubble gains less because 4.5 s of idle time covers only about 2 ICM solves.
- Fix, step 2 (proposed, not prototyped): use the time the user thinks. The worker sits idle while the hero decides. Solve the next hand of the more likely branch first (the solver's own action for the hero's hand), then the other branch. Both successor states are deterministic.
- Fix, step 3: near-bubble ICM still needs a faster ICM payoff table (B-44b F-2/F-3, B-6 F-1).
- Also: show the hands that play automatically while the user waits (ux).

**F-2 — Medium — run reports compute a full bubble-factor matrix the run never reads**
- Where: `src/lib/worker.ts:162` → `studyReport` → `src/lib/study.ts:341` `extrasOf` → `bfMatrix(g)`, which does n(n−1)/2 pair evaluations. `report.bf` is read only by `drillExplain.ts`, which TourneyRun does not import.
- Cost: 234 ms of the 278 ms report time on a near-bubble 9-max hand (Node). That is about 5 % of a hand in Node and about 12 % in the browser, because `bfMatrix` runs on the worker thread and not on the helper pool. It grows as O(n²) pairs.
- This is why "reports only for reachable nodes" alone saves almost nothing: the reached node on a cold solve costs 275 ms against 278 ms for all nodes, because the shared extras dominate.
- Fix: `studyReport(..., { bf: false })` for `run` requests. `extrasOf` then skips the matrix and the report returns `bf: []`.
  - Prototyped: same 51 requests and the same final state. Expected cost: reports 278 → ~44 ms per hand.
  - The browser A/B for this alone was inside host noise: 38.2 s against 37.7 s with chaining only. The saving is proven by the Node split, not by the browser run.
  - If an explanation is ever shown in the run, compute only the hero's row (n−1 pairs, about 52 ms).

**F-3 — Low — a report for every possible hero node**
- Where: `src/lib/worker.ts:159-162`.
- Cost: the BB in 9-max gets 8 reports. The message is 168 KB, against about 79 KB for the strategies plus the reached node. CPU per extra node is ≤ 5 ms.
- Fix: send `u`, `cls` and `heroPos` in the request, run `resolveHand` in the worker, and report only the stop node. It is only worth doing together with F-2.

**F-4 — Low — the stored run state grows without limit and is written in full on every hand**
- Where: `src/lib/tourneyRun.ts:405` (`structuredClone` of the whole state), `:408/:414/:429` (log and decisions push), `TourneyRun.tsx:131` (`saveRun` on every hand, including auto hands).
- Realistic runs are small: median 28 hands / 12.7 KB, p90 93 hands, max 499 hands / 138 KB.
- At MAX_HANDS (3,000): 816 KB JSON, 7 ms commit, 4 ms prepare, 2.4 ms parse. That is within the new budgets but uses about 1/6 of the 5 MB localStorage quota.
- Fix:
  - cap `log` at the last ~200 lines (the UI shows 12 plus the current hand's lines);
  - keep `decisions`, since the stats need them, but store them as compact tuples or running aggregates plus the last N;
  - optionally debounce the localStorage write to idle time, as B-32 does.

**F-5 — Medium — `run` requests cannot be cancelled, and the loop keeps running after the view unmounts**
- Where: `TourneyRun.tsx:78` calls `compute` without a `signal`, even though `run` is in `COOP` (`compute.ts:25`). `abandon()` and `start()` (`:147-161`) only bump `gen`, so the solve in flight and the prefetched solves stay in the worker's queue, which runs one request at a time.
- Where it breaks:
  - "Bỏ giải này" → "Bắt đầu giải" during a near-bubble solve: the new run's first hand waits behind it, up to about 2 s in the browser (8 s worst in Node). With F-1's chain, this could grow to CHAIN_MAX solves.
  - `advance()` also keeps going after a tab switch until the next decision, and its solves delay Drill / Study requests on the same worker.
- Fix: one AbortController per `gen`, aborted in `abandon`, `start` and the error reset. On unmount, pause the chain: keep the solve in flight, don't start new ones.

**F-6 — Low — run solves pollute the probation cache**
- Where: `worker.ts:158`, `tier: 'probation'`.
- A run game never repeats, because the stacks change every hand; the only exception is a reload, which loses the worker cache anyway. Each 9-max solve with EVs keeps about 1.36 MB, so 16 entries hold about 20 MB of worker heap, and they evict drill pre-solves ("Drill lại").
- Fix: don't cache `run` solves, or give them their own 1–2-entry tier.

**F-7 — Info — the first-paint bundle is at its budget**
- `bundle.index.js` gz is at 99.5 % of budget and `index.js.prod` gz at 99.9 %. T-7 added +0.16 KB gz (the TrainerTab view list and PRELOAD map). The next main-thread addition will fail the budget.
- `bundle.pushfoldMulti.js` gz is at 99.3 %, unchanged by T-7.

**F-8 — Info — main-thread cost per hand is negligible**
- 0.2–4 ms per hand for prepare and commit, TBT 0 over every played step, no console errors.
- `run.log.filter` per render and `drillStats` / `runSummary` per hand are O(log or decisions), under 0.1 ms at realistic sizes. No action needed.

## Proposed budgets (added to bench/budgets.json)

See `_doc_t7`. Summary:
- chipEV hand times: about 1.5× measured.
- Near-bubble ICM: the 8 s B-3 ICM spec for the median, 12.5 s for the worst hand (Node, one thread).
- Main thread per hand: 8 ms. At MAX_HANDS: 16 ms per hand, 1 MB stored, 10 ms parse.
- App:
  - view switch: 300 ms;
  - chipEV: first hand 3 s, next p50 500 ms (like `app.drill.next`), next p90 1.5 s;
  - near bubble: first hand and next p90 8 s, next p50 3 s.
- Bundles: 1.15× measured.

The near-bubble app budgets fail on purpose until F-1 (plus F-2 and a faster ICM payoff table) lands.

## Optimizations done

None in `src/`: perf may write only under `bench/` and `qa/`. Prototype results to hand to the fixer:

| change | output check | before | after |
|---|---|---|---|
| F-1 chain prefetch (CHAIN_MAX 8) | identical run: same requests, final state, stored bytes | FT chipEV next p90 210 ms / max 1,446 ms; near-bubble sum of 12 waits 45.3 s, first 2.4 s | FT chipEV p90 12 ms / max 21 ms; near-bubble 37.7 s (−17 %), first 1.6 s |
| F-2 skip bfMatrix for `run` reports | identical run (bf is unused in run mode) | reports 278 ms per near-bubble 9-max hand (Node) | about 44 ms (234 ms matrix removed); browser effect within noise |

Memory notes for the main session: none.
