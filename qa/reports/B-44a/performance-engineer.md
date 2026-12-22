# B-44a performance review (performance-engineer)

Branch `claude/project-thread-plq5ll` (PR 51) at 9768d9b vs origin/main b5ba0d4 (the merge base). Measured on the QA container (4 vCPU), 2026-12-22. Other QA agents were running at the same time (load average 1.3 to 4.0), so main and head were run **alternately, back to back**, and the comparison below uses ratios from those paired runs. Sizes are KiB (as in `bench/`). The main tree was a temporary worktree at /tmp/wt-perf-main. It has been removed.

Sources:
- `/tmp/b44/bench2.log`: the orchestrator's full `npm run bench`. It ran **before** origin/main was merged into the branch (its `bundle.*` rows are pre-merge, and its budgets are older).
- Fresh builds of head and main: /tmp/perfcmp/dist-{head,main}.
- `BENCH_ONLY=preflop` core run on head.
- `qa/scripts/b44a-perf-compare.ts` and `qa/scripts/b44a-perf-allopeners.ts`: main vs head comparison scripts.
- `node bench/check.mjs B-44a` → `qa/reports/B-44a/bench-results.json`. The core rows come from bench2, with the preflop rows replaced by the fresh run. The non-prod `bundle.*` rows were recomputed from the fresh head build. The app timings come from bench2.

## Benchmark table (preflop / affected ids)

| id | head | budget | main (paired) | delta | status |
|---|---|---|---|---|---|
| preflop.solve.9max.60bb.utg | 2,100 (quiet, bench2) / 2,531–2,945 (paired) ms, 540 it | ≤ 6,000 | 1,646–1,771 ms, 520 it | +55–70% | ok |
| preflop.solve.9max.40bb.utg | 1,704–2,492 ms, 410 it | ≤ 6,000 | 1,131–1,647 ms, 380 it | +25–50% | ok |
| preflop.solve.8max.25bb.utg | 1,065–1,168 ms, 300 it | ≤ 4,000 | 804–967 ms, 280 it | +20–35% | ok |
| preflop.solve.8max.25bb.btn | 299–316 ms | ≤ 1,000 | 273 ms | +10–15% | ok |
| preflop.solve.hu.40bb / hu.50bb | 140–204 / 192–313 ms | ≤ 500 | 223 / 166 ms | noise | ok |
| preflop.solve.9max.19bb.classic.utg | 1,173–1,868 ms, 350 it | ≤ 6,000 | 1,569 ms, 370 it | ≈ 0 | ok |
| all 8 openers, 9-max 60bb (sequential) | 9,785 ms | (none) | 6,443 ms | +52% | info (F-2) |
| all 8 openers, 9-max 40bb | 9,658 ms | (none) | 5,979 ms | +62% | info |
| all 7 openers, 8-max 25bb | 3,975 ms | (none) | 2,964 ms | +34% | info |
| preflop.solve.liveMemory (fresh process, fixed in this round, F-5) | 8.07 MB | ≤ 16 | 5.14 MB | +57% | ok |
| preflop.solve.peakMemory (in-process, informational) | 0.0 / 18.0 MB | n/a | 8–15 MB | unreliable | — |
| preflop.equities.8max.utg (worker, per load/solve) | 5.6–6.5 ms | n/a | 2.2–3.5 ms | ×2–2.5 | info (F-3) |
| equities 9-max 60bb UTG | 6.1–8.2 ms, payload 167 KB JSON | n/a | 2.3–3.6 ms, 33 KB | ×2.5–3.5, ×5 | info (F-3) |
| preflop.grid.decode.ring.b8 (s40, decode+eval+equities) | 28.5 ms (26.7 bench2; 36–43 paired) | ≤ 30 | 16–20 ms (19.0 DRILL-2) | +50–100% | ok, 95% (F-3) |
| preflop.grid.decode.ring.b8.s60 (**new**) | 28.6 ms (40–44 paired) | ≤ 30 (new) | 16–17 ms | ×2.4 | ok, 95% |
| preflop.report.node (main thread) | 0.38 ms | ≤ 10 | 0.26 ms | — | ok |
| preflop.grid.file.max.gzip | 11.79 KB | ≤ 12 | 9.68 | +21.8% | ok, **98.2%** (F-4) |
| preflop.grid.total.gzip | 967 KB | ≤ 1,500 | 880 | +9.9% | ok |
| preflop.grid.total.raw | 3,901 KB | ≤ 4,000 | 3,695 | +5.6% | ok, **97.5%** |
| preflop.grid.prefetch.max.gzip | 61.8 KB | ≤ 70 | 53.9 | +14.7% | ok |
| **bundle.preflopService.js** (worker) | 27.52 / 11.16 KB | ≤ 26.1 / 11.0 | 22.92 / 9.53 | +20% / +17% | **FAIL** (F-1) |
| **bundle.preflopStudy.js** (main-thread, lazy) | 10.57 / 4.63 KB | ≤ 8.15 / 4.0 | 7.11 / 3.49 | +49% / +33% | **FAIL** (F-1) |
| bundle.PreflopStudy.js (main-thread, lazy) | 14.79 / 5.79 KB | ≤ 15.8 / 6.25 | 13.69 / 5.37 | +8% | ok, 92.6% |
| bundle.worker.js, index.js, all other chunks | identical to main | — | — | 0 | ok |
| app.study.preflop.first / .tbt | 167 ms / 0 | ≤ 500 / 50 | 237 | — | ok |
| app.study.preflop.switchStack | 72 ms | ≤ 150 | 74 | — | ok |
| app.study.preflop.switchHero | 23.9 ms | ≤ 150 | 18.2 | noise | ok |
| app.study.preflop.offGrid (27bb 8-max BTN solve) | 355 ms | ≤ 4,000 | 419 | — | ok |
| bundle.index.css (origin/main, not this diff) | 40.13 / 13.05 KB | ≤ 13 / 3.8 | same on main | — | **FAIL on main** (F-6) |

