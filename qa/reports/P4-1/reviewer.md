# P4-1 reviewer report: turn + river postflop solver

Scope: `git diff origin/main...HEAD` (commit 36cc372): `crates/postflop/src/{game,solver,lib,tests}.rs`, `src/lib/postflop/{postflop,postflopWorker,postflopClient}.ts`, `src/components/PostflopLab.tsx`.

Probes (all under `qa/`):
- `qa/scripts/p41-reviewer-worker.probe.ts` runs the real `postflopWorker.ts` module in vitest. A fresh module import stands in for the fresh Worker created after a terminate. Run it with `npx vitest run --root . --config qa/scripts/p41-reviewer-vitest.config.ts`. It is kept out of `npm test` on purpose, because it asserts the buggy behaviour.
- `qa/scripts/p41-reviewer-probe/` is a standalone cargo crate with a path dependency on `crates/postflop`. `cargo run --release` prints tree size, node count and export size for configs the UI accepts. `cargo run --release --bin hwm <out.bin>` prints peak RSS and dumps the export.
- `qa/scripts/p41-reviewer-decode.mts` measures the cost of `decodeExport` plus `structuredClone` on that dump. Run it with `node --expose-gc node_modules/.bin/vite-node qa/scripts/p41-reviewer-decode.mts /tmp/p41-export.bin`.

## Findings

### R-1 (major): solve tokens restart at 1 in every new worker, so an old solution can load a newer solve's strategies; `enterRiver` also writes back a stale `sol`. CONFIRMED (worker level); the UI part is traced
- `src/lib/postflop/postflopWorker.ts:23` declares `let nextToken = 1` at module level. Each new Worker starts counting from 1 again. Any abort terminates the worker: `workerClient` `abort` without `coop` calls `restart()`.
- `src/components/PostflopLab.tsx:225` runs `setSol(withStreet(sol, await loadStreetInWorker(sol.token, child)))`. Both `sol` and `path` (line 233) come from the closure at click time.
- Scenario:
  1. Solve A finishes in W1 with token 1 and is displayed.
  2. The user changes the config, presses Giải, then Dừng. W1 is terminated, but A stays on screen.
  3. The user presses Giải for C. W2 starts and C gets token 1.
  4. While C runs, A's river picker is still enabled (`loading === null`). The user clicks a river.
  5. The street request waits in W2's queue behind C's synchronous solve. When it runs, the token matches C, so W2 returns C's strategies for A's node id.
  6. The client gets C's result first (`setSol(C)`, `setPath([0])`). Then `enterRiver` resolves and runs `setSol(withStreet(A, streetOfC))`, which **puts A back on screen** with C's strategy arrays attached to A's nodes.
- Probe output: the stale-token request returned 6 strategies from C. The first had length 46 (C: 2 actions x 23 hands), where A's node needs 32 (2 x 16). `classMix` / `actionFrequencies` then index with A's hand count, which gives wrong frequencies. If C's node at that id is not a decision node, the map comes back empty, A's river root keeps `strategy: null`, and `loaded()` throws during render. The ErrorBoundary then replaces the whole lab.
- Fix:
  - (a) Make tokens unique across workers: the client generates them (a module-level counter in `postflopClient.ts` sent with the solve request) or the worker uses `crypto.randomUUID()`.
  - (b) In `enterRiver`, apply the result with a functional update guarded by token: `setSol(cur => cur && cur.token === sol.token ? withStreet(cur, st) : cur)`, and only `setPath` when it still applies.
  - (c) Disable the river picker while a solve is running (`busy !== null`), or clear the loadable state, because the worker is busy or about to drop that solve anyway.

### R-2 (major): `MAX_BUFFER_LEN` caps strategy entries but not tree nodes. Narrow ranges with deep stacks build trees of over 1M nodes, about 70 MiB of export and about 640 MiB of JS objects, and freeze the main thread on transfer. CONFIRMED
- `crates/postflop/src/game.rs:121` / `:247`: the only size check is `buffer_len = sum(actions x hands)`. With 6 combos per player, every decision node adds about 30 entries, so 16M entries allows about 500k decision nodes. Fold, showdown and chance nodes are not counted at all.
- A UI-reachable config (`PostflopLab.tsx:52,58,107` allow up to 4 sizes, stack <= 10000 and maxRaises <= 4): board `Ks 8h 5d 2c`, OOP `AA`, IP `QQ`, pot 10, stack 1000, bets 25/50/75/100 for both players, raises 60/100, max raises 3, all-in on. Results:
  - Build passes: **1,146,537 nodes**, buffer 6.8M (under the cap).
  - Native peak RSS: 130 MB after the build, 183 MB after one iteration, **327 MB peak during `export`** (the `out` Vec grows by doubling with no `with_capacity`).
  - The export is 9.17M f64 (**70 MiB**). `slice()` copies it into JS.
  - `decodeExport`: 374 ms, **+330 MiB** heap. `structuredClone` (what `postMessage` does): **4.3 s**, another +310 MiB. In the browser the deserialisation runs on the main thread, so the page freezes for seconds and may crash on mobile.
  - Each iteration takes 338 ms (native), so the solve stops at the 60 s `maxMs` after about 150 iterations and the result is not converged.
