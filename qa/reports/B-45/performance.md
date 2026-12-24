# B-45 performance review: preflop drill 15–60bb

Round B-45, branch `claude/project-thread-w8xa9z` (diff `origin/main...HEAD`: `src/components/PreflopDrill.tsx`, `src/lib/drillPreflop.ts`, `TrainerTab.tsx` view switch). Host: QA container, 4 vCPU, Node 22, headless Chromium. Load average was 1.5–3.4 during the runs (other agents were running).

Method:
- **Sizes.** I measured `dist/` as built (not rebuilt). For comparison I built `origin/main` from a `git archive` into `/tmp`, and built the branch with dummy `VITE_SUPABASE_*` into `bench/results/dist-prod`. gzip = Node `gzipSync`, the same method as `bench/app.bench.mjs`.
- **Node bench.** New file `bench/drillPreflop.bench.ts`. It calls the real `preflopService` (the grid files from `public/`) and the real `drillPreflop.ts` draws.
- **Browser.** Script `qa/reports/B-45/perf/pfdrill-browser.cjs`, run against `http://localhost:4176`. It wraps `Worker` to count `'preflop'` posts and time `e.data` deserialization, and uses a long-task observer for TBT.

## Benchmark table

| id | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| bundle.index.js.raw | 194.10 KB | ≤ 200 | 193.25 (origin/main) | +0.4 % | ok (97 %) |
| bundle.index.js.gzip | **65.03 KB** | ≤ 65 | 64.81 | +0.3 % | **FAIL by 0.03** (F-1) |
| bundle.index.js.prod.gzip | **67.27 KB** | ≤ 67 | 67.02 (already over on main) | +0.4 % | **FAIL** (F-1) |
| bundle.index.js.prod.raw | 201.20 KB | ≤ 205 | 200.34 | +0.4 % | ok |
| bundle.index.css.raw / gzip | 42.56 / 13.58 KB | 13 / 3.8 | 42.11 / 13.51 | +1.1 % / +0.5 % | pre-existing FAIL (stale budget since before B-44b; not this diff) |
| bundle.PreflopDrill.js raw / gzip (new, lazy) | 17.46 / 6.71 KB | new 20.1 / 7.7 | — | — | ok |
| bundle.DrillStatsLine.js raw / gzip (new shared lazy chunk, split out of DrillTab) | 2.60 / 1.15 KB | new 3.0 / 1.35 | — | — | ok |
| bundle.DrillTab.js raw / gzip | 27.74 / 10.50 KB | 41.6 / 15.7 | 30.13 / 11.19 | −8 % / −6 % | ok |
| bundle.preflopStudy.js raw / gzip | 13.87 / 6.13 KB | 15.9 / 7.0 | 13.86 / 6.13 | 0 | ok |
| bundle.worker.js / preflopService.js | unchanged (9.29 / 33.14 KB raw) | 10.2 / 38.2 | same | 0 | ok |
| drill.preflop.prepare.main.max (Node, 200 seeds, 9-max) | 1.4–7.8 ms (2 runs, GC) | new ≤ 16 | — | — | ok |
| drill.preflop.prepare.main.p50 | 0.15–0.18 ms | — | — | — | info |
| drill.preflop.session.chipEV.max (worker per request, 60 hands 9-max grid) | 51–103 ms (p50 9–11 ms; first visit p50 17 ms) | new ≤ 150 | — | — | ok |
| drill.preflop.icmSession.max (worker per ICM request, 9-max bubble) | 3.28–3.38 s (p50 1.17–1.43 s) | new ≤ 8,000 | — | — | ok |
| drill.preflop.clone.chipEV.bytes (9-max UTG 60bb answer) | 487 KB | — | — | — | info (F-6) |
| drill.preflop.clone.icm.bytes / of which icm.chipEv | 182 / 90 KB (BTN 30bb) | — | — | — | info (F-6) |
| browser: view switch → config (PreflopDrill chunk cold) | 65–74 ms | (150, the one-chunk view convention) | — | — | ok |
| browser: chipEV grid first hand, default 8-max / 9-max | 138 / 181–203 ms | (500 = app.study.preflop.first) | — | — | ok |
| browser: chipEV grid next hand (Space → hand), think 1 s / 0 s, 20 hands | p90 28–55 ms, max 41–87 ms | (500 = app.drill.next) | — | — | ok |
| browser: chipEV off-grid (9-max, open 2.3bb) first hand / next | 492 ms / max 57 ms | (4,000 = app.study.preflop.offGrid) | — | — | ok |
| browser: ICM 9-max bubble first hand | 2.0–2.6 s | (8,000 ICM spec) | — | — | ok |
| browser: ICM next hand, think 3 s | p50 21, p90 65, max 122 ms | (500) | — | — | ok |
| browser: ICM next hand, think 1 s | **p50 751, p90 1,348, max 1,527 ms** | (500) | — | — | **over** (F-4) |
| browser: ICM, 2 × "Chia lại" after the first hand → hand | **5.0–5.8 s** (a fresh first hand takes 2.0–2.6 s) | — | — | — | F-2 |
| browser: TBT / longest task, chipEV sessions | 0 ms / ≤ 50 ms | 50 | — | — | ok |
| browser: TBT / longest task, ICM session | 0–27 ms / ≤ 77 ms | 50 | — | — | ok |
| browser: `e.data` deserialize of an answer | p50 0.2–0.7 ms, max 3.4 ms | — | — | — | ok |
| worker retained memory after all 56 9-max chipEV sub-games | +12.3 MB | — | — | — | info (F-5) |

