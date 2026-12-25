# P4-2 performance review (flop solver) - 2026-12-25

Host: 4 shared cores (load 2-4), Node + WASM, commit 8a5a9bb. No source changed: the optimisation is `qa/reports/P4-2/perf-flop.patch`
(`git apply` from the repo root, then `npm run build:wasm`). The full bench suite was not run; app/browser timings were not measured.

## Benchmarks (shipped wasm vs patch, run back to back, one run each)
| id | budget | shipped | patched | delta | expl. shipped / patched |
|---|---|---|---|---|---|
| flop.labDefault (ms) | 65,000 | 38,364 | 24,853 | -35 % | 0.471 / 0.471 % (50 it) |
| flop.labDefault.wasmMemory (MB) | 225 | 193.9 | 198.9 | +2.6 % | |
| flop.narrow (ms) | 3,200 | 1,855 | 1,512 | -18 % | 0.467 / 0.467 % |
| turn.labDefault | 1,300 | 804 | 484 | -40 % | 0.207 / 0.206 % |
| turn.wide.s1.r1.st30 | 1,600 | 933 | 509 | -45 % | 0.270 / 0.270 % |
| turn.wide.s1.r1.st60 | 7,000 | 3,835 | 1,938 | -49 % | 0.224 / 0.217 % |
| turn.wide.s2.r1.st30 | 11,000 | 6,232 | 3,201 | -49 % | 0.276 / 0.241 % |
| turn.wide.s2.r1.st60 | 27,000 | 14,971 | 7,551 | -50 % | 0.252 / 0.248 % |
| turn.narrow.s2.r1.st30 | 1,500 | 765 | 452 | -41 % | 0.244 / 0.257 % |
| turn.narrow.s2.r1.st60 | 3,600 | 1,838 | 959 | -48 % (150 it instead of 175) | 0.219 / 0.286 % |
| river.wide.s2.r2 | 430 | 79 | 52 | -34 % | 0.084 / 0.084 % |
| river.wide.s3.r3.spr10 | 650 | 182 | 85 | -53 % (375 it instead of 325) | 0.100 / 0.094 % |
| river.labDefault | 70 | 19 | 15 | -21 % | 0.076 / 0.076 % |

The labDefault, wide.s1 and wide.s3 rows were taken with the build just before the final patch (three `inline(never)` hints fewer; 423 vs 425 ms/it on the lab flop).

**Budgets**: all pass. The flop ones are sane (1.7x time, 1.16x memory); turn ones are 1.6-2x of measured, river ones 3.6-5.4x (loose:
they would hide a 3x regression). With the patch, proposed at 1.5x: flop.labDefault 38,000, flop.narrow 2,300, turn.labDefault 750,
turn.wide.s1 st30 / st60 800 / 3,000, turn.wide.s2 st30 / st60 4,900 / 11,500, river.wide.s2.r2 90, river.wide.s3.r3.spr10 150;
flop memory 230. **bundle.solver.wasm must be re-based**: raw 120.4 -> 158.3 KB (budget 135.3), gzip 46.7 -> 58.7 KB (budget 52.5);
lazy lab chunk only. Proposed 182 / 67.5.

## Where a flop iteration goes (native, rdtsc counters, iterations 1-5 of the lab sample, ~500 ms/it)
| part | share |
|---|---|
| river showdown sweeps (37,632 nodes, 2 players) | 42 % |
| storing regrets + strategy sums as i16 | 20 % |
| regret matching | 11 % |
| fold sums | 8 % |
| runouts (turn all-ins: 48 sweeps each) | 6 % |
| regret arithmetic / strategy-sum arithmetic | 5 % / 5 % |
| value sums, reach split, reach test, chance-node copies | 4 % together (copies under 1 %) |

Outside the iterations, a check takes 0.95 s in wasm; 5 checks plus the export (1.9 s, which repeats the last check) are ~6.7 s = 17 % of the 38.9 s.

## Optimisations tried (wasm, lab flop, interleaved, 2 rounds, best of each)
| step | ms/it | check | export | output |
|---|---|---|---|---|
| shipped | 598 | 947 ms | 1,923 ms | |
| 1. river subtree in 3 passes (reach down, terminals 4 at a time in SIMD lanes, values up) | 520 (-13 %) | same | same | exploitability and EVs equal to 9 decimals |
| 2. + packed sorted hands and a precomputed merge schedule per river | 388-417 (-30 to -35 %) | same | same | 3e-6 pp of exploitability (order of f32 additions) |
| 3. + best response in f32 | ~same | 471 (-50 %) | 1,422 | within 2e-5 pp of the f64 walk (new test) |
| 4. + export reuses the last check | same | same | ~1,020 (-47 % in total) | same |
| one division per hand in regret matching | 414 vs 388 | | | no gain, **dropped** |

Steps 1-4 are the patch. `cargo test --release` passes (24, golden output included) after one tolerance change: the check-down test's exploitability
goes from 1e-6 to 1e-4 % pot because the check is now f32. EVs and per-hand values stay f64. **Two vitest assertions also need relaxing**
(not in the patch): `exploitability toBeCloseTo(0, 9)` at `tests/postflop-turn.test.ts:55` (got 1.7e-7) and
`toBeCloseTo(0, 5)` at `tests/postflop-flop.test.ts:63`; 3 digits is enough. The other 46 postflop tests pass.

## Findings
- **F-1 (medium, solver.rs `Pass::cfr`)** showdowns one at a time are the hot spot. Fix: the patch.
- **F-2 (medium, memory; game.rs `MAX_FLOP_BUFFER_LEN`)** the 160M cap means 640 MiB of buffers plus an estimated 100-150 MB of tree and tables, all
  touched at once by `resize`. A failed `memory.grow` is reported, but a phone browser is likely to kill the page instead, with no message
  (not tested on a device). Time at the cap, extrapolated: ~2.1 s/it, ~105 s on this host for 50 iterations (~75 s patched); a phone 2-3x slower would not
  converge within 180 s. Fix: a lower cap on phones / `deviceMemory` <= 4, about 48M entries (~200 MB; the lab sample is 46.6M).
- **F-3 (medium, postflopWorker.ts `handle`)** wasm memory never shrinks and fragments. Measured lab, lab, mono, lab, lab, narrow, lab: 194, 207, 207, 207, 211,
  211, **300 MB**: a small solve placed in the freed hole pushes the next big one to the end. Near the cap this could reach about twice the need.
  Fix: replace the instance when a new solve starts and memory is above ~256 MB (the old solution's unopened streets are then lost, so do it after the tree is accepted).
- **F-4 (low, postflop.ts `withStreet`)** copies a sparse array indexed by node id. Lab sample: 0.1-4 ms per street opened. Synthetic array at the
  1.5M-node cap: 48-60 ms per street, a visible hitch. Fix: keep `nodes` as a `Map` of loaded nodes. The rest is negligible: a street is
  29 KB, 9 nodes; export 0.03-0.09 ms (worker), clone 0.02-0.05 ms, clone of the solution ~0.8 ms. Measured in Node, not in a browser.
- **F-5 (low, postflopWorker.ts step 10)** checks at 10 and 20 iterations cannot pass on a typical flop (31 % after 5 iterations): starting at 30 saves ~1.9 s shipped, ~1 s patched.
- **F-6 (low, PostflopLab.tsx `NS_PER_ENTRY_IT` = 15)** measured 13 ns on the flop; ~9 patched. Set to 10 with the patch.

## Next candidates (not built)
Turn-card runouts as a hands x hands table (at most 6 %), fusing the i16 maximum scan with the arithmetic (part of the 20 %), then turn subtrees split across workers.
