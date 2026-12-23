# P4-1 performance review: postflop turn + river solver (Rust/WASM)

Worktree `/home/user/gto-trainer`, branch `claude/project-thread-9m4efc`, HEAD 36cc372. Measured on the QA container: 4 vCPU Xeon 2.1 GHz, Node 22.24, headless Chromium, `vite preview` on port 4176. Full results are in `qa/reports/P4-1/bench-results.json`, produced by `BENCH_PREV=P4-0 node bench/check.mjs P4-1` (postflop + app benches; the core bench was not re-run). Prototype code and scripts are in `qa/reports/P4-1/perf-proto/`. Nothing under `src/` or `crates/` was changed.

## 1. Turn solves (new `postflop.turn.*` ids)

How it was measured:
- Bench: `bench/postflop.bench.ts`, the committed `solver.wasm`, run the way the lab runs it: step 25, target 0.3 % pot, cap 2,000 iterations.
- Spot: board Ks8h5d2c, pot 12bb, 1 raise of 1x pot, all-in added.
- Each spot was solved 3 times (2 full runs + 1 turn-only run).
- `turn.labDefault` is a new spot: the lab's turn sample exactly (narrow ranges, OOP bets 50 %, IP bets 50 / 100 %, stack 30).

| id | entries | iterations | solve ms (3 runs) | CFR ms/it | BR ms | WASM MB | budget (new) |
|---|---|---|---|---|---|---|---|
| turn.labDefault | 374k | 100 | 1,215 / 1,215 / 2,028 | 12-14 | 10 | 5.3 | 3,100 ms, 6.1 MB |
| turn.narrow.s1.r1.st30 | 183k | 75 | 569 / 780 / 568 | 7.0-7.6 | 5.4 | 3.5 | 1,200 |
| turn.narrow.s1.r1.st60 | 414k | 125 | 1,924 / 2,569 / 2,137 | 13-18 | 10.6 | 6.0 | 3,900 |
| turn.narrow.s2.r1.st30 | 796k | 100 | 2,549 / 2,878 / 3,172 | 25-28 | 20 | 10.3 | 4,800 |
| turn.narrow.s2.r1.st60 | 1.21M | 175 | 7,386 / 7,025 / 7,884 | 40-43 | 36 | 13.4 | 12,000 |
| turn.wide.s1.r1.st30 | 962k | 75 | 2,356 / 2,605 / 2,745 | 27-36 | 21 | 9.8 | 4,200 |
| turn.wide.s1.r1.st60 | 2.18M | 150 | 11,169 / 10,750 / 10,586 | 57-67 | 54 | 19.9 | 17,000 |
| turn.wide.s2.r1.st30 | 4.20M | 125 | 18,315 / 19,234 / 17,703 | 131-135 | 101 | 36.8 | 29,000 |
| turn.wide.s2.r1.st60 | 6.37M | 200 | 42,258 / 41,407 / 38,789 | 176-212 | 146 | 53.3 | **60,000** (lab deadline), 62 MB |

What the table shows:
- **Cost per entry is constant.** Every spot costs about 30 ns per regret entry per iteration, both traversals included (river: 28-29 ns). So turn time ≈ entries × 30 ns × iterations.
- **Iterations stay modest.** Turn spots need 75-200 iterations to reach 0.3 % pot.
- **Memory is far below the cap.** WASM memory is 3.5-53 MB. The cap is 16M entries, about 128 MB of regrets plus strategy sums.
- **Budgets follow `_doc_p40`.** Most are 1.5x the worst of the 3 runs. `turn.wide.s2.r1.st60` is the exception: its budget is the lab's 60 s turn deadline, because 1.5x would allow 63 s and hide a solve that stops unconverged in the browser.
- **Where the budgets are recorded.** The `_doc_p41` note in `bench/budgets.json` documents this. No existing budget was changed.

Browser check (Chromium, `/?lab=postflop`, `bench/results/dist`):

