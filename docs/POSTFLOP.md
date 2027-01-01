# Postflop solver (Phase 4) — design note

Status: **P4-0 (river), P4-1 (turn + river), P4-2 (flop + turn + river) and P4-3 (action EVs, real suits, preflop ranges) shipped as a lab page** (`/?lab=postflop`), not
yet in the app's tabs.
Owner: developer.

## P4-3 — what the bots need (docs/BOTS.md "Needs first")
- **EV of every action** (`PostflopSolve.actionEv`, `pf_action_ev`; against a deliberately flawed opponent with `skew`, docs/BOTS.md T-11b): at any decision node, for every hand of the player to
  act, chips counted from the node on (fold = 0). Input: the opponent's reach there (`reachAlong`), any scale. The opponent
  plays its average strategy, **the player plays a best response after the action**. Its own average strategy would be
  wrong: after an action a hand almost never takes, that average is mostly the first iterations' play and the action looks
  too bad. So `best action - chosen action` is the cost of that one decision, and the maximum at the root is the best
  response the exploitability uses (tested). It costs one f32 best-response walk: about 0.3 s at the root of a wide flop,
  a few ms on the turn, under 1 ms on the river.
- **Precision** (loss per hand and action, solve at the lab's target vs one 15x tighter, three samples): median 0.0-0.5 %
  pot, 90th percentile 0.6-2.7 %, 99th 1.1-8.6 %, on lines the opponent takes often. **On thin lines it is far worse** (QA P4-3 P-1,
  turn sample: p90 2.2 % pot where at least 5 % of the opponent's range gets there, 20 % below 0.5 %): nobody's regrets push
  that play to converge. A grade must not call a loss under about 3 % pot a mistake, and must not grade thin nodes; the lab
  warns below 5 %.
- Compare actions per combo, not on the average of a hand class: suits of one class play differently (QA P4-3 R-1).
- **Real suits**: each chance card carries the suit map from the card its subtree was solved for. `dealCard` follows a real
  card, `suitsAlong` composes the maps down a line, `handIndex` finds a real hand among the solved ones. The lab shows the
  card tapped, no longer its twin.
- **Ranges from preflop** (`preflopSpot.ts`): opener, responder and pot (raise-call, 3-bet-call, 4-bet-call, and after an SB limp check or raise-call) of the shipped
  grid give positions, both ranges, pot and stack. The opener's raise includes the chance that the seats in between fold
  (`openerRanges`). Ranges are scaled to a top weight of 1 (only the ratios matter within a range); hands under 2 % of it are
  dropped. `shares` keeps the real frequency of both ranges: some lines exist in the tree but are almost never played (BTN
  4-bets small with 0.3 % of hands at 60 bb), their ranges are noise, and the lab warns below 0.5 % (bots must stay off them).
  Inherits the preflop model's limits: chipEV, only the BB flats, only the SB limps, one responder.
- **`oopRaised`** (input format 5): with `donk` = false OOP may still open the first street when it raised last before it (SB
  open, 3-bet out of position); before, only `donk` = true allowed that, on every street, and SB vs BB trees passed the cap.
- **`lastAllin`** (input format 6, per street): the last raise allowed by `maxRaises` can still be answered with an all-in. Off by default, so the lab's trees are unchanged.
- **Sizes** with the lab's flop sizes on a rainbow board: BTN vs BB 30 bb 52M entries (26 s), SB vs BB 60 bb 135M (about 540 MB),
  3-bet pots 22-37M, 4-bet pots 6M.

## ICM after the flop (2027-01-01)
Chips are not money near the prizes, so the solver takes a worth per result (`PostflopConfig.utility`, input format 7). Without it nothing changes.
- **What is in it** (`utility.ts` `resultWorth`): for each player 49 evenly spaced results from losing the effective stack to winning the pot and the other stack, in the units of the
  table's utility (`gameUtility`: ICM, bounties), 0 = giving up now. Between two points a straight line (within about 0.01bb). The two ends are separate values: there somebody may be out, which
  is where a bounty is won. The same table serves every chop, fold and showdown of the tree.
- **In the solver** the game is no longer constant-sum: each showdown carries the mean and half the gap of win and loss, and the worth of a tie, per player; exploitability = (sum of what each
  gains by a best answer) / 2 / pot. DCFR has no guarantee there; measured on bubble spots it converges faster than on chips (flop, 60 iterations: 0.22 % of the pot against 0.44 %).
- **Seen:** BTN 40bb against the BB on the bubble, everybody equal: the c-bet goes from nearly always, mostly big, to about two in three, mostly small; fewer raises and all-ins, as in published ICM work. It depends on the board: on 976 two-tone at 20bb the player who bets does so more (66 to 90 %), since folds are worth more.
- **Where:** the tournament run near the money (TRAINER.md §7.1) and Tra cứu > Sau flop, "Bubble" and "Bàn cuối": the preflop ranges are the ICM ones of the same table, everybody with the same stack, the prizes those of the settings.
- **Not in it:** later hands (FGS), players out of the pot busting elsewhere, bounties in the lookup.

## Lookup by board type (2027-01-01)
`scripts/flop-report.ts` writes `src/lib/play/flop-report.json` from the shipped flops (run it after every new flop set; a test fails otherwise): per pot and flop, how often each side checks, bets, raises.
Tra cứu > Sau flop (`PostflopTab.tsx`, `flopLookup.ts`) averages it by type of board, opens any of the flops, and walks it to the river: turn and river are solved in the browser with the ranges that took the
line. An own flop is solved on the spot (1 to 3 minutes, `OWN_FLOP_LIMITS`; above 1 % of the pot the chip comparison is hidden). `bbLacks` in the report: hands the preflop model never brings to the pot (pairs, Ax; B-49b), said on the page. Check: `qa/scripts/postflop-lookup.cjs`.

## P4-2 — flop + turn + river
- **Game**: a 3-card board solves the whole hand: flop betting, a chance node over 49 turns, turn betting, 48 rivers each.
  `pot`, `stack` and `x` are counted from the first street solved, as before. All-ins called before the river are one
  **runout node** (no more chance node followed by showdowns): on the first street solved it uses a hand x hand table of
  wins minus losses over all runouts (`Game::runout`, exact counts; also the equity shown per hand); below a turn card it
  sweeps the 48 rivers.
- **Suit isomorphism**: a suit permutation that maps the board (first street as a set, later cards one by one) and both
  weighted ranges onto themselves makes the cards it exchanges equivalent. Only the first card of each group is built;
  the others share its child with the permutation (`Deal::perm`), for turn games too. Exact, not an abstraction: a test
  breaks the symmetry by 1e-9 of one combo's weight and gets the same solution. Two-tone flops save about 40 % of the
  tree, monotone flops more, rainbow flops with three ranks nothing. In the lab, an equivalent card opens the card that
  was solved (dashed border).
- **Sizes per street** (`Config::streets`): bets, raises and raise cap for the flop, turn and river; the lab has one set for
  the first street and one for the later ones (empty = the same). **`donk` = false** removes OOP's leads into the previous
  street's aggressor (IP before the first street); after its own aggression or a checked street OOP can still bet.
- **Engine**: iterations run in f32 on one preallocated scratch buffer (evaluation stays f64). A showdown is one ascending
  sweep instead of two plus a total; a subtree the opponent never reaches is skipped; the average strategy is accumulated
  while the opponent is traversed, with weights t^2 (the paper's gamma = 2 discount up to a constant), so skipped subtrees
  need no discount. Turn solves are 3-5x faster than P4-1. The path to the equilibrium moved, not the equilibrium
  (`river_golden_output`: same EV within 1e-3 bb).
- **River pass**: a river subtree runs in three steps (reaches down, terminals, values up) so that up to four showdowns or
  folds are evaluated together in SIMD lanes, over a sweep order precomputed per river (`Game::merge`); -35 % on the flop,
  -50 % on wide turns. Exploitability is checked in f32 (`best`), within 1e-3 % of the f64 walk.
- **Storage**: turn / river keep f32 (cap 16M entries, 128 MiB). The flop keeps i16 with one f32 scale per node (cap 240M
  entries, 960 MiB; 1.5M nodes). Strategy sums are rounded with a seeded random offset: rounding to nearest froze small
  entries, and deep flop solves got worse with more iterations (QA P4-2 R-1, `deep_flop_keeps_converging`). A failed
  allocation is reported (`GameError::Memory`); a phone browser may kill the page first at large sizes (not tested).
- **Export**: `pf_export` is the summary and hands; nodes come with their strategies one street at a time
  (`pf_export_street`), so `PostflopSolution.nodes` holds only the streets opened.
- **Speed** (WASM, one thread, to 0.5 % pot): the lab's flop sample (BB flat vs BTN open at 35 bb, 544 / 470 combos, rainbow,
  one c-bet size and one raise to 3x on the flop, one 66 % size later) 50 iterations, about 38 s, 280 MB. A second c-bet
  size nearly doubles that. Narrow ranges (about 30 combos) take 2 s. The lab stops a flop at 180 s.
- **Reading a flop solve**: at the 0.5 % stop a hand's frequencies can still move by tens of points, its EV hardly (QA P4-2
  P-5). `donk` = false costs OOP up to about 2 % pot on low connected boards (7-6-5), which exploitability does not show.
- **Not modelled**: the later streets of the sample have no raises and one size, so check-raises and overbets on the turn and
  river are missing, and flop frequencies lean on that. For play, re-solve the turn with the ranges that reach it and a
  richer tree (a turn solve takes 1-8 s).

## P4-1 — turn + river (storage, export and speed superseded by P4-2)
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
- **Storage**: regrets and strategy sums are f32 (arithmetic in f64), the tree caps are 16M action×hand entries (128 MiB)
  and 200k nodes (QA P4-1 R-2: narrow ranges with deep stacks built over 1M nodes, a 70 MiB export); both are checked
  while the tree is built (`GameError::TreeTooLarge`).
  The river game's results move only by f32 rounding (`river_golden_output`: exploitability 0.056 → 0.058% pot after 300
  iterations, EV within 1e-4 bb).
