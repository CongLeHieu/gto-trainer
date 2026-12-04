# P3-1a (B-42) performance review: preflop solver + Study "Preflop 15–60bb"

Branch `feat/P3-1-preflop-solver` (worktree `/home/user/wt-P3-1`, HEAD `c6efd41`), 2026-12-04, QA container (4 vCPU), preview port 4176.
`src/` was not edited. Bench changes are in `bench/core.bench.ts` and `bench/budgets.json` (see the last section). Raw sweep data (567 solves) is in
`qa/reports/P3-1a/perf-sweep.json`. Bench results are in `qa/reports/P3-1a-perf/bench-results.json`.

## Verdict
- **1a:** every PREFLOP.md §3.3 budget is met. The one exception is the HU budget at some stacks other than the benched 40bb (F-1). No sub-game hits the 2,000-iteration cap. The worst sub-game converges in 700 iterations at the 0.002 bb target and takes 1.9–2.4 s. The worst cold first view in Chromium (new worker, matrix and chunks cold) is 1.6–1.8 s against a 6 s budget. Main-thread TBT is 0.
- **1b:** building the grid is feasible (about 27 min single-thread at target 0.001, about 7–9 min on 4 threads, every sub-game under the cap). The **≤ 4 MB raw grid budget cannot be met with the §8 format as written** (9.0 MB). The 12 KB gz per-file budget fails for 8- and 9-max unless unreached classes are masked (F-8). Dedup across table sizes (F-7) cuts both size and build time by about 40%.
- The only budget failure in the run is the known `drill.spot.9max.icm.pko.bubble.p90` (B-22: 9.4 s vs 8 s, was 13.5 s in T-B-fix).

## 1. Benchmarks (`BENCH_PREV=T-B-fix npm run bench -- P3-1a-perf`)

Host control: `host.cpu.control` was 104–112 ms in my two runs, 103 ms in the developer's P3-1a run and 155 ms in T-B-fix. So this host is about 30% faster than T-B-fix and the same speed as the developer's run. Core values below come from the second core run, which includes the new cases. App and bundle values come from the full run.

| benchmark | value | budget | dev P3-1a | T-B-fix | Δ vs T-B-fix |
|---|---|---|---|---|---|
| host.cpu.control (ms) | 104 | — | 103 | 155 | −33% (faster host) |
| preflop.solve.8max.25bb.utg (ms) | 995 | ≤ 4000 | 1102 | — | new |
| preflop.solve.9max.60bb.utg (ms) | 1951 | ≤ 6000 | 1688 | — | new |
| **preflop.solve.9max.40bb.utg** (ms, added) | 1937 | ≤ 6000 | — | — | new (worst of sweep) |
| preflop.solve.8max.25bb.btn (ms) | 338 (245 first run) | ≤ 1000 | 233 | — | new |
| preflop.solve.hu.40bb (ms) | 399 (351 first run) | ≤ 500 | 346 | — | new, 80% of budget |
| **preflop.solve.hu.50bb** (ms, added, no budget) | 382 (530 isolated median) | — | — | — | F-1 |
| preflop.report.node (ms) | 0.20 | ≤ 10 | 0.21 | — | new |
| preflop.equities.8max.utg (ms) | 2.47 | — | 2.47 | — | info |
| preflop.solve.peakMemory (MB) | **16.43** (10.42 first run) | budget removed (F-3) | 8.12 | — | noise metric |
| **preflop.solve.liveMemory** (MB, added) | 0.98 | ≤ 16 | — | — | new |
| app.study.preflop.first (ms) | 400 | ≤ 6000 | 415 | — | new |
| app.study.preflop.first.tbt (ms) | 0 | ≤ 50 | 0 | — | new |
| app.study.preflop.switchHero (ms) | 14.1 | ≤ 150 | 10.4 | — | new |
| bundle.PreflopStudy.js raw / gz (KB) | 14.61 / 6.02 | ≤ 16.8 / 6.95 | same | — | new |
| bundle.PreflopStudy.css gz (KB) | 0.57 | ≤ 0.7 | same | — | new |
| bundle.preflop.js raw / gz (KB) | 12.02 / 5.26 | ≤ 13.8 / 6.0 | same | — | new |
| bundle.preflopStudy.js gz (KB) | 2.14 | ≤ 2.45 | same | — | new |
| bundle.StudyTab.js raw / gz (KB) | 23.85 / 8.26 | ≤ 28.8 / 10.8 (unchanged) | same | 22.57 / 7.85 | +5.7% / +5.2% |
| bundle.pushfoldMulti.js raw / gz (KB) | 12.82 / **5.83** | ≤ 14 / 6.0 | same | 12.78 / 5.81 | +0.3%, **97.1% of budget** (F-10) |
| bundle.worker.js raw / gz (KB) | 7.69 / 3.41 | ≤ 8 / 4 | same | 7.21 / 3.25 | +6.8% raw (96% of budget) |
| bundle.index.js gz (KB) | 60.80 | ≤ 65 | same | 60.82 | 0% |
| bundle.display.js gz (KB) | 0.25 | — (no budget) | same | 0.19 | +29% (PF_COLORS) |
| app.firstLoad.tti (ms) | 138 | ≤ 300 | 89 | 123 | +12% flagged, noise |
| app.study.firstSolve (ms) | 825 | ≤ 3000 | 823 | 1334 | −38% |
| icm.tableField.N9.left5000 (ms) | 36–41 | ≤ 45 | 24 | 29 | +25–43% flagged, noise |
| app.drill.next (ms) | 21.1 | ≤ 500 | 11.4 | 12.3 | +72% flagged, noise |
| pushfold.matrix.retained (MB) | 0.21 | ≤ 0.5 | 0.21 | 0.12 | +76% flagged, harness artefact |
| drill.spot.9max.icm.pko.bubble.p90 (ms) | 9432 | ≤ 8000 | 9418 | 13461 | FAIL, known B-22 |