- With the UI maximum (4 bets, 4 raise sizes, max raises 4, stack 1000), the build hits `TreeTooLarge` after allocating a comparable tree. wasm memory never shrinks, so the worker keeps that high-water mark for the rest of the page's life.
- The doc comment at `game.rs:117-120` ("keeps a browser worker around ~200 MiB") is therefore wrong.
- Fix: also cap the node count, or better the export length (`5 * nodes + 3 * edges`), while building, e.g. `MAX_NODES = 200_000` reported as `TreeTooLarge`. Alternatively export only the turn street's subtree plus the chance nodes and load each river's subtree lazily, the same way strategies are loaded. Use `Vec::with_capacity` in `export`. After `dispose()`, consider recreating the `PostflopEngine` (new Instance) when `memory.buffer.byteLength` is above a threshold, so a single huge solve does not pin hundreds of MB.

### R-3 (minor, user-visible): the solution on screen stops working without notice after a failed or cancelled new solve. CONFIRMED
- `postflopWorker.ts:33` disposes the previous solve (`current?.solve.dispose(); current = null`) **before** `eng.create(req.config)` at line 36. Errors such as empty range or tree too large therefore free A even though A stays displayed. Dừng terminates the worker (R-1), which has the same effect.
- Probe: solve A, then a solve that fails with "Range trống…", then a street request for A returns "Lời giải này không còn trong bộ nhớ: hãy bấm Giải lại". A is still on screen, and "Giải lại" would re-run the new, broken form config rather than A.
- Fix: once a new solve starts, mark the displayed solution as browse-only. Hide or disable the river picker with an explanation, or set `sol.token = 0` and show "Giải lại để xem river". Freeing first is right for memory, but the UI has to reflect it.

### R-4 (minor): `Result` keeps local state across solves. CONFIRMED (code)
- `PostflopLab.tsx:191` renders `<Result>` without a `key`, so its `error` (line 202), `selected` and `loading` survive `setSol(res)`. A river-load error from the previous solution (for example R-3's message) stays on screen over a fresh, healthy solve until the next river click.
- Fix: use `<Result key={sol.token} …>`. The token stays the same across `withStreet` updates, so river loads do not reset it. Or clear `error` when `sol.token` changes.

### R-5 (minor, performance): the chance node in `cfr` allocates on every visit and duplicates `chance_sum`. PLAUSIBLE (measured only indirectly)
- `solver.rs:103-104` clones `cards` and `children` (48 entries each) and calls `deal()` twice per card, so a chance node costs 96 vector allocations per traversal. Every decision node also clones `children` (line ~101). With the 1.1M-node tree above, these allocations are a noticeable part of the 338 ms per iteration.
- `chance_sum` (line 87) implements the same weighting and zeroing for `evaluate`, but `cfr` cannot use it because of the `&mut self` borrow. Two copies of the chance logic can drift apart.
- Fix: take `(cards, children)` by index range or `Rc<[..]>`, or store the chance cards once on `Game` (they are the same for every chance node: all non-board cards). Reuse one scratch reach buffer per depth. Turn `chance_sum` into a free function that takes a closure over `&mut Solver`, or pass precomputed per-card masks.

### R-6 (minor, maintainability): garbage regrets for hands that cannot exist below a river card. PLAUSIBLE (harmless today)
- Below river `c`, the traverser's hands holding `c` have own reach 0, but `terminal` still gives them non-zero values: a showdown gives `tie * compat_total` because they are absent from `order[slot]` but present in `compat_totals`, and a fold gives `u * compat`. Their regrets at river nodes therefore accumulate meaningless numbers. Nothing reads them: `chance_sum` and the `cfr` chance branch zero those entries, and their `strategy_sum` stays 0, which exports as a uniform strategy. The UI hides them because `reachAlong` zeroes them.
- Risk: a future consumer, such as per-hand river EV or a "strategy of a combo" view, would show uniform or garbage rows for impossible combos.
- Fix: zero `terminal` values for hands whose `strength[slot]` marks them absent, or document the invariant next to `Hands::strength`.

## Checked and found correct
- **Chance weighting and card removal**: every compatible (OOP, IP) pair has exactly 52 - 4 - 4 = 44 live river cards. `river_prob = 1/44`. Both reaches are zeroed by `deal`, and the traverser's entries are zeroed after each branch, so each pair's weights sum to 1. `compatible_pairs` therefore stays the right normaliser for root EV and exploitability. The brute-force tests (`turn_check_down_and_allin_equal_equity`, `tests/postflop-turn.test.ts`) agree to 1e-9.
- **Exploitability / EV**: constant-sum game with total = pot. `(BR0 + BR1 - pot) / 2 / pot` is correct. Per-hand EV is divided by the hand's compatible opponent weight, which is consistent with the chance weights.
- **All-in turn lines**: `end_street` sends a called all-in (`x[0] >= stack - EPS`) to per-river showdowns, and `stack = 0` gives check / check, then showdowns. The UI marks them as "all-in, chia nốt river" and does not offer the picker.
- **Raise counting**: `raises` goes up only for a raise or all-in that answers a bet (`facing`). A bet, including an all-in bet, does not count. The count resets to 0 for each river subtree. The min-raise rule is unchanged.
- **Export layout**: Rust `export` / `export_street` match `decodeExport` / `decodeStreet`, and both check `i === v.length`. `export_street` stops at chance nodes. `pf_export_street` with an invalid root returns length 0, which is a dangling but aligned pointer with a zero-length view, so it is safe. `PostflopSolve.exported` copies with `slice()` before the next call overwrites `out`.
- **FFI**: `pf_alloc` / `pf_free` pair correctly (zero length, the same capacity). A wasm trap (OOM goes through `panic=abort`, then `unreachable`) surfaces as `WebAssembly.RuntimeError`, and the worker drops both `engine` and `current`.
- **f32 storage**: arithmetic stays f64. The golden river test holds against the f64 build within 0.005 % exploitability and 1e-3 EV.