| spot | wall time | worker-reported solve | result | main-thread long tasks |
|---|---|---|---|---|
| lab turn sample, run 1 | 1.35 s | 1.2 s | 100 it, 0.22 % | 0 |
| lab turn sample, run 2 | 1.85 s | 1.5 s | 100 it, 0.22 % | 0 |
| lab river sample | 115 ms | 22 ms | 150 it, 0.07 % | 0 |
| wide, 33/75, r1, stack 60 | 42.6 s | 42.2 s | 200 it, 0.26 % | 0 |
| wide, 33/75, r2, stack 60 | 50.2 s | 49.8 s | 200 it, 0.28 % | 0 |
| wide, 33/75/150, r1, stack 90 | 64.8 s | **64.2 s** | 175 it, **0.53 %**, "Chưa hội tụ" notice shown | 0 |

- Browser timings match Node.
- There were no console errors.
- TBT stayed at 0: all solving runs in the worker.

## 2. River ids after the f32 storage change

- **Single-run check.** Against P4-0, the river ids show +12-80 % "REGRESSION" flags. These are single-run host noise: `wide.s2.r3` is the same tree as `wide.s2.r2`, yet it read 297 ms against 158 ms in the same run.
- **Interleaved A/B.** I compared the P4-0 wasm (96bc3a5, extracted with `git archive`) with the P4-1 wasm, river only, 3 runs each, alternating:
  - Narrow spots: within ±2 % on both the median and the minimum, with identical iteration counts.
  - Wide spots: medians within -28 % / +29 % in both directions, with no consistent sign. Iteration counts are equal or lower with f32 (wide.s3.r3 250 → 225, spr10 350 → 300).
  - Example: wide.s3.r3.spr10 median 556 ms with the P4-0 wasm vs 398 ms with the P4-1 wasm.
- **Verdict: no regression.** All river budgets pass:
  - labDefault 22.7 / 70 ms
  - narrow.s3.r3 64.9 / 140 ms
  - wide.s2.r2 158 / 430 ms
  - wide.s3.r3 203 / 390 ms
  - spr10 488 / 650 ms
  - spr10.wasmMemory 3.06 / 3.5 MB

## 3. Benchmarks vs budgets (selected; full table in `bench-results.json`, previous = P4-0)

| id | value | budget | previous (P4-0) | delta | status |
|---|---|---|---|---|---|
| bundle.LabPage.js.raw / gzip | 13.68 / 5.44 KB | 10 / 4.3 | 8.71 / 3.74 | +57 % / +45 % | **FAIL** (lazy, this branch) |
| bundle.LabPage.css.raw / gzip | 1.50 / 0.67 KB | 0.85 / 0.5 | 0.72 / 0.40 | +109 % / +69 % | **FAIL** (lazy, this branch) |
| bundle.postflopWorker.js.raw / gzip | 5.05 / 2.35 KB | 4.2 / 2.1 | 3.59 / 1.82 | +41 % / +29 % | **FAIL** (lazy, this branch) |
| bundle.solver.wasm.raw / gzip | 76.04 / 30.30 KB | 73.6 / 28.9 | 64.02 / 25.21 | +19 % / +20 % | **FAIL** (lazy, this branch) |
| bundle.index.js.raw / gzip | 193.2 / 64.80 KB | 200 / 65 | 192.9 / 64.70 | +0.2 % | ok (gzip near budget, 99.7 %) |
| bundle.index.js.prod.gzip | 67.01 KB | 67.0 | 66.94 | +0.1 % | FAIL, pre-existing: same byte size (205,137 B) on origin/main c56afad |
| bundle.index.css.raw / gzip | 42.11 / 13.51 KB | 13 / 3.8 | 40.13 / 13.05 | +5 % | FAIL, pre-existing: same file hash on origin/main (P4-0 F-1) |
| app.firstLoad.tti / tbt | 112 / 0 ms | 300 / 50 | 101 / 0 | +11 % (host) | ok |
| postflop.turn.labDefault | 2,028 ms | 3,100 (new) | - | - | ok |
| postflop.turn.wide.s2.r1.st60 | 38,789 ms | 60,000 (new) | - | - | ok (65-70 % of the lab deadline) |
| postflop.turn.wide.s2.r1.st60.wasmMemory | 53.25 MB | 62 (new) | - | - | ok |
| postflop.river.wide.s3.r3.spr10 | 488 ms | 650 | 422 | +16 % (noise, see §2) | ok |