- **Export by street**: a turn tree holds 48 rivers, too many strategies to post at once. `pf_export` gives the tree
  (decision, fold, showdown and chance nodes) without strategies, `pf_export_street(root)` the average strategies of the
  decision nodes reachable from `root` without crossing a chance node. The worker keeps the last solve alive (a `token`
  names it; the client generates tokens so they stay unique across worker restarts) and the lab loads a river's
  strategies when the user opens that river card; `withStreet` merges them. A new solve frees the previous one only once
  its tree is built; after a stopped solve (the worker is terminated) the lab says unopened rivers need a re-solve.
- **Lab**: board of 4 or 5 cards, samples "Mẫu turn" (one stated MTT line, ~35bb: BTN opens, BB calls, flop K85 check /
  c-bet 50% / call; turn Ks8h5d7c, pot 12, stack 30, OOP bets 33, IP 50+100, 1 raise; BB's range holds flatted Kx, BTN's
  some air, so OOP leads ~10%) and "Mẫu river" (its turn check-check continuation, river 2s). After check-check or a call
  the user picks the river card from a rank × suit matrix (A→2, blank slots for board cards); the board shows the river
  apart, the path shows "River X", "Đổi lá river" goes back to the picker. Bet / raise / all-in amounts count from the
  start of the street; headers show pot, stack behind and SPR. A turn solve stops at 0.3% pot (river: 0.1%), 2,000
  iterations or 60 s; it runs in ~0.5 s time slices (progress and deadline checks) and warns before a big tree
  (> 2M entries) that it may be slow.