Other `check.mjs` FAILs are outside this diff: pushfold.solve.5bb/20bb, drill.spot.9max.icm.pko.bubble.p90 and drill.payoffs.split3.max. The code behind them is unchanged, and these results move with host load in bench2.

## Findings

### F-1 (High: `npm run bench` fails) Two bundle budgets fail because of this diff
- `bundle.preflopService.js` (worker chunk): 22.92/9.53 → **27.52/11.16 KB**, over 26.1/11.0. The growth is the format-3 decoder, the 4-bet / 5-bet evaluation (cfv, best response, accumulators, `calledPot`), and `preflopEquities` for 7 node kinds (src/lib/preflop.ts, src/lib/preflopStudy.ts:290).
- `bundle.preflopStudy.js` (a **main-thread** lazy chunk, shared by PreflopStudy and RangeImport; it does not contain `preflopEquities`, which I checked on an unminified build): 7.11/3.49 → **10.57/4.63 KB**, over 8.15/4.0. The growth is the 5 new node kinds (labels, titles, `laterRange`, `FACING_WHAT`, Vietnamese copy) plus `preflopSizes` / 4-bet sizing pulled in from preflop.ts.
- Main-thread growth for the Preflop Study view is +1.56 KB gz (PreflopStudy +0.42, preflopStudy +1.14). Both chunks are off the first-paint path, and app.study.preflop.first holds at 167 ms with TBT 0.
- **Proposed re-base** (not applied; for the fixer or orchestrator to take with this reason), 1.15x of measured:
  - preflopService.js → **31.7 / 12.9 KB**.
  - preflopStudy.js → **12.2 / 5.35 KB**.
  - Reason: new tree branches and Study nodes required by spec §9.1/§9.3; lazy chunks; no first-paint impact.
  - The §8.7 "1 KB gz main-thread allowance" for the preflop UI was already exceeded in B-43. Restate it in the `_doc` entry.
- Alternative before re-basing: check whether the 4-bet sizing constants that preflopStudy imports could come from a small shared module, which would avoid pulling preflop.ts helpers into the main chunk. Expected saving is small (~0.3 KB gz), so a re-base is reasonable.

