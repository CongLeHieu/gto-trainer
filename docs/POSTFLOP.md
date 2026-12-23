# Postflop solver (Phase 4) — design note

Status: **P4-0 (river) and P4-1 (turn + river) shipped as a lab page** (`/?lab=postflop`), not yet in the app's tabs.
Owner: developer.

## P4-1 — turn + river (this step)
- **Game**: a 4-card board solves the turn and every river: the turn betting ends (check-check or a call) in a **chance
  node** that deals each of the 48 unseen river cards, each followed by its own river betting tree (OOP acts first,
  raise cap reset), or straight by a showdown when the turn all-in was called. A 5-card board is the P4-0 river game.
  Bet / raise sizes are the same on both streets. `pot` / `stack` are at the start of the first street solved, and `x`
  counts chips put in since then over both streets (same payoff formula, so `EV_OOP + EV_IP = pot` still holds).
- **Card removal at the chance node**: hand lists stay the turn's for the whole tree; below river card c, both players'
  hands holding c get reach 0 and the traverser's get value 0. Each compatible (OOP, IP) pair sees exactly
  52 − 4 − 4 = 44 rivers, so every branch has probability 1/44. Showdowns compare 7-card scores precomputed per river
  card (`Hands::strength[slot]`, `order[slot]` without the blocked hands). Checked against brute force in `cargo test`
  (`turn_check_down_and_allin_equal_equity`) and against `evaluator.ts` in `tests/postflop-turn.test.ts`.
- **Storage**: regrets and strategy sums are f32 (arithmetic in f64), the tree cap is 16M action×hand entries (128 MiB).
  The river game's results move only by f32 rounding (`river_golden_output`: exploitability 0.056 → 0.058% pot after 300
  iterations, EV within 1e-4 bb).
- **Export by street**: a turn tree holds 48 rivers, too many strategies to post at once. `pf_export` gives the tree
  (decision, fold, showdown and chance nodes) without strategies, `pf_export_street(root)` the average strategies of the
  decision nodes reachable from `root` without crossing a chance node. The worker keeps the last solve alive (a `token`
  names it) and the lab loads a river's strategies when the user opens that river card; `withStreet` merges them.
- **Lab**: board of 4 or 5 cards, samples "Mẫu turn" (default: Ks8h5d2c, pot 12, stack 30, sizes 50 / 50+100, 1 raise)
  and "Mẫu river" (the P4-0 spot). After check-check or a call the user picks the river card from a 48-card grid; the
  board shows the river, the path shows "River X". A turn solve stops at 0.3% pot (river: 0.1%), 2,000 iterations or 60 s.
- **Speed** (Node, WASM, `bench/postflop.bench.ts` `postflop.turn.*`, to 0.3% pot): lab turn sample ≈ 1.5 s; narrow ranges
  (≈ 100 combos) 0.6–9 s; BTN-vs-BB-wide ranges (≈ 600 / 500 combos) 2.6 s with one size at SPR 2.5 up to ≈ 46 s with two
  sizes at SPR 5. Not yet done: suit isomorphism on the river card (saves 13 or 26 of 48 rivers only on two-tone /
  monotone turns), SIMD, threads.

## P4-0 — river prototype
- **Game**: heads-up **river** only. Inputs: 5-card board, pot at the start of the river, effective stack behind, river
  ranges for OOP and IP (169-class weights expanded to 1326 combos, board-blocked combos removed), bet sizes per player
  (% pot), raise sizes (% of the pot after calling, lifted to the no-limit min-raise), max raises, an **opt-in all-in**
  added to every bet / raise decision ("Thêm all-in", on by default in the lab), and an all-in threshold (a size leaving
  < 10% of the pot after a call behind becomes all-in; sizes landing on the same amount are merged).
- **Limits**: trees over 4M action×hand entries are refused while they are built (`GameError::TreeTooLarge`), keeping a
  worker under ~200 MB; the lab stops at 0.1% pot, 2,000 iterations or 20 s and warns when it did not converge.