No other bench ids are touched by this diff. I did not rerun the full `npm run bench`: core, ICM and the push/fold paths are unchanged, and the full bench would rebuild `dist/`.

## Findings

### F-1 Medium: the first-paint index chunk exceeds its budget
- **Where:** `src/components/TrainerTab.tsx` (the view switch, its `moduleStore`, `browserStore` key, `LazySlot` and the lazy stub for `PreflopDrill`). `TrainerTab` is imported statically by `src/App.tsx:5` because Trainer is the first tab.
- **Measured:** `bundle.index.js.gzip` is 65.03 KB against a 65 KB budget (origin/main 64.81, so +0.22 KB gz / +0.85 KB raw). Production `bundle.index.js.prod.gzip` is 67.27 KB against 67 KB; it was already 67.02 on main, and the branch adds 0.25.
- **Why it matters:** `_doc_b66` set a process rule that the next first-paint feature must go lazy. The switch row itself is small, but nothing is left to absorb it.
- **Fix options:**
  - (a) Keep `TrainerTab` minimal: render the two buttons only, and move the `VIEWS` / store / localStorage logic into the lazy chunks. This saves about 0.1 KB at most.
  - (b) Offset the growth by moving another first-paint item lazy.
  - (c) Re-base both index budgets (for example 65.5 / 67.5 KB gz) with a written reason. The switch is required UI, and the `.prod` budget was already failing on main.

  I did not re-base: this is a budget decision for the orchestrator.

