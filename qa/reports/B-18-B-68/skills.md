# QA round B-18-B-68: orchestration notes

Agents run: tester, poker-critic, reviewer, performance-engineer, ux-critic (none skipped).

## Fixer step
Applied by the orchestrator instead of the `fixer` agent (it had the design context). Fixed:
- poker-critic P-1 (copy, Study warning for stacks <= 6bb whose blind is outside the horizon, 2 hands at 5 players), P-2 to P-6 (assumption texts).
- reviewer R-1 (tourneyRun bench), R-2 (next hand solved to 0.005bb at <= 6 seats: EV differences now within ~0.01bb), R-3 (an FGS solve of
  another game is aborted), R-4 (`fgs` validated), R-5 (`gameUtility` ignores `fgs`), R-7 (stale references).
- performance F-3 (payouts read once per solve), F-4 / tester T-2 (time hint for short tables).
- tester T-1 (comment), T-3 (a cancelled spot starts again on return), T-4 (% chip digits).
- ux D-1 to D-7, D-9, D-10.
Deferred: D-8 (focus after Giải / Huỷ, older pattern), R-6 (fields far beyond the settings maximum), F-6 (older budget overrun),
older QA scripts that import the removed ICM engine (history, not run by any command).
Removed: the reviewer's scratch tests (needed a second copy of the solver); the tester's edge cases moved to tests/b18b68-edge.test.ts.

## /code-review --fix
3 findings fixed with tests: node changes within one FGS game reuse the running solve; cancel points between the hands of a
2-3 hand solve; cancel seen while helpers finish old work.

## /simplify
Done inline over the four angles (reuse, simplification, efficiency, altitude): nothing left to change.

## /security-review
Done inline. No findings: client-only math, workers receive typed messages, React escapes all text, no new network or storage.