- **Speed** (Node, WASM, `bench/postflop.bench.ts` `postflop.turn.*`, to 0.3% pot): lab turn sample ≈ 1.5 s; narrow ranges
  (≈ 100 combos) 0.6–9 s; BTN-vs-BB-wide ranges (≈ 600 / 500 combos) 2.6 s with one size at SPR 2.5 up to ≈ 46 s with two
  sizes at SPR 5. The wasm is built with `simd128` (`crates/postflop/.cargo/config.toml`; ~7–9% faster, bitwise-identical
  output; needs Safari 16.4+), and terminals with no opponent reach are skipped (exact). Not yet done: suit isomorphism
  on the river card (saves 13 or 26 of 48 rivers only on two-tone / monotone turns), threads.

## P4-0 — river prototype
- **Game**: heads-up **river** only. Inputs: 5-card board, pot at the start of the river, effective stack behind, river
  ranges for OOP and IP (169-class weights expanded to 1326 combos, board-blocked combos removed), bet sizes per player
  (% pot), raise sizes (% of the pot after calling, lifted to the no-limit min-raise), max raises, an **opt-in all-in**
  added to every bet / raise decision ("Thêm all-in", on by default in the lab), and an all-in threshold (a size leaving
  < 10% of the pot after a call behind becomes all-in; sizes landing on the same amount are merged).
