# QA round T-11b: skills and agents

- Agents: `poker-critic` (capped at 25 tool calls, see its report).
- Skipped agents: `tester` (typecheck, tests, build, smoke 194/194, `qa/scripts/play-bot.cjs` on desktop and phone against gto, folder, floater and
  light3bet, and `play-bot-quality.mts` were run by the orchestrator); `ux-critic` (same screen as T-11a plus one select, a sentence and a second
  badge row; the orchestrator read desktop and phone screenshots); `reviewer` (`/code-review` and the four `/simplify` agents read the whole diff);
  `performance-engineer` (the CFR loop is untouched; longest wait for the bot in the browser 2.3 s); `fixer` (the orchestrator applied the fixes).
  All to stay inside the usage limit.
- Fixed from the poker audit: P-1 (the review says when waiting earns more), P-2 (names the action the solver mostly plays, and mixes; regression
  tests), P-3 (docs table), P-4 and P-6 (copy). Deferred: P-5 (raise `below` at `vs3bet` with the next flop rebuild).
- `/code-review low --fix`: totals went back to the stored ones when the browser storage is blocked (fixed). The old flop files it flagged were
  replaced by the rebuilt set (95eabcd52e6d9c2b).
- `/simplify`: one `mainGrade`, `isFlawed`, `seatOf`; equities cached per player in the solver; preflop exploit cached per page; path walk reuses
  `reachAlong`. Skipped: exploit files per bot (the GTO bot's player downloads about 15 KB more per hand), a best response inside `preflop.ts`.
  Two flops solved again after these changes were byte-identical.
- `/security-review`: done by the orchestrator without sub-agents; no findings (client-side maths, same-origin static files, no HTML injection, new endpoint, table
  or secret).
- Seen in the screenshots and fixed: "solver thường …" for a hand outside the solver's range when the solver has nothing against the exploit action.
