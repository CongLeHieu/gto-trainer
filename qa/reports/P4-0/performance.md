# P4-0 performance review: postflop river solver (Rust/WASM)

Worktree `/home/user/wt-postflop` (branch `claude/project-thread-ilzz1q`, HEAD ffecbb5). Measured on the QA container (4 vCPU, Node 22.24, headless Chromium, load ~1). All bench results: `qa/reports/P4-0/bench-results.json` (`node bench/check.mjs P4-0`, compared with T-B-perf).

## 1. River solve: WASM build in Node

How it was measured: `bench/postflop.bench.ts` (new). It loads `src/lib/postflop/solver.wasm` and calls `solveRiver` the same way the lab worker does: step 25, target 0.1 % pot, cap 2,000. Each spot gets a fresh instance. Board Ks8h5d2c7s, pot 12bb, stack 60bb (SPR 5).
- narrow = the lab default ranges (98 / 103 combos).
- wide = BTN-vs-BB-like ranges (584 / 475 combos).
- sN = N bet sizes per player (0.75 / 0.33, 0.75 / +1.5), raise size 1x pot, rM = M raises allowed.

| spot | nodes (decision) | regret entries | iterations | solve ms | CFR ms/it | BR ms | WASM mem MB |
|---|---|---|---|---|---|---|---|
| labDefault (SPR 1.5, narrow, s2 r2) | 33 (12) | 3.2k | 150 | 18-45 | 0.14 | 0.12 | 1.25 |
| narrow s1 r0 | 15 (6) | 1.4k | 150 | 7-12 | 0.07 | 0.05 | 1.2 |
| narrow s1 r2 | 33 (12) | 3.2k | 225 | 20-33 | 0.14 | 0.19 | 1.3 |
| narrow s2 r2 | 57 (20) | 5.6k | 225 | 35-60 | 0.24 | 0.17 | 1.4 |
| narrow s3 r3 | 69 (24) | 6.8k | 275 | 51-93 | 0.30 | 0.22 | 1.5 |
| wide s1 r0 | 15 (6) | 7.4k | 125 | 39 | 0.30 | 0.23 | 1.6 |
| wide s1 r2 | 33 (12) | 16.9k | 200 | 143 | 0.72 | 0.55 | 1.9 |
| wide s2 r1 | 45 (16) | 23.3k | 200 | 195 | 0.98 | 0.75 | 2.0 |
| wide s2 r2 | 57 (20) | 29.7k | 225 | 168-283 | 1.25 | 0.86 | 2.6 |
| wide s3 r1 | 57 (20) | 29.7k | 200 | 252 | 1.15 | 0.55 | 2.8 |
| wide s3 r3 | 69 (24) | 36.0k | 250 | 224-256 | 0.95 | 0.66 | 2.6 |
| wide s3 r3 SPR 10 (stack 120) | 93 (32) | 48.7k | 350 | 422-426 | 1.16 | 0.87 | 3.0 |

What the table shows:
- r3 builds the same tree as r2 at SPR 5: the stack caps the raises first. At the lab default SPR 1.5, most sizes and every raise collapse to all-in, so the trees are tiny.
- Every spot converges to 0.1 % pot in 75-350 iterations. The worst realistic river takes about 0.43 s. WASM memory stays at 1.2-3.0 MB, from a 1.1 MB baseline.
- The exploitability check (2 best responses every 25 iterations) costs about 0.75 of one CFR iteration, so about 3 % overhead.
- About 20 ns per regret entry per traversal. That is slow for f64 multiply-add work and shows a lot of runtime headroom (F-2).

Browser (Chromium, `vite preview` on 4176, 3 runs):
- Opening `/?lab=postflop` takes 119-147 ms.
- The first "Giải" with a cold worker and WASM compile takes 118-138 ms end to end. The worker reports a 24-27 ms solve.
- A warm re-solve takes 62-81 ms. No console errors.

## 2. First-load bundle vs origin/main

Built from the merge-base e70a4b4, which has the same `index.js` / `index.css` as origin/main b5ba0d4. The branch is 5 commits behind origin/main.