Notes:
- **First-paint path unchanged.** The production `index.js` and `index.css` from this branch are byte-for-byte the same size as origin/main's. `/` downloads no lab asset.
- **Other flags.** The remaining app REGRESSION flags vs P4-0 (+10-48 %) come from code unchanged by this branch (B-44a/b merged since P4-0) and from host load (loadavg 1.75 during the app bench).

## 4. Hot spots in `crates/postflop/src/solver.rs` (turn trees)

How it was profiled:
- Native callgrind (instruction counts, deterministic) of the crate on `turn.wide.s1.r1.st30`: 3 iterations + 1 exploitability.
- WASM timings with `perf-proto/wab.ts`: fresh instance, 5 interleaved rounds, minimum.
- Node counts with `perf-proto/count.rs`:
  - wide.s1.st30: 776 decision nodes (8 on the turn), 486 folds, 816 showdowns (192 of them all-in runouts), 7 chance nodes.
  - wide.s2.st60: 4,432 decision nodes, 3,566 folds, 4,272 showdowns (288 of them all-in runouts), 15 chance nodes.

| where | share of instructions | verdict |
|---|---|---|
| `showdown_sums` (solver.rs:177-205, incl. its `compat_totals` call) | **58.5 %** inclusive | the hot spot; 8.3 % of all instructions are slice bounds checks inside it |
| `compat_totals` (game.rs:186), all callers | 21.5 % inclusive | about half from folds (solver.rs:162), half from showdowns (solver.rs:204) |
| `terminal` (solver.rs:157) total | 69.5 % inclusive | terminals dominate; decision-node work is ~18 % |
| `cfr` decision loops (solver.rs:121-153) | ~18 % self | of which ~4 % bounds checks |
| libc `memset` (zeroing new `Vec`s) | 6.6 % | mostly `vec![0.0; n]` in showdown_sums / terminal |
| exploitability (BR, every 25 it) | BR ≈ 0.72-0.80 of one CFR iteration | ≈ 3 % of a solve, plus the step-25 overshoot (§F-4) |

What I measured for the four areas you named:
- **Allocations per node in `cfr` / `evaluate` are NOT a hot spot.**
  - Prototype: an allocation-free `cfr` with a scratch free list, no `children.clone()`, child values in one pooled block, chance copies into reused buffers. It is bitwise identical to HEAD (same exploitability and EV to all printed digits at 5 / 10 / 20 iterations).
  - Result: 0-2 % in WASM, which is within noise (26.23 vs 26.26 ms/it; 104.5 vs 105.6 ms/it). Native instructions went up 9 % (extra zeroing).
  - This retracts the 1.5-3x estimate of P4-0 F-2. dlmalloc is cheap next to the O(hands) arithmetic per node.
- **Chance-node reach copies (`deal`, solver.rs:77 and :108) are <1 %.** They make 2 copies of n_hands per river per chance visit. Each river subtree behind them costs tens of node visits × actions × hands.
- **Recomputing `compat_totals`: worth about 5 %.**
  - Prototype A (`perf-proto/solver.single-sweep-showdown.rs`): one ascending sweep with "< s" and "≤ s" card sums plus one pass for the opponent total, writing values in place.
  - It makes no temporaries and needs no descending sweep or separate compat pass.
  - Result: -5.3 % instructions, -3 to -10 % WASM time (noisy).
  - It is NOT bitwise identical: l = total − le rounds differently. The f32 regrets amplify that chaotically (expl after 20 it: 3.309 → 3.371 %; after 50 it: 0.601 → 0.611 %), so it needs a tolerance test.
  - A bitwise-identical variant B (same expressions, no temporaries, `perf-proto/solver.bitwise-terminal-and-alloc-free-cfr.rs`) saves -4.1 % instructions but nothing measurable in WASM.