### F-2 (Medium: fine today, a risk for B-44b) Solver cost per iteration is up 45–70% at 9-max deep stacks
- src/lib/preflop.ts, `preflopSubgame` evaluate (~l.751–782) and the responder accumulation (~l.884–901).
- Paired runs, 9-max 60bb UTG: 3.2–3.4 → 4.7–5.5 ms/iteration. Iteration counts are about the same (520 → 540).
- CPU profile (3× this solve), preflop self time 4.56 s → 7.18 s (+57%):
  - `evaluateResponders` 2.07 → 3.13 s.
  - `sums` 1.00 → 1.79 s (two extra sparse N² passes per branch: `tmp3` over w4, `tmp4` over win/tie).
  - `evaluateOpener` 0.53 → 0.82 s.
- Complexity is still O(iterations · responders · N²). Nothing grows worse in seats or stacks; the factor is constant.
- Single sub-games stay far under budget (worst 2.9 s vs 6 s) and run in the worker with progress.
- **Where it breaks:** B-44b (§9.5) solves the openers **backward from the SB** for ICM, so one on-demand ICM request needs every opener of the table in sequence. The chipEV cost of that alone is now **9.7–9.8 s at 9-max 40–60bb** (main: 6.0–6.4 s). That is above the 8 s ICM spec limit before any ICM payoff cost.
- Proposed fixes, all provably output-identical (same per-accumulator summation order, so bit-identical; check with the tests/p3-fix.test.ts golden at fixed iterations):
  1. In the responder accumulation, fold the separate `K4/S4/K5/B5/T5` x-loop into the existing `has3` per-h x-loop, so `w[i]` / `wWin[i]` are loaded once per row.
  2. In evaluate, compute the `tmp3` (vC4 · w4) and `tmp4` (vJ5 · win/tie) sums in one pass over the union of their non-zero x (a 4-vector `sums` variant).
  3. For B-44b specifically, keep these out of the main loop: warm-start each ICM sub-game from the chipEV grid profile (far fewer iterations), and add a full-table budget (e.g. `preflop.solve.9max.60bb.allOpeners.icm`) to the spec before building it.