| chunk | merge-base | branch | delta |
|---|---|---|---|
| index.js (first paint) | 192.50 / 64.30 KB | 192.88 / 64.44 KB | +0.38 raw / +0.14 gz (lab router in `main.tsx` + preload map entry) |
| index.css | 41.09 KB | identical (same hash) | 0 |
| LabPage.js / .css (lazy) | - | 8.71 / 3.73, 0.72 / 0.40 KB | new |
| postflopWorker.js (lazy) | - | 3.59 / 1.83 KB | new |
| solver.wasm (lazy, fetched by the worker) | - | 64.0 / 25.2 KB | new |
| Card.js (shared) | - | 0.18 / 0.19 KB | split out of DrillRun (-0.04 gz) |
| all other chunks | | ±0.01 KB gz (Rollup ids) | 0 |

`/` fetches no LabPage / postflop / wasm asset. Cold `/?lab=postflop` fetches only LabPage.js + .css. The worker and the wasm load on the first "Giải".

Verdict: effectively unchanged. The +0.14 KB gz is in `index.js`.

## 3. Benchmarks vs budgets (selected; full table in bench-results.json)

| id | value | budget | previous (T-B-perf) | delta | status |
|---|---|---|---|---|---|
| bundle.index.js.gzip | 64.70 KB | 65.0 | 60.80 | +6.4 % (all rounds since T-B) | near budget 99.5 % |
| bundle.index.js.prod.gzip | 66.94 KB | 67.0 | - | - | near budget 99.9 % |
| bundle.index.js.prod.raw | 200 KB | 205 | - | - | near budget 97.6 % |
| bundle.LabPage.js.gzip | 3.74 KB | 4.3 (new) | - | - | ok |
| bundle.postflopWorker.js.gzip | 1.82 KB | 2.1 (new) | - | - | ok |
| bundle.solver.wasm.gzip | 25.21 KB | 28.9 (new) | - | - | ok |
| postflop.river.labDefault | 18.95 ms | 70 (new) | - | - | ok |
| postflop.river.wide.s3.r3.spr10 | 422 ms | 650 (new) | - | - | ok |
| app.firstLoad.tti | 101 ms | 300 | 146 | -31 % | ok |
| bundle.index.css.raw / gzip | 40.13 / 13.05 KB | 13 / 3.8 | 8.72 / 2.62 | +360 % | FAIL, pre-existing on origin/main (same file hash), not this branch |
| drill.spot.9max.icm.pko.bubble.p90 | 9,472 ms | 8,000 | 13,441 | -30 % | FAIL, known (B-6 F-1), not this branch |

The other timing "regressions" vs T-B-perf (+12-49 %) come from code unchanged by this branch. Many rounds have passed since T-B-perf, so they are not attributable here.

## 4. Findings

- **F-1 (medium, budget)**: `src/main.tsx:26-34`.
  - Issue: the lab route adds +0.14 KB gz to first-paint `index.js`. That leaves `bundle.index.js.prod.gzip` at 66.94 / 67.0 KB, so about 60 bytes remain before the production first-load budget fails.
  - Scenario: the next first-paint feature (or the lab graduating to a tab) fails CI.
  - Fix: re-base the index budgets with a written reason now, or win back bytes before turn work. The `index.css` budget (13 / 3.8 KB vs 40 / 13 KB measured on main) is stale and needs the same written re-base. Owner: orchestrator, outside this branch.
- **F-2 (high for turn, fine for river)**: `crates/postflop/src/solver.rs:66-112, 240`.
  - Issue: `cfr` allocates on every node visit: `children.clone()`, `current_strategy` (`normalize` allocates), a `reach` Vec per action, and a `child_values: Vec<Vec>`. `terminal` / `showdown_sums` allocate 3 Vecs per showdown. That is about 20 ns per entry per traversal.
  - Scenario: a turn tree has ~500x more nodes (see F-3), so this overhead dominates.
  - Fix: per-depth scratch arenas (preallocated `Vec<f64>` stack indexed by depth), a children slice instead of a clone, regret matching written in place, and `showdown_sums` into caller buffers. Expected 1.5-3x, with output identical at a fixed iteration count. Gate it with a golden-file test like `tests/p3-fix.test.ts`.