- **The exploitability check costs about 3 % in BR time.** Granularity costs more: the solve overshoots its target by 12 iterations on average (~6 % of a 200-iteration solve) and its deadline by up to one step (§F-4).

Conclusion:
- The per-node work is already O(hands) and reasonably tight. Constant-factor work buys about 1.2-1.4x in total.
- The big multipliers are structural: parallel river subtrees, suit isomorphism and fewer evaluated terminals. They are ranked in F-1 below.

## 5. Findings

- **F-1 (high, turn scaling): `crates/postflop/src/solver.rs:100-153` with `src/lib/postflop/postflopWorker.ts`.**
  - Issue: the solve is single-threaded. Above 99.6 % of the work sits in the 48 independent river subtrees under each turn chance node; only 8-16 decision nodes are on the turn itself.
  - Where it breaks: wide ranges with 2 sizes at SPR 5 take 42 s (r1) to 50 s (r2) on this container. Wider settings do not converge within 60 s (§F-2).
  - Fix options, ranked by expected gain. All are exact unless noted.
    1. **River subtrees across k Web Workers: est. 2.5-3.5x on 4 cores.** This needs no SharedArrayBuffer and no COOP/COEP headers.
       - Each worker owns 48/k rivers of every chance node, in its own WASM instance and memory.
       - Per traversal, the coordinator computes the turn-level reach at each chance node (the turn tree is tiny) and posts those vectors, about 15 chance nodes × 1,100 hands × 8 B ≈ 130 KB.
       - The workers return the per-chance values. That is 2 round trips per iteration (~1 ms) against 200 ms of work.
       - The results are identical if the per-river values are summed in a fixed card order.
    2. **WASM `simd128` (`RUSTFLAGS=-C target-feature=+simd128` in `scripts/build-wasm.sh`): measured -7 to -9 % CFR time** (24.5 vs 26.3 ms/it, 96.6 vs 105.6 ms/it).
       - Output is bitwise identical (same exploitability at fixed iterations).
       - The wasm grows 1.2 KB raw.
       - Browser support: Chrome 91, Firefox 89, Safari 16.4.
       - This is the cheapest win.
    3. **Skip terminals whose opponent reach is all zero: est. 3-11 %.** The terminal's value is exactly 0 there.
       - Measured share of terminal visits with all-zero opponent reach: 4.7-6.8 % on wide ranges and 10.6-18 % on narrow ranges, growing as the strategy sharpens.
       - The output stays identical up to the sign of zero.
    4. **Precompute all-in runouts: est. 5-12 % at SPR 2.5, 2-4 % at SPR 5.** Not bitwise identical, so it needs a tolerance test.
       - An all-in chance node does 48 showdown sweeps plus 96 reach copies per visit. All-in runouts are 24 % of showdown nodes in wide.s1.st30 and 7 % in wide.s2.st60.
       - Since x0 = x1 there, the value is (pot/2 + x)·(D·opp) + pot/2·compat. D is a per-board n0×n1 matrix of (win − lose) averaged over the rivers (f32, 1.2 MB for wide ranges).
       - This replaces the sweeps with one matrix-vector product.
    5. **Single-sweep showdown + shared `compat` at traverser nodes, plus `get_unchecked` / iterator loops in the sweeps: est. 8-15 %.**
       - The fold child and the call child of a traverser node see the same opponent reach.
       - Bounds checks are 12 % of instructions.
       - Prototype A measured -5.3 % instructions on its own.
       - It needs a tolerance test, not a golden-bitwise test.
    6. **Suit isomorphism on the river card: board-dependent.**
       - 1.0x on rainbow and 2-1-1 turns (about 69 % of turns, including the bench board).
       - 1.37x on 2-2 and 3-1 turns (48 → 35 rivers).
       - 2.3x on monotone turns (48 → 21 rivers).
       - It needs suit-symmetric ranges, which the lab's class-string ranges always are.
  - Combined estimate, 1 + 2 + 3 + 5: about 4x on 4 cores, so wide.s2.r1.st60 42 s → about 10-12 s.