### F-2 High: stale, non-abortable requests delay the new hand after "Chia lại", "Áp dụng" or leaving the view
- **Where:** `src/components/PreflopDrill.tsx:66-129`.
  - `prepare` checks `gen` only before each request (line 70).
  - `start` (line 124) drops `pending` but cannot stop the prefetch that is already in the worker.
  - Each click sends one more request (the new generation's first hand) before the previous one finishes.
  - The interactive worker is serial, and `'preflop'` is not in `COOP` (`compute.ts:26`), so the stale ICM solves run to completion first.
- **Measured** (ICM, 9-max bubble, first hand shown, then two clicks 100 ms apart): `-22 ms` prefetch (old generation) was answered at 1,937 ms. `24 ms` was the second generation's first hand, answered at 3,189 ms. `141 ms` was the live request, answered at 5,738 ms. The hand appeared at 5.0–5.8 s; a clean first hand takes 2.0–2.6 s. About 3.2 s of worker time was wasted.
- **chipEV:** two extra requests, about 50 ms each. Negligible: the hand appears in 216–268 ms.
- **Same issue elsewhere:** switching to the push/fold drill or to Study while an ICM prefetch runs makes their first request wait behind it, because they share the worker.
- **Fix options:**
  1. A plain "Chia lại" with unchanged `(config, settings)` keeps `pending` (the prefetched hand is just as valid). This removes the waste in the common case.
  2. Allow one preflop request in flight per drill: a new generation's `prepare` waits for the in-flight one, and stale queued prepares never post. At most one stale request remains.
  3. Longer term, make `'preflop'` cooperative. `solvePreflopOpener` already reports progress every 10 iterations, so it can check for a cancel there, and `getIcm` can check between the chain solves. The `cancellableQueue` from DRILL-2 keeps the caches, so the P3-1a F-4 reason for "terminate on abort" no longer applies. Then `start` can abort the stale request.

### F-3 High (narrow configs): blind redraws cost several solves per hand, then an error
- **Where:** `src/components/PreflopDrill.tsx:68-95` and `drawNode` / `drawStack` in `src/lib/drillPreflop.ts`. The stack and opener are drawn without regard to where the enabled kinds exist. Each miss sends a new request, up to 8.
- **Measured** (chipEV grid, single-kind configs, 60 hands each; `qa/reports/B-45/perf/pfdrill-kind-sweep.ts`, same code path as prepare):

| table | vsJam | vs4bet | vs5bet | others |
|---|---|---|---|---|
| 9-max | 4.90 requests/hand, 14/60 hands fail | 3.60, 3/60 | 4.03, 8/60 | 1.0–1.33, 0 fail |
| 6-max | 3.72, 7/60 | 3.47, 4/60 | 3.97, 8/60 | 1.0–1.38, 0 |
| HU | 1.92, 0 | 4.83, 13/60 | 4.83, 13/60 | 1.0–1.33, 0 |

  The default config (all kinds) never needed a second request in 200 seeds. A failed hand shows the error "Không tìm được tình huống…", even though usable nodes exist at other stacks or openers. That is also a functional issue for the tester and poker-critic.
- **ICM** (9-max bubble, vs5bet only; `pfdrill-mem-icm-narrow.ts` with `ICM=1`): hands needed 1, 7, 1, 3 and 3 requests. The 7-request hand took **13.6 s**. A failed hand would cost about 8 ICM solves (≈ 10–25 s) before the error.
- **Fix:**
  - Keep a module-level memo of dead `(stackBb, opener)` per `(settings, model, kinds)`, built from the misses. Draw only among pairs not known to be dead, and fail at once (no request) when all are dead. Clear the memo on start with changed settings.
  - Cheaper and deterministic: for ICM, pick the `(stack, opener)` from the chipEV grid answer's usability (grid requests take ≈ 10–20 ms) before paying for the ICM solve.
  - Optionally ship a static availability table per (table family, stack, kind), built from the grid.

### F-4 Medium: ICM next-hand wait at a fast answer pace
- **Where:** `PreflopDrill.tsx:107-122`. The prefetch depth is one hand, and every hand is a new sub-game request.
- **Measured** (browser, 9-max bubble ICM, 10 hands): at 1 s think time the next hand took p50 751 ms, p90 1,348 ms and max 1,527 ms, against the push/fold drill's `app.drill.next` budget of 500 ms. At 3 s think time it took p90 65 ms. Worker time per ICM request is p50 1.2–1.4 s, max 3.4 s (Node, 12–40 hands); a first visit to a new stack's ICM table costs 2–3.4 s.
- **Fix:** deal 2–3 hands per ICM sub-game. `candidateNodes` already lists the other nodes of the same sub-game, and other classes of the same report are free; this is the push/fold drill's "3 hands per ICM solve" (B-6 F-1 option 1). Alternatively, prefetch two hands ahead in ICM mode, which only works if F-2 option 3 exists, because a deeper queue makes restarts worse.

### F-5 Low–medium: the worker LRU thrashes in ICM drill sessions
- **Where:** `src/lib/preflopService.ts:109` (`solved = lru(32)`, shared by chipEV and ICM entries) and `:202` (`payoffs = lru(4)`).
- **Why:**
  - Each ICM request for opener k inserts the chipEV entry of k, the chipEV entries of the later openers (the chain, up to 8 at 9-max) and the ICM entries of the last two openers.
  - The drill cycles over 7 stacks × 8 openers, which is more than 100 entries, while Study stays on one stack.
  - 7 stacks is more than the 4 payoff tables the LRU keeps.
- **Measured** (40-hand ICM session): revisits were recomputed instead of hit. 30bb/k3 took 1,640 ms (it had been cached 12 hands earlier), 50bb/k2 2,523 ms and 25bb/k6 252 ms.
- **Memory:** a 9-max chipEV entry serializes to 487 KB (the code comment says "≈ 0.3 MB each"). The service retains +12.3 MB after all 56 9-max chipEV sub-games.
- **Fix:** a separate ICM-entry LRU (for example 16), and `payoffs` ≥ 7 (one per grid stack), or LRUs sized by bytes. Update the size comment.

### F-6 Low: answers carry more than the drill reads
- **What:** a 9-max chipEV answer is 487 KB serialized: equities 90 KB, vs3bet 86, vsRaise 67, vs4betRaise 64, … The drill uses one node (about 1/20 of it). An ICM answer also carries the full `icm.chipEv` answer: 90 of 182 KB for BTN 30bb, roughly double the size for UTG. The drill never reads it.
- **Measured cost today:** `e.data` deserialize p50 0.2–0.7 ms, max 3.4 ms on the main thread, and transfer is in-process. Not a problem now.
- **Fix (optional):** a request flag (`noChipEv`) for drill requests. Do this only if a slow-device profile shows deserialization above about 5 ms.

### F-7 Info: main-thread cost per hand is fine
- `prepare` after the answer (candidate loop) has p50 0.15–0.18 ms and max 1.4–7.8 ms. The worst seed makes 4 `preflopReport` calls (7 with vs5bet only).
- Candidates per opener are at most 1 + 7 × (n − 1 − k), so 57 at 9-max UTG. `nodeSolution` is O(1) and `preflopReport` is O(169 × actions), run only for nodes with at least 2 actions.
- TBT was 0 in the chipEV sessions and ≤ 27 ms in ICM.
- The session list keeps every record in memory (about 200 B each) but renders only the last 15. `drillStats` is O(n) per answer, which is fine for a page-load session.

## Optimizations done
None in `src/`; this agent writes only under `qa/` and `bench/`. Bench changes:
- `bench/drillPreflop.bench.ts` (new): ids `drill.preflop.*` (main-thread prepare, clone sizes, chipEV and ICM session worker time). `DP_ICM=0` skips ICM and `DP_ICM_HANDS=n` sets the length of the ICM session. It is not yet in `npm run bench`: add `node --expose-gc node_modules/vite-node/vite-node.mjs bench/drillPreflop.bench.ts` to `package.json`.
- `bench/check.mjs`: also reads `bench/results/drillPreflop.json`.
- `bench/budgets.json`: `_doc_b45` plus new budgets. `bundle.PreflopDrill.js` 20.1 / 7.7 KB and `bundle.DrillStatsLine.js` 3.0 / 1.35 KB (1.15× of measured). `drill.preflop.prepare.main.max` 16 ms, `drill.preflop.session.chipEV.max` 150 ms, `drill.preflop.icmSession.max` 8,000 ms. The index budgets are not changed (F-1).
- `qa/reports/B-45/perf/pfdrill-browser.cjs`: the browser cases (`chip icm restart offgrid`). Proposal: fold `app.drill.preflop.first` / `.next.icm.1s` / `.restart.icm` into `bench/app.bench.mjs`.
