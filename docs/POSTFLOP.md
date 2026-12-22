# Postflop solver (Phase 4) — design note

Status: **prototype P4-0 shipped as a lab page** (`/?lab=postflop`), not yet in the app's tabs. Owner: developer.

## P4-0 — what exists (this prototype)
- **Game**: heads-up **river** only. Inputs: 5-card board, pot at the start of the river, effective stack behind, river
  ranges for OOP and IP (169-class weights expanded to 1326 combos, board-blocked combos removed), bet sizes per player
  (% pot), raise sizes (% of the pot after calling), max raises, all-in threshold (a size leaving < 10% of the pot after a
  call behind becomes all-in; sizes landing on the same amount are merged).
- **Payoffs**: chipEV on a river-start basis (the pot belongs to nobody: winner `pot + x_loser`, loser `−x_loser`, tie
  `pot/2`), so `EV_OOP + EV_IP = pot`. No ICM yet.
- **Algorithm**: vector-form **Discounted CFR** (α = 1.5, β = 0, γ = 2), alternating updates, full-width over hands.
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
1. **P4-1 Turn + river** with chance nodes (river cards dealt per hand pair, card removal), suit isomorphism on the
   river card; memory budget check (f32 storage).
2. **ICM terminal payoffs**: map final stacks through the tournament's ICM (constant-sum no longer holds: use per-player
   utilities; exploitability in $EV).
3. **Ranges from the preflop solver** (`preflop.ts` nodes) instead of typed ranges; flop solving with depth limits.
4. **Study integration**: postflop view in the Study tab (after B-44), hand-category filters, board texture reports.
5. **Performance**: SIMD, multi-threading (SharedArrayBuffer needs COOP/COEP), caching of solved spots (ROADMAP).

Honesty: the lab page labels results "bản thử" — river-only, typed ranges, chipEV, chosen sizes only.
