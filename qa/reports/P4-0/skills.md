# P4-0 QA round — process notes

Agents run in parallel: tester, poker-critic, reviewer, performance-engineer, ux-critic (all required for this diff).
Skipped agents: none. Fixer: the orchestrator applied the fixes directly in the worktree (small, cross-cutting changes in
the Rust crate, wrapper and lab UI); tester's failing tests became regression tests (tests/postflop-tester-fixes.test.ts).

Fixed: P-1/R-1 all-in opt-in (input format v2), P-3 min-raise, P-4 DCFR t−1, P-5/P-6/P-7 labels, P-2 stopgap label
"EV gốc river", R-2 tree cap 16M→4M entries, R-3 fresh instance after a wasm trap + pf_free in finally, R-5 20 s
deadline + not-converged warning, R-6/T-1/T-2 shape checks in encodeInput, T-3 step ≥ 1 and run() clamp, D-1 hatched
fold, D-2 terminal actions at full strength, D-3 focusable cells + detail line, D-5 out-of-range contrast, D-7 copy
(Lượt OOP, EV first, % pot on bets, 0% dimmed, Nước Chuẩn back link), D-8 header class clash, D-9 mobile form, D-10
touch targets. Bench: bench/postflop.bench.ts added to `npm run bench` (budgets from performance-engineer).
Deferred: see docs/POSTFLOP.md "QA P4-0 deferred".

Before the round: /code-review --fix (tree-size limit in Rust), /simplify (GameError, Result tree build, O(n) helpers,
memoised view), /security-review (no findings).