- **F-2 (high, lab limit): `src/components/PostflopLab.tsx:42` (turn deadline 60 s) and `crates/postflop/src/game.rs:121` (`MAX_BUFFER_LEN` 16M).**
  - Spots that will not converge in a browser within 60 s:
    - **Fails on this container:**
      - wide ranges, 3 sizes, r1, stack 90 (est. 9M entries): stopped at 64.2 s and 175 it with 0.53 % pot; the notice was shown.
      - Any tree above ~9M entries: about 30 ns × 200 it × 9M ≈ 54 s.
    - **Fails on hardware about 1.2-1.5x slower** (most laptops on battery, every phone):
      - wide 2 sizes r1 st60 (6.4M entries, 42 s here)
      - wide 2 sizes r2 st60 (≈7M, 50 s)
      - wide 3 sizes r1 st60 (est. 39-65 s from 261 ms/it)
      - wide 2 sizes r1 st90 / SPR 7.5 (287 ms/it → 43-72 s)
    - **Fail on a 2-3x slower phone:** wide.s2.r1.st30 (18 s here) and wide.s1.r1.st60 (11 s).
    - **Safe everywhere:** narrow ranges up to 2 sizes at stack 60 (≤ 8 s here), and the lab samples (turn 1.2-2.0 s, river 22 ms).
  - The tree cap (16M entries) admits trees that need ~100-250 s at this speed. A tree is rejected only above 16M; 4 sizes with 1 raise at stack 60 is already rejected.
  - Proposed fix:
    - Export `buffer_len` from `pf_new` (or an estimate function), and show an ETA before solving: "≈ entries × 30 ns × 150 it". The constant should be calibrated in the worker by timing the first `run(1)`.
    - Warn above ~25 s.
    - Optionally lower the turn cap to ~8M entries until F-1 lands.

- **F-3 (medium, bundle budgets): the lazy lab chunks exceed their P4-0 budgets.**
  - Measured growth: LabPage.js +1.70 KB gz, LabPage.css +0.27, postflopWorker.js +0.53, solver.wasm +5.1 KB gz.
  - The growth comes from the turn mode UI, the river picker, on-demand street loading, the worker keeping the solve and the street request, and chance nodes with per-street export in Rust.
  - All of it is off the first-paint path: `/` fetches none of these files, and index.js / index.css match origin/main byte for byte.
  - Proposed re-base at 1.15x of measured (raw / gzip KB):
    - `bundle.LabPage.js` 15.7 / 6.3
    - `bundle.LabPage.css` 1.75 / 0.8
    - `bundle.postflopWorker.js` 5.8 / 2.7
    - `bundle.solver.wasm` 87.5 / 34.9; this already covers +1.2 KB raw for `simd128`.
  - Written reason: lazy lab assets, the turn feature required them, and the lab is a prototype route.
  - **Not applied.** The orchestrator or fixer decides, as in B-44a.
  - Pre-existing failures to re-base outside this branch (both are the same on origin/main):
    - `bundle.index.js.prod.gzip`: 67.01 vs 67.0 KB
    - `bundle.index.css.*`: 42.1 / 13.5 vs 13 / 3.8 KB

- **F-4 (medium, deadline and progress granularity): `src/lib/postflop/postflopWorker.ts:38` and `src/lib/postflop/postflop.ts:243-253`.**
  - Issue: `step: 25` is in iterations, not time. At 200-400 ms per iteration, one step takes 5-10 s, and the deadline check happens only after a step and its exploitability check.
  - Measured on the 3-size stack-90 spot:
    - The progress text stayed at "Đang giải… 0 vòng" for the first ~8 s.
    - It then moved about every 9-10 s.
    - The solve stopped at 64.2 s against the 60 s limit.
    - At the 16M cap, one step is about 13 s, so the overshoot can reach ~73 s.
  - The step also overshoots the target: 12 extra iterations on average, about 6 % of a 200-iteration solve.
  - Fix:
    - Run in time slices: pick n so that `run(n)` takes about 0.5-1 s, measured from the first `run(1)`.
    - Post progress after each slice.
    - Check exploitability on its own schedule, for example when the projected time to target is below one slice. Exploitability falls roughly like C/t; extrapolate from the last two checks.
    - Clamp the last slice to the remaining deadline.
  - Expected: the deadline is met within ~1 s, progress updates every ≤ 1 s, and about 3-6 % fewer wasted iterations. Output at a fixed iteration count is unchanged.