### F-3 (Medium) The worker's cost per grid load doubled; equities are computed eagerly for 7 kinds
- src/lib/preflopService.ts:138 and :174 call `preflopEquities` on every grid load and every solve. src/lib/preflopStudy.ts:290–293 runs `equityVs` (169 × `vsRange`, O(N²)) for every (kind, seat) whose node exists, **even when the villain range is empty**, and the result is NaN anyway.
- Measured:
  - Equities: 2.3–3.6 → 6.1–8.2 ms (9-max 60bb UTG).
  - Decode + evaluate: ~15 → ~30–34 ms (the 2 evaluation passes inherit F-2's per-iteration cost).
  - `preflop.grid.decode.ring.b8` is at 95% of its 30 ms budget, and 36–44 ms under contention.
  - The structured-clone payload to the page went from 33 KB to 167 KB of number arrays per load (7 × 8 × 169 doubles, many NaN), which the main thread pays for on deserialisation.
- The bench's "worst case" (s40) is no longer the worst: at 40bb most 4-bets exceed 40% of the stack, so 60bb has more branches. I added `preflop.grid.decode.ring.b8.s60` with the same 30 ms budget.
- Fixes, all output-unchanged:
  - (a) Skip `equityVs` when the villain range weight is 0 (emit a constant NaN row).
  - (b) Send equities as one `Float32Array` per kind (transferable). Float32 is ample for a displayed percentage, but it is still a documented change of precision. Alternatively, keep Float64 transferred.
  - (c) Optional: compute the 5 after-raise kinds lazily when the Study view first asks for a node of that kind. This cuts per-load work about 3.5x but adds a worker round-trip on the first switch to such a node.

### F-4 (Low–Medium) Grid sizes have about 1–2% headroom
- `preflop.grid.file.max.gzip` is 11.79 KB vs 12 (98.2%). By my gzip -9 sum the largest file, pf-cl0.125-9max-o2-s50.json, is 12,176 B. `preflop.grid.total.raw` is 3,901 vs 4,000 KB (97.5%). Prefetch (61.8 / 70) and total gz (967 / 1,500) are fine.
- B-44b ships no grid (ICM is on demand), so nothing fails soon. But any further chipEV node in the shipped tree (e.g. B-45 drills needing more stored rows) will fail.
- **Do not re-base now**: 12 KB is the §8.7 spec number.
- If more rows are needed, first drop `vs4betRaise` / `vs5bet` rows of classes below `PREFLOP_REACH_EPS` × the opener's 4-bet frequency, or quantise those rare rows more coarsely.
- Note: each grid regeneration adds about 1 MB gz of new blobs to git history (the pack is 22 MB today). That is fine for now, but worth batching regenerations.
- `npm run build:preflop` took 4 min 44 s vs 2–2.5 min before (F-2's factor). The budget is 20 min, informational.

### F-5 (Medium, bench defect, fixed in this round) `preflop.solve.liveMemory` measured nothing
- bench/core.bench.ts read **0.000 MB in every run** since B-43 (including DRILL-2's results). The in-process post-GC baseline still held memory that was freed later, so every sample was below it, and the 16 MB budget guarded nothing.
- It is now measured in a fresh child process (new `bench/preflop-live.ts`, spawned by core.bench.ts). Result: **8.07 MB** on head vs 5.14 MB on main with the same method. That is +2.9 MB: the w4 share table per 4-bet branch (169² × 8 B = 223 KB each) plus extra stretched-equity memo entries. It is within 16 MB.
- `preflop.solve.peakMemory` (in-process, no budget) has the same flaw: 0.0 MB in my run vs 18.0 in bench2. I recommend removing it or moving it into the child process too.

### F-6 (Medium, **outside this diff**: origin/main since B-75) The first-paint CSS grew 3.5x and fails its budget on main
- `bundle.index.css` is 40.13 / 13.05 KB vs the 13 / 3.8 budget. The file is byte-identical on main and head.
- src/main.tsx:7 imports `@fontsource/phudu/700.css`. Vite inlines the small font subsets under `assetsInlineLimit` as base64 (1 woff + 2 woff2, about 6.6 KB gz) into **render-blocking** CSS, alongside external woff/woff2 files. The rest is B-75 styling: CSS without the fonts is 32.9 KB raw / 6.7 KB gz vs 12.5 / 3.7 before.
- B-75 had no performance review, so nobody re-based or caught this.
- On loopback, FCP is 108–116 ms either way. On a slow 3G-class link, +9.3 KB gz on the critical path is roughly +0.2 s.
- Fix: in vite.config, make `build.assetsInlineLimit` a function that returns `false` for `.woff` / `.woff2` (fonts are `font-display: swap`, so that is safe). Then re-base the remaining CSS with a written reason in a separate main-branch task. It should not block this PR, but it will keep `npm run bench` red until handled.

### F-7 (Info) Budgets near their limit that this diff does not touch
- `bundle.DrillTab.js` 41.46 / 15.60 vs 41.6 / 15.7 (99.7 / 99.4%).
- `bundle.index.js` gzip 64.30 vs 65 (98.9%).
- `bundle.index.js.prod` gzip 97.9%.
- Unchanged by B-44a; listed so the next feature on those paths budgets for them.

## Optimisations / changes made in this round (bench only, no `src/` change)
- `bench/preflop-live.ts` (new) and bench/core.bench.ts: liveMemory measured in a child process. 0.000 → 8.07 MB, a real measurement now.
- bench/core.bench.ts: new id `preflop.grid.decode.ring.b8.s60`. `BENCH_ONLY=preflop` runs just the preflop solver / grid cases (about 40 s).
- bench/budgets.json: `preflop.grid.decode.ring.b8.s60` ≤ 30 ms (a new id, same budget as s40) and a `_doc_b44a` entry. **The bundle re-bases in F-1 are proposed, not applied.**
- `qa/scripts/b44a-perf-compare.ts`, `qa/scripts/b44a-perf-allopeners.ts`: the main vs head comparison scripts (`ROOT=<checkout>`).
- `qa/reports/B-44a/bench-results.json`: the baseline for the next round (provenance as described above).

No solver optimisation was implemented: `src/` is outside this agent's write scope in a parallel QA round. The F-2 / F-3 fixes are listed for the fixer, with the output-equality proofs they need.