**Noise vs real.** Every regression flagged against T-B-fix is in code this branch does not touch: `icm.ts`, `drill*` and `pushfold.ts` are unchanged (`git diff --stat` against main). The host was *faster* than in T-B-fix (control −33%), so none of these are code regressions.
- The ICM tableField and report cases are memory- and GC-bound, and the integer control does not track that. The same pattern was already in T-B-perf vs T-B-fix on identical code (42.96 vs 28.76 ms).
- `pushfold.matrix.retained` moved the same way in the developer's run. It comes from `core.bench.ts` now importing the preflop modules (heap layout), not from `pushfold.ts`.

On the new preflop cases, my runs and the developer's agree within ±12% at the same control. The exception is the small solves (BTN 245 → 338 ms, HU 351 → 399 ms between my two runs on the same host and code). Expect ±35% spread on sub-500 ms solves. This matters for F-1.

## 2. Worst-case sweep (solve time, iterations, memory)
Script: all 567 opener sub-games = tables {2, 6, 7, 8, 9} × stacks {15, 20, 25, 30, 40, 50, 60} × ante {BB 1bb, classic 0.125, none} × every opener. Open 2bb, default target 0.002 bb and cap 2,000. Each case is solved once (single-shot, like a worker's first solve), on Node 22.

| | result |
|---|---|
| Not converged / hit the cap | **0 / 567**. Max 700 iterations (8-max 60bb classic UTG); none above 1,000 |
| Total time (all 567, open 2bb) | 436 s single-thread (BB ante 158 s, classic 153 s, none 126 s) |
| Slowest sub-game | 2.36 s (9-max 50bb classic UTG+1; 9-max 40bb BB-ante UTG 2.35 s). Bench median 1.9 s |
| Slowest per table | HU 0.59 s (30bb none) · 6-max 2.09 s (60bb BB UTG) · 7-max 1.83 s · 8-max 2.09 s (60bb classic UTG) · 9-max 2.36 s |
| Slowest BTN / SB opener | BTN 1.25 s single-shot (9-max 50bb classic; 0.78 s median). SB 0.73 s |
| Slowest by stack | 15bb 1.07 s · 20bb 1.00 s · 25bb 1.46 s · 30bb 2.14 s · 40bb 2.35 s · 50bb 2.36 s · 60bb 2.09 s. Not monotonic in stack: 40–50bb is the worst, not 60bb |
| Per-iteration cost | ≈ 0.4 ms × responders + ~0.5 ms fixed (9-max UTG 3.2 ms/it, HU 0.94 ms/it) |
| Result size (Float64 typed arrays) | max 264 KB (9-max UTG); structured clone 292 KB with the equities |
| Live solver memory (post-GC) | 1.0–3.3 MB (9-max 60bb UTG); heap growth incl. garbage 14–19.5 MB (F-3) |
| Equity-vs-range per solve (worker) | 1.6–5 ms typical, max 15 ms (first call, JIT) |
| Chromium worker, cold (new worker + matrix + chunks) | 9-max 40bb UTG 1.70–1.82 s · 8-max 60bb classic UTG 1.63 s · HU 50bb 0.46–0.59 s. Cached round trip 0.5–1.1 ms |

CPU profile (9-max 40bb UTG): `evaluate` 64% self (the per-opener-class responder-side accumulation loops), `sums` 15%, `updateRegrets` 4%, `regretMatch` 2%, `accumulateAverage` 2%, GC 1.4%, exploitability 0.2%.

**Scale.** Per iteration, cost is O(responders × |opener range| × 169) plus O(responders × |responder action support| × 169). Iterations stay flat (180–700) across tables and stacks. Total cost grows linearly in table size and does not blow up anywhere in the 15–60bb, 2–9 handed domain. At the 0.001 target, the hardest cases need ≤ 1,260 iterations (63% of the cap). Details are in §5.

## Findings

### F-1 — HU sub-game budget (≤ 500 ms) is exceeded at other HU stacks and has no headroom for host noise (Medium)
- **Where:** `src/lib/preflop.ts:645-666` (iteration loop); budget `preflop.solve.hu.40bb` in `bench/budgets.json`.
- **Issue:** HU has a fixed per-iteration cost of ~1 ms (one responder, but the full 169×169 passes for jam / call / 3-bet / 4-bet). It needs 330–580 iterations depending on the stack.
  - HU 50bb BB ante: 530 ms median isolated (control 122 ms), 539 ms in a Chromium worker.
  - HU 30bb no ante: 593 ms single-shot.
  - The benched 40bb case measured 346–399 ms on a fast host (control 103–112 ms). At the T-B-fix host speed (155 ms) that scales to about 520–560 ms, so it fails on a slow day.
- **Scenario:** a heads-up user at 50bb. The UX impact is nil (0.5 s), but the budget will flip red without any code change.
- **Fix (pick one):**
  - (a) the loop fusions of F-6 (estimated 1.2–1.5×);
  - (b) re-base the HU budget to the worst HU stack × 1.5 ≈ 900 ms, with a written reason;
  - (c) loosen the HU target only (§3.1 allows up to 0.005 bb).
- I added `preflop.solve.hu.50bb` without a budget until this is decided.

### F-2 — Bench cases did not cover the worst sub-games (Low, fixed in bench)
- **Where:** `bench/core.bench.ts` preflop cases.
- **Issue:** the slowest sub-game is 9-max 40–50bb (UTG / UTG+1), not 60bb: 40bb UTG 1.94 s vs 60bb 1.95 s median, and 2.35 s single-shot. Late positions at deep stacks with classic antes are about 3× the benched 25bb BTN: 9-max 50bb classic BTN is 0.78 s median and 1.25 s single-shot, against the 1,000 ms "BTN" budget, which only covers 25bb.
- **Change:** added `preflop.solve.9max.40bb.utg` (budget 6,000 ms, the 9-max budget) and `preflop.solve.hu.50bb` (informational).
- **Open question:** whether the BTN budget should cover deep BTN opens. Today it only guards the 25bb case.

### F-3 — `preflop.solve.peakMemory` measures garbage, not the solver's footprint, and failed by noise (Low, fixed in bench)
- **Where:** `bench/core.bench.ts` (peak of heapUsed + arrayBuffers sampled every 10 iterations).
- **Issue:** the same code read 8.1, 10.4 and **16.4 MB (FAIL)** in three runs. In the sweep, 499 of 567 sub-games read above 16 MB (max 19.5). The live set after a full GC is only 1.0–3.3 MB: about 2 MB of share tables plus about 1.1 MB of infosets for 9-max. The rest is short-lived garbage from per-iteration array literals and closures in `evaluate` (`[w, wWin, wTie]`, `const [AR, …] = acc`, `sg`). That garbage costs only 1.4% of CPU in GC.
- **Change:** added `preflop.solve.liveMemory` (post-GC peak every 50 iterations; budget 16 MB = the §3.3 "typed arrays" meaning). Removed the budget from `peakMemory`, which stays informational. Reason written in `_doc`.
- **Optional src cleanup (fixer):** hoist the per-iteration arrays to cut allocation churn. It has no measurable speed effect.

### F-4 — Worker LRU of 32 sub-games: size OK, no cross-eviction; Huỷ still drops every cache (Info / Low)
- **Where:** `src/lib/worker.ts:46` and `:107-118`.
- **Measured:** 261 KB retained per entry (9-max UTG, typed arrays + equities); a structured clone of 292 KB is posted per request. Smaller openers are 42–232 KB. The worst full LRU is 32 × ~290 KB ≈ **9.3 MB**, in line with the "≈ 0.3 MB each" in PREFLOP.md §3.2.
- **Eviction:** `preflopSolved` is a separate `lru(32)`. The push/fold Study / Push/Fold tab cache (`multiSolved`, `lru(24)`) and the HU push/fold `solved` map are untouched, so **no preflop solve can evict a push/fold or Study solve**.
- **Remaining issue (pre-existing pattern):** "Huỷ" aborts by terminating the worker (`compute.ts`). That drops all three caches and the loaded matrices. The next request of any tab pays the matrix and chunk load again (~100–300 ms) plus a re-solve.
- **Fix (later):** cooperative cancellation (a check of a SharedArrayBuffer flag every 10 iterations in `onProgress`; needs COOP/COEP), or keep the caches in a second long-lived worker.

### F-5 — A superseded preflop solve is not stopped: worst latency is two solves; Huỷ cannot stop the stale one (Low)
- **Where:** `src/components/PreflopStudy.tsx:77-92` (solve), `:104-117` (effect); `src/lib/compute.ts` `computeLatest`.
- **Issue:** moving the stack slider or opener while a solve runs queues the new request behind it on the `'preflop'` channel. The running one completes, is cached in the worker, and its result is dropped on the page.
  - Worst wait: about 2.4 s (stale 9-max 40bb UTG) + 2.4 s (new) ≈ 4.8 s single-shot, still under the 6 s budget.
  - `store.running` then holds only the queued request's controller, so "Huỷ" removes the queued one while the stale solve keeps the worker busy (and blocks Push/Fold / Study requests) for up to ~2.4 s.
- **Scale:** this is bounded at one stale solve (latest-only channel), so it does not grow.
- **Fix:** keep the running request's controller and abort it when its key is no longer wanted and progress < ~50%. The cost is a worker restart (F-4), so this is better done after cooperative cancellation exists. Otherwise accept and document.

### F-6 — Per-iteration work has cheap constant-factor wins (Low, proposal; src not edited)
- **Where:** `src/lib/preflop.ts:453-600` (`evaluate`), `:430-444` (`sums`).
- **Profile:** 64% `evaluate` self, mostly the responder-side loop at `:565-585`. For each opener class with reach > 0, it does 7–13 multiply-adds over all 169 x into 12 accumulators. A further 15% is `sums`, which makes 3 separate passes over the same non-zero list for w / wWin / wTie.
- **Proposals:**
  - (a) Derive the complement accumulators instead of summing them: `RJf = AR − RJc` (the opener's vs-jam call + fold = 1) and `F3 = AR − C3 − J3` (vs-3-bet rows sum to 1). This removes 2 of 12 streams.
  - (b) Fuse `sums` so one pass over `nzx` fills all requested tables.
  - (c) Float32 share tables. Halves memory traffic; check that the 1e-9 identities in tests still hold.
- **Expected:** 1.2–1.5× overall. This fixes F-1 without a budget change and shortens the 1b build.
- **Proof needed:** identical strategies on fixed inputs (the solver is deterministic). Compare `freq` / `ev` arrays bit-for-bit for (a) and (b), and to 1e-6 for (c).

### F-7 — Identical sub-games are solved and cached per table size (Medium for 1b, Low for 1a)
- **Where:** `src/lib/preflop.ts:187-189` (`preflopKey` includes `n` and `k`).
- **Issue:** with a BB ante or no ante, opener k's sub-game depends only on the seats behind it (`n − 1 − k`, blinds and BB ante at the end). PREFLOP.md §5.3 tests exactly this (9-max LJ ≡ 6-max UTG, "two solves identical"). The key still differs, so:
  - (1) switching table size in the settings re-solves sub-games the worker already holds (up to 2.4 s each);
  - (2) the 1b grid ships 6/7/8-max BB-ante and no-ante files that are strict subsets of the 9-max file.
- **Classic ante:** the dead money depends on n, so no dedup is possible there.
- **Effect on 1b:** unique work and data per (stack, open) drop from 101 to 37 responder blocks for 2 of the 3 ante types. Overall that is ×0.58 on grid size and build time.
- **Fix:** canonical key `[behind = n − 1 − k, HU flag, ante, S, open, model, …]` for non-classic antes, with seat-index remapping (`j + (n_req − n_solved)`) and relabelling when serving.

### F-8 — Batch 1b: the §8 file format cannot meet "≤ 4 MB raw for the grid"; per-file 12 KB gz needs masking (High for the 1b plan)
- **Where:** PREFLOP.md §8 / §3.3 size budget.
- **Exact size from result shapes:** 315 files (5 tables × 3 antes × 3 opens × 7 stacks), 1 byte per (available action − 1) per class.

| encoding | whole grid | largest file (9-max) |
|---|---|---|
| all infosets, base64 (as §8 specifies) | **9.04 MB** | 60.7 KB raw |
| all infosets, binary | 6.78 MB | 45.6 KB |
| UI infosets only (open / vsRaise / vsJam), base64 | 4.79 MB | 29.0 KB |
| UI infosets only, binary | 3.59 MB | 21.8 KB |

- **gzip, measured on real solves at target 0.001:**

| file | all infosets, unmasked | all, unreached classes masked to fold | UI infosets only |
|---|---|---|---|
| 9-max 60bb BB | 24.2 KB gz | 9.3 KB gz | 3.9 KB gz |
| 9-max 25bb BB | 25.8 KB | 10.8 KB (90% of 12 KB) | 4.2 KB |
| 8-max 40bb classic | 19.6 KB | — | 3.7 KB |
| 6-max 30bb none | 11.7 KB | — | 2.5 KB |

  The unmasked vs-3-bet / vs-4-bet / vs-responder-jam rows of classes that never reach those nodes are regret-matching noise that does not compress.
- **Why the batch-2 nodes cannot simply be dropped:** §8's "EVs recomputed on load" needs the vs3bet / vs4bet / vsResponderJam strategies.
- **Recommendation for B-43:**
  - (1) mask unreached classes to a canonical action before quantizing (needed for 12 KB gz);
  - (2) dedup across table sizes (F-7);
  - (3) either store reach-sparse rows (only classes with own reach > 0; the loader derives reach from the already-decoded open / vsRaise rows) or binary assets instead of base64-in-JSON.
- **Estimates:** dedup + base64 ≈ 5.2 MB; dedup + binary ≈ 3.9 MB; dedup + reach-sparse base64 ≈ 3.2 MB. Alternatively, restate the budget as total gz: about 1.9 MB gz for the whole grid even without dedup, and this is what bandwidth and the CDN see, since users fetch one file per setting.

### F-9 — Batch 1b: build time is fine; EV recompute on load needs to run per opener to meet 20 ms (Low)
- **Build time:**
  - At target 0.001 the probe needed 1.17–1.36× the 0.002 time, and at most **1,260 iterations** (8-max 15bb classic CO; cap 2,000).
  - The worst single sub-game is 3.7 s (9-max 40bb classic UTG).
  - Grid estimate: 436 s × 1.25 × 3 opens (2.5bb is faster) ≈ **27 min single-thread**, ≈ 7–9 min on 4 `worker_threads` / a 4-vCPU Actions runner, ≈ 16 / 5 min with F-7 dedup.
- **EV recompute:** one `evaluate('avg')` pass costs about one iteration. Summing the per-iteration costs of all 8 openers of a 9-max 60bb file gives ≈ 18 ms, plus building the 169² share tables (`realizedShare` for up to 36 responders × 2 tables ≈ 2M calls, ≈ 10–20 ms). Decoding a whole 9-max file therefore costs about 30–40 ms, over the 20 ms of §8.
- **Fix:** recompute EVs lazily per requested opener (≤ ~6 ms for 9-max UTG). This also keeps it in the worker.

### F-10 — Chunks: `bundle.pushfoldMulti.js` gz at 97.1% of budget; no solver code on the main thread (Low)
- **pushfoldMulti:** 12.82 / 5.83 KB vs 14 / 6.0. It is the **worker** chunk (it imports from `worker-*.js`). It grew +0.04 KB because `preflop.ts` now imports `posts`, `stealStacks`, `showdownStacks`, `tieStacks`, `matrixTables` and `positionLabels` from it (more kept exports).
- **Load cost:** the preflop request loads `preflop` (12.3 KB) + `preflopStudy` (4.5 KB) + this chunk (13.1 KB) + the worker `icm` chunk.
- **Main-thread split is correct:** `PreflopStudy-*.js` imports only index / display / pushfoldMulti.2 / icm / study shared chunks and contains no solver code (no `Float64Array`). `preflopGameErrors` / `preflopKey` / `REALIZATION` are tree-shaken in. StudyTab grew +1.3 / +0.4 KB, within its unchanged budget (AC 11 met). `bundle.worker.js` raw is 7.69 / 8.0 KB (96%).
- **Next step:** the next addition to `pushfoldMulti.ts`, or B-44's ICM payoffs in the preflop solver, will fail the budget. Either:
  - move the chip-accounting helpers (`posts` / `stealStacks` / `showdownStacks` / `tieStacks` / `confrontation`) to a small `lib/chips.ts` shared by both solvers, or
  - re-base `bundle.pushfoldMulti.js` to 1.15× with a written reason (worker chunk, off the first-paint path).
- **Budget gap:** add a budget for `bundle.display.js` (0.28 / 0.25 KB, now carries `PF_COLORS`; no budget since the B-6 rename).

### F-11 — Main-thread caches and per-solve equity work are bounded and cheap (Info)
- **Main-thread cache:** `recent = lru(8)` in `PreflopStudy.tsx:47` holds 8 × ≤ 292 KB ≈ 2.3 MB.
- **Report:** `preflopReport` takes 0.2 ms and is memoised on `[solved, shownNode]`; filter and hover changes do not recompute it.
- **Grid:** cells are memoised; a hover re-renders 2 cells, and switchHero renders in 14 ms with no solve (AC 10 holds).
- **Equity vs range:** `preflopEquities` runs once per solve in the worker (2.5 ms at 8-max UTG, max 15 ms), so the page never loads the 134 KB matrices.
- `foldThrough` is recomputed per hero, giving O(n² · 169²) per solve. A prefix product would make it O(n · 169²), which is irrelevant at n ≤ 9.

## Optimisations done
Bench-only (`src/` untouched as instructed), so output is unchanged by construction:

| change | before | after |
|---|---|---|
| `preflop.solve.9max.40bb.utg` added (worst sub-game, budget 6,000 ms) | not covered | 1,937 ms, ok |
| `preflop.solve.hu.50bb` added (worst HU, informational until F-1 is decided) | not covered | 382–530 ms |
| `preflop.solve.liveMemory` added (budget 16 MB); budget removed from the garbage-inclusive `preflop.solve.peakMemory` (reason in `_doc`) | 16.43 MB **FAIL** on unchanged code | 0.98 MB, ok |

`bench/check.mjs` now reports 1 budget failure: the known B-22 `drill.spot.9max.icm.pko.bubble.p90`. `npx tsc -p .` passes.

Proposed for the fixer (with proofs): F-6 loop fusion (bit-identical strategies on fixed inputs) and F-7 canonical keys (symmetry tests already prove equivalence). The decisions for B-43 are F-8 (encoding / budget) and F-9 (lazy EV recompute).