- **Limits**: trees over 4M action×hand entries are refused while they are built (`GameError::TreeTooLarge`), keeping a
  worker under ~200 MB; the lab stops at 0.1% pot, 2,000 iterations or 20 s and warns when it did not converge.
- **Payoffs**: chipEV on a river-start basis (the pot belongs to nobody: winner `pot + x_loser`, loser `−x_loser`, tie
  `pot/2`), so `EV_OOP + EV_IP = pot`. ICM: see "ICM after the flop".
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
- Built with `npm run build:wasm` (pinned toolchain in `crates/postflop/rust-toolchain.toml`, `simd128` in
  `crates/postflop/.cargo/config.toml`); the ~78 KB
  `src/lib/postflop/solver.wasm` is committed so Vercel and `npm test` need no Rust. CI rebuilds it and fails if the
  committed file is stale (the build is byte-reproducible).
- `src/lib/postflop/postflop.ts` typed wrapper (encode/decode, `solveRiver`, `reachAlong`, `classMix`);
  `postflopWorker.ts` + `postflopClient.ts` a dedicated worker (never queues behind the interactive worker).
- Spots: `src/lib/postflop/spot.ts` (samples, form to config, target and limits per first street)
- Preflop solution to spot: `src/lib/postflop/preflopSpot.ts`, panel `src/components/PostflopFromPreflop.tsx`
- UI: `src/components/PostflopLab.tsx`, mounted by `src/postflop/LabPage.tsx` when the URL has `?lab=postflop`
  (lazy chunk; the app's first-load bundle and tabs are unchanged). Browser check: `qa/scripts/postflop-smoke.cjs`.

## Next steps (proposed order)
1. ~~**P4-1 Turn + river**~~, ~~**P4-2 Flop**~~ (done above); still open from them:
   - **turn subtrees split across k Web Workers** (est. 2.5-3.5x on 4 cores; no SharedArrayBuffer: a worker owns some turn
     cards and exchanges only the reach and value vectors at the flop's chance nodes each iteration);
   - ~~a batch of solved flops as static files~~ and ~~re-solving a turn from the ranges that reach it~~ (T-11a, docs/BOTS.md);
2. ~~ICM terminal payoffs~~: done, see "ICM after the flop".
3. ~~**Ranges from the preflop solver**~~ (P4-3).
4. **Study integration**: postflop view in the Study tab (after B-44), hand-category filters, board texture reports.
5. **Performance**: multi-threading (SharedArrayBuffer needs COOP/COEP), caching of solved spots (ROADMAP).

Honesty: the lab page labels results "bản thử" — typed or preflop-model ranges, chipEV, chosen sizes (+ optional
all-in). Per-hand EV shown in the lab is the EV at the start of the first street solved ("EV gốc flop" / "EV gốc turn" / "EV gốc river"),
also on river nodes; the table under the grid gives the EV of each action from the node on (P4-3).

## QA P4-0 deferred (qa/reports/P4-0/)
- ~~EV per node and per action (poker-critic P-2)~~ (P4-3), equity against the range at the node (P-8), named preset spots (P-9).
- Stop keeps the partial result; field-level error messages (reviewer R-5, ux D-11); bigger grid / patterns per bet
  size on phones (ux D-4, D-6).
- Hot-loop allocations and scratch buffers, SIMD (reviewer R-4, performance F-2..F-5); f32 storage and per-street
  export were done in P4-1 behind the golden-output test `river_golden_output`. Benchmarks: `bench/postflop.bench.ts` (part of `npm run bench`).