- **Payoffs**: chipEV on a river-start basis (the pot belongs to nobody: winner `pot + x_loser`, loser `−x_loser`, tie
  `pot/2`), so `EV_OOP + EV_IP = pot`. No ICM yet.
- **Algorithm**: vector-form **Discounted CFR** (α = 1.5, β = 0, γ = 2, discounts applied with t − 1 as in the paper),
  alternating updates, full-width over hands.
  Showdown and fold terminals are O(n) per call: hands sorted by strength, two sweeps with per-card reach sums for exact
  card removal (checked against the O(n²) definition in `cargo test`).
- **Metric**: exploitability of the average strategies, `(BR_OOP + BR_IP − pot) / 2`, in % of the pot. The UI solves to
  ≤ 0.1% pot or 2,000 iterations. Typical river spots (≈ 500 × 700 combos, 2–3 sizes, 2 raises): ≈ 0.5 ms / iteration
  natively, a few hundred iterations, well under a second in the browser.
- **Validation**: the classic polarised river (bluff-catchers vs nuts + air, one pot-size bet) converges to theory: IP
  bluffs b/(P+b) = ½ as many combos as value, OOP calls P/(P+b) = ½. Rust evaluator = `evaluator.ts` on 20k random hands.

## Code
- `crates/postflop/` Rust crate, **no dependencies** (`eval.rs` evaluator port, `game.rs` tree + hands, `solver.rs`
  DCFR + best response, `lib.rs` C-ABI exports and the f64 in/out layouts). `cargo test --release` in that folder.
- Built with `npm run build:wasm` (pinned toolchain in `crates/postflop/rust-toolchain.toml`); the ~65 KB
  `src/lib/postflop/solver.wasm` is committed so Vercel and `npm test` need no Rust. CI rebuilds it and fails if the
  committed file is stale (the build is byte-reproducible).
- `src/lib/postflop/postflop.ts` typed wrapper (encode/decode, `solveRiver`, `reachAlong`, `classMix`);
  `postflopWorker.ts` + `postflopClient.ts` a dedicated worker (never queues behind the interactive worker).
- UI: `src/components/PostflopLab.tsx`, mounted by `src/postflop/LabPage.tsx` when the URL has `?lab=postflop`
  (lazy chunk; the app's first-load bundle and tabs are unchanged). Browser check: `qa/scripts/postflop-smoke.cjs`.

## Next steps (proposed order)
1. ~~**P4-1 Turn + river**~~ (done above); still open from it: suit isomorphism on the river card, per-street sizes.
2. **ICM terminal payoffs**: map final stacks through the tournament's ICM (constant-sum no longer holds: use per-player
   utilities; exploitability in $EV).
3. **Ranges from the preflop solver** (`preflop.ts` nodes) instead of typed ranges; flop solving with depth limits.
4. **Study integration**: postflop view in the Study tab (after B-44), hand-category filters, board texture reports.
5. **Performance**: SIMD, multi-threading (SharedArrayBuffer needs COOP/COEP), caching of solved spots (ROADMAP).

Honesty: the lab page labels results "bản thử" — river-only, typed ranges, chipEV, chosen sizes (+ optional all-in).
Per-hand EV shown in the lab is the EV at the start of the river ("EV gốc river"), not the EV of each action at a node.

## QA P4-0 deferred (qa/reports/P4-0/)
- EV per node and per action (poker-critic P-2), equity against the range at the node (P-8), named preset spots (P-9).
- Stop keeps the partial result; field-level error messages (reviewer R-5, ux D-11); bigger grid / patterns per bet
  size on phones (ux D-4, D-6).
- Hot-loop allocations and scratch buffers, SIMD (reviewer R-4, performance F-2..F-5); f32 storage and per-street
  export were done in P4-1 behind the golden-output test `river_golden_output`. Benchmarks: `bench/postflop.bench.ts` (part of `npm run bench`).
