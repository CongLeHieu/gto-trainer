# P4-1 — skills on the fixer's diff

Agents run: tester, reviewer, performance-engineer, poker-critic, ux-critic (all required ones; none skipped). Skipped agents: none.

## /code-review --fix
- Fixed: `alive` ref in `Result` was only ever set false, so under React StrictMode (`npm run dev`) an unloaded river never opened. Now set true on mount, false on cleanup.
- Fixed (by the orchestrator): creating the new solve before freeing the old one doubled peak wasm memory, since `pf_new` allocated the solver buffers. `Solver::new` no longer allocates; the first `run` does, after the worker has freed the previous solve. `average_strategy` returns uniform before the first run. Test: `solver_buffers_are_allocated_by_the_first_run`.

## /simplify
Applied:
- Chance-node branch accumulation shared by `cfr` and `evaluate` (`add_branch`) instead of two copies.
- River card list computed once (`Game::slots`) and used by `build_hands`, `end_street` and `hand_ev_equity`; dead `slot == FULL_BOARD` guard removed.
- `hand_ev_equity` zeroes the blocked hands' totals instead of an O(n·k) `contains`, and returns the root EV from the same walk: `export` walks the tree 2 times instead of 4.
- `makeCard` instead of a hand-written encoding in the river picker; `actionFrequencies` / `classMix` memoised so clicking a grid cell does not recompute them.
Skipped (noted for later, no behaviour change needed now): moving river loading into `PostflopLab` (drops the `alive` ref), typed progress detail in `workerClient`, staleness derived from the worker, rejecting stack 0 or exporting a runout flag, cached exploitability in export, subtree pruning on all-zero opponent reach, `withStreet` node-array copy per river (≈1–3 ms), breadcrumb path re-walks.

## /security-review
No findings. The diff adds no workflow, shell, network or storage surface; UI output is React-escaped text; the postflop worker is a same-origin dedicated worker; solve tokens only match a solve to its street requests; no secrets. `.cargo/config.toml` only adds `+simd128`.
