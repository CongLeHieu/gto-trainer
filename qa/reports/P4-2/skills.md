# P4-2 — fixes and skills

Agents run: tester, reviewer, poker-critic, ux-critic, performance-engineer. Skipped agents: `fixer` (the orchestrator, who wrote the
code, applied the fixes directly), then tester again (`verify/`).

## Findings
- Fixed, major: R-1 (i16 strategy sums rounded to nearest froze small entries, deep flops diverged slowly: seeded stochastic
  rounding, test `deep_flop_keeps_converging`), P-1 (the sample's check-raise was 5x: raise 50 % of the pot after a call = 3x).
- Fixed: R-2, R-3, R-4 / T-1…T-4 (stale solution after a failed solve, pointers above 2 GB, form validation), P-2…P-7 (ranges, copy,
  donk hint), D-1…D-8 and D-10…D-13 (result announcement, single Giải / Dừng button, card picker of equivalent suits, layout), and the
  performance patch (SIMD river pass, f32 best response, cached check).
- Deferred: D-9 (fieldset grouping, only the raise label changed), a lower size cap on phones, F-4 (`withStreet` copies the node
  array), F-5 (exploitability checks at 10 and 20 iterations of a flop).

## /code-review --fix
- Fixed: a double click on "Giải" (or a held Enter) started and at once stopped the solve.
- Fixed: the flop benchmark used 100 % raises while the lab sample uses 50 %; flop budgets re-based on the real sample.

## /simplify
Applied:
- Samples, form-to-config and solve limits moved from the lab component to `src/lib/postflop/spot.ts`; page, worker, benchmark, tests and
  QA scripts use them instead of copies.
- One regret update and one strategy update (`Store::add_regrets`, `add_strategy`) for the earlier streets and the river pass; duplicate
  `Hands::order` table removed; caps in `Config::limits`. Same iterations and exploitability as before, same speed
  (flop sample 37.7 s before, 37.1 s after), wasm 159 KB -> 152 KB.
- Benchmark reads `memoryBytes()` and runs 5 extra iterations instead of 50 on flops; brute-force equity once per board in the Rust test.
Skipped (later, if needed): carrying the suit permutation to the page so that a tapped equivalent card opens itself (needed before bots use a
real board, see POSTFLOP.md), one chance-node walk for `deal` and `best`, `same_or_end` / `river_nodes` side tables, an explicit
"solution replaced" message from the worker, EV export in f32, shared test helpers for the older postflop test files.

## /security-review
No findings (done inline by the orchestrator, without sub-agents). The diff adds no network, storage, workflow, dependency or database
surface; page output is React-escaped text; form values reach the wasm as numbers and are checked by `parse_input` and
`Config::validate`; no secrets.
