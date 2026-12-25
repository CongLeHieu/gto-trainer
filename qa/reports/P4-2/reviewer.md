# P4-2 reviewer report

Scope: `git diff origin/main...HEAD` at 8a5a9bb (crates/postflop, src/lib/postflop, PostflopLab). Experiments ran in a scratch copy of the crate; no source changed.

Verdict: no critical finding. One major (R-1), three minor.

## R-1 (major, CONFIRMED) i16 strategy sums make deep flop solves get worse with more iterations
`crates/postflop/src/solver.rs` `Cell for i16::store`, called on the strategy sums in `Pass::cfr` (`T::store(strategy, ...)`).

Every visit rescales the block to its new maximum and rounds to nearest. At iteration t the sums grow by a factor of about 1 + 3/t, so an entry below about t/6 units should shrink by less than half a unit and rounds back to itself. Early mistakes therefore never fade from the average, and the frozen share grows with t. New increments under half a unit are lost the same way.

Exploitability (% pot), flop Kh8h5c, OOP 88/KQ/JT/76, IP AA/AK/QQ/65, 75 % bets, no raises, all-in added, donk on:

| Spot | Storage | 200 it | 500 | 1000 | 1500 |
|---|---|---|---|---|---|
| pot 3, stack 60 | i16 (shipped) | 0.865 | 0.402 | 0.550 | 0.610 |
| pot 3, stack 60 | f32 | 0.700 | 0.108 | 0.028 | 0.012 |
| pot 2, stack 100 | i16 (shipped) | 2.028 | 1.444 | 2.104 | 3.028 |
| pot 2, stack 100 | only regrets rounded (emulated) | 1.679 | 0.599 | 0.178 | 0.081 |
| pot 2, stack 100 | only strategy sums rounded (emulated) | 2.141 | 1.493 | 2.126 | 2.996 |
| pot 2, stack 100 | regrets rounded, strategy sums rounded stochastically (emulated) | 1.679 | 0.601 | 0.183 | 0.093 |

Failure scenario: a limped or blind-vs-blind flop at SPR 20 or more with "Thêm all-in". If the 0.5 % target is missed on the way down, the lab keeps solving to its limit and returns a worse answer than it had earlier. The page does show the true exploitability and a "not converged" warning, so it does not mislead, but its advice (fewer sizes) misses the cause.

At the lab's intended SPR it does little harm: SPR 3 reached 0.02-0.14 % (f32: 0.001-0.008 %), SPR 12 with all-in 0.245 % after 500 iterations (f32: 0.061 %). The docs' floor of "0.05-0.1 % of the pot" (POSTFLOP.md, solver.rs header) is therefore too optimistic.

Fix: round the strategy sums stochastically with a small seeded PRNG (unbiased, same memory, still deterministic); regrets can stay as they are. Alternative: f32 strategy sums on the flop (+50 % buffer memory). Add a regression test that 1000 iterations are not worse than 500 on the pot 3 / stack 60 spot, and correct the documented floor.

Repro in `crates/postflop/src/tests.rs`:

```rust
let mut c = flop_cfg("Kh 8h 5c");
(c.pot, c.stack, c.add_allin, c.donk) = (3.0, 60.0, true, true);
c.ranges = [range(&["88", "KQ", "JT", "76"]), range(&["AA", "AK", "QQ", "65"])];
let mut s = Solver::new(Game::new(c).unwrap());
for it in [200, 300, 500, 500] { s.run(it).unwrap(); println!("{} {:.3}", s.iterations, s.exploitability()); }
```

## R-2 (minor, PLAUSIBLE: traced in code, not run) A solve that fails after its tree is built does not mark the shown solution stale
`src/lib/postflop/postflopWorker.ts` `handle`, `src/components/PostflopLab.tsx` `solve()` catch.

The worker disposes the previous solve before the new one allocates. If the new one then fails (`GameError::Memory`, a trap, a worker crash), the lab sets `stale` only when the user aborted. Scenario: solution A shown, a large flop B runs out of memory on a phone; A's unopened turn cards still look available and each click ends in "Lời giải này không còn trong bộ nhớ". No wrong data is shown, since tokens protect that.

Fix: have the worker's error reply say whether the previous solve was dropped, and set `stale` then. Marking every error stale would be wrong: a refused tree keeps A alive.

## R-3 (minor, CONFIRMED by forcing it) Wasm pointers above 2 GiB are read as negative numbers
`src/lib/postflop/postflop.ts` `create` and `exported`.

wasm32 returns pointers as signed i32. With 2.5 GB of the instance's memory already taken, `create` throws `RangeError: Start offset -1609497336 is outside the bounds of the buffer`, and the input buffer leaks because the copy happens before the `try`. I found no normal path there: the buffer cap is 640 MiB and the old solve is freed before the new buffers are allocated. It becomes reachable if the cap rises.

Fix: `>>> 0` on every returned pointer and handle; move the copy inside the `try`.

## R-4 (minor, CONFIRMED) Later-street fields: same as tester T-1 and T-3
`src/components/PostflopLab.tsx` `later` and `cardsTyped`. An invalid hidden later-street field blocks a river solve, and `Ks8h5d7c` (valid for `parseCards`) counts as one card, so the labels are wrong. Fix both by deriving the street from the parsed board.

Cleanup: `Game::deal_prob` has no caller in the crate; both chance passes compute `1 / (deals.len() - 4)` themselves.

## Checked, no defect found
- **Isomorphism**: `perm_from` maps image to source, the right direction; nested nodes keep only permutations that fix the turn card. Against a tree with the symmetry broken by 1e-9 (two-tone and monotone flops, turns with and without a symmetry), EV and exploitability agree to about 2e-4 bb and 0.002 points from 100 iterations on. Float drift between isomorphic hands stays under 1e-3 after 300 iterations.
- **Chance**: 1/45 on the turn, 1/44 on the river, 990 runouts. Blocked hands are zeroed before the permuted sum.
- **One-sweep showdown**: algebra checked for ties, blocked hands and the identical combo.
- **Skipped subtrees**: worth exactly 0; the t^2 weighting needs no discount there.
- **Integer limits**: strengths and hand indices fit u16, runout counts fit i16, offsets and node / edge / deal indices fit u32 at the caps.
- **Lifetime**: exports are copied before the next call; JS re-reads `memory.buffer` each time; allocation failure of either buffer is returned as an error by code reading (a real browser out-of-memory was not tested).
- **Lab**: tokens, `solving`, `stale` on abort and `Result` keyed by token cover late street replies. `withStreet` on a synthetic 1.5M-id sparse array costs about 17 ms.
- **Committed wasm**: byte-identical to a fresh build.
- **Lab sample checks**: exploitability 0.9 s, export 1.9 s (on a shared, loaded machine), so a solve overruns its deadline by a few seconds at most there.

Not run: the full test suite, a browser, phones.
