# QA round T-11a: skills and agents

- Agents: `poker-critic`, `ux-critic`, `reviewer` (each capped at 25 tool calls, see their reports).
- Skipped agents: `tester` (typecheck, tests, build, smoke and `qa/scripts/play-bot.cjs` were run by the orchestrator),
  `performance-engineer` (no change to a solver; live solve times measured by the orchestrator: turn under 5 s with a loaded CPU, river
  under 0.1 s), `fixer` (the orchestrator applied the fixes). All to stay inside the usage limit.
- Fixed: P-1 (card removal on the flop, regression test), P-2, P-3 (stated in the limits text), P-4 / R-2 (no grade above 1 % pot, bot keeps to
  good actions), P-6, P-7 / R-1 (text: off-range hands are ungraded on the flop only, later EVs are valid against the bot's play), P-8 (sizes
  named), R-3…R-6, D-1…D-7, rounding and hand names.
- Deferred (BACKLOG T-11e): P-3 recalibration of the preflop realization for middle pairs in the BB, P-5 (tag bluffs by equity against the
  hands that continue), 33 % flop bets.
- `/code-review low --fix`: ungradeable flop hands decoded as big losses (fixed, test), `toCall` above the stack (fixed).
- `/simplify`: shared helpers instead of local copies.
- `/security-review`: no findings (static same-origin files, text rendered by React, no new table, secret or endpoint).
- Found by `qa/scripts/play-bot-quality.mts` on SB–BB after the round: the bot folded strong hands to bets the solver never makes, because the thin-line check used the range already restored by `nextReach`. Fixed with a regression test; turn loss against a maniac 1.27 % → 0.06 % pot per decision.