- **F-5 (low, memory): `crates/postflop/src/game.rs:121`.**
  - Memory is fine at measured sizes: 53 MB for the worst bench spot.
  - At the 16M cap: 128 MB of regrets and strategy sums, about 15 MB of hand tables, plus the street export. The worker keeps the solve alive for river browsing, and WASM memory never shrinks.
  - The P4-0 F-5 advice still holds: use a fresh instance per turn solve when the previous peak was above ~64 MB. The worker already replaces the instance after a trap.
  - If F-1 option 1 lands, each worker holds 1/k of the regrets, so the per-worker peak falls with k.

- **F-6 (info): `hand_ev_equity` (solver.rs:262-290) runs in `export`.** Per player it does one full Average evaluation, 48 river sweeps and `skip.contains` (O(n × 25)), on top of an exploitability call. Together that is ≈ 1.5-2 CFR iterations, under 1 % of a solve. No action.

## 6. Bench changes (bench/ only)

- **`bench/postflop.bench.ts`:**
  - New spot `postflop.turn.labDefault`: the lab turn sample exactly.
  - `PF_WASM=<path>` benchmarks another wasm build, for example a fixer's prototype.
  - `PF_ONLY=<substring>` filters ids, for example `PF_ONLY=river.` or `PF_ONLY=turn.wide`.
  - Filtered or alternative runs write `bench/results/postflop.partial.json`, so they never replace the `postflop.json` that `check.mjs` reads.
- **`bench/budgets.json`:**
  - New budgets for `postflop.turn.*`: labDefault, all 8 grid spots, and 2 memory ids.
  - New `_doc_p41` note.
  - No existing budget changed.

## Optimizations done

None in `src/` or `crates/` (out of scope for this agent). The prototype measurements, all on wide turn spots, are:

| prototype | output vs HEAD | native instructions | WASM CFR ms/it (wide.s1.st30 / wide.s2.st30, min of 5) |
|---|---|---|---|
| HEAD | - | 1.442 G | 26.26 / 105.61 |
| + `simd128` build flag only | bitwise identical | - | 24.48 / 96.64 |
| A: single-sweep showdown, no temporaries | tolerance (chaotic f32 drift, expl 0.601 → 0.611 % at 50 it) | 1.365 G (-5.3 %) | 23.77 / 102.95 |
| B: same terminal, bitwise variant | bitwise identical | 1.383 G (-4.1 %) | within noise |
| B + allocation-free `cfr` | bitwise identical | 1.572 G (+9 %) | 26.23 / 104.53 |
| B + allocation-free + `simd128` | bitwise identical | - | 25.29 / 98.66 |

Files are in `qa/reports/P4-1/perf-proto/`:
- `solver.single-sweep-showdown.rs` (A)
- `solver.bitwise-terminal-and-alloc-free-cfr.rs` (B + `Ctx` with a scratch pool; it includes debug-only `PF_CHECK` / `PF_OLD` switches to strip)
- `prof.rs` and `count.rs` (native examples)
- `wab.ts` (interleaved WASM A/B), `dump.ts` (writes the encoded inputs), `browser2.cjs` (lab timing in Chromium)

Recommended order for the fixer:
1. `simd128` (one line, bitwise identical).
2. Time-sliced run loop (F-4).
3. Zero-reach terminal skip (F-1 option 3).
4. ETA / size gate (F-2).
5. Then the multi-worker river split (F-1 option 1), gated by a fixed-iteration golden test like `tests/p3-fix.test.ts`.