- **F-3 (high, turn scaling)**: `crates/postflop/src/game.rs` `MAX_BUFFER_LEN = 16M` entries, with `regrets` + `strategy_sum` as f64 (16 B per entry).
  - Turn estimate from the same betting shape (wide ranges, turn pot 8bb, stack 80bb, s2 r2): 11 non-all-in call/check leaves x 48 river cards x ~20-30k entries ≈ 10-16M entries. That is 170-256 MB, at or over the cap.
  - At the measured 1-1.25 ms per river subtree per iteration: ~0.5 s per iteration x 200-300 iterations ≈ 100-150 s single-threaded.
  - Fix, in order of payoff:
    1. Suit isomorphism on the river card: 48 → ~12-36 distinct rivers on two-tone or monotone turns, none on rainbow.
    2. f32 regrets / strategy sums: halves memory, and enables SIMD.
    3. `wasm32 simd128` (`-C target-feature=+simd128`) on the hand loops.
    4. Parallel river subtrees across Web Workers with SharedArrayBuffer. This needs COOP/COEP headers in `vercel.json` and wasm threads, so it is a separate build. Simpler interim: chance-sample the river per iteration (CFR with sampled chance node) in a single thread.
    5. Raise the exploitability check interval with iterations, or check every 25 only once near the target.
  - Target: a turn s2 r2 solve within ~10 s and under ~150 MB.
- **F-4 (medium, turn)**: `crates/postflop/src/lib.rs:103-136` `export`, `postflop.ts:166-170` `.slice()`, and `postflopWorker.ts:27` `postMessage`.
  - Issue: the whole tree's average strategy is exported as f64, copied once out of WASM memory, then structured-cloned to the main thread. For the river that is ≤ 0.4 MB, which is fine.
  - Scenario: for a turn it would be 10M+ entries, about 80+ MB copied twice and kept on the main thread.
  - Fix: export per node on demand (path-indexed query to the worker), quantize strategies to u8 or u16 for display (as the roadmap suggests), and transfer the buffer instead of cloning it.
- **F-5 (low)**: `postflopWorker.ts:14`.
  - Issue: one long-lived instance, and WASM linear memory never shrinks. After a large turn solve the worker keeps the peak (up to 256 MB at the cap).
  - Fix: for turn solves, create a fresh `Instance` per solve (the module stays compiled, so this is cheap) or terminate the worker after a large solve.
- **F-6 (info)**: `Card.js` (0.19 KB gz) is now a shared chunk. It is fetched during the Drill prefetch on `/` (one extra tiny request, not render-blocking). No action.

## 5. Bench budget proposal (added; no existing budget changed)

- `bench/postflop.bench.ts` writes `bench/results/postflop.json`. To run it: `node --expose-gc node_modules/vite-node/vite-node.mjs bench/postflop.bench.ts`. It is not yet in `npm run bench`; adding it there means editing package.json, which is the orchestrator's call.
- `bench/check.mjs` now also reads `postflop.json`.
- `bench/budgets.json` has new entries only, with a `_doc_p40` explanation:
  - Time budgets at 1.5x the worst of 3 runs: `postflop.river.labDefault` 70 ms, `narrow.s3.r3` 140, `wide.s2.r2` 430, `wide.s3.r3` 390, `wide.s3.r3.spr10` 650 ms.
  - Memory and size budgets at 1.15x: `wide.s3.r3.spr10.wasmMemory` 3.5 MB; `bundle.LabPage.js` 10 / 4.3 KB, `bundle.LabPage.css` 0.85 / 0.5, `bundle.postflopWorker.js` 4.2 / 2.1, `bundle.solver.wasm` 73.6 / 28.9 KB.

## Optimizations done

None. The river is far inside any reasonable budget, and the F-2 / F-3 fixes belong to the turn step, with a golden-output test.
