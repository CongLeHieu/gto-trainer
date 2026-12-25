# QA round T-11d: skills and agents

- Agents: `poker-critic` (`poker-critic.md`).
- Skipped agents, to stay inside the usage limit: `tester` (the orchestrator ran typecheck, tests, build, smoke, `play-mini.cjs` and `play-bot.cjs`); `ux-critic` (the
  orchestrator read desktop and phone screenshots of setup, play, hand end and tournament end); `reviewer` (`/code-review` and the four `/simplify` agents read the whole
  diff); `performance-engineer` (no solver change; waits are measured by `play-mini.cjs`); `fixer` (the orchestrator applied the fixes).
- Poker audit: P-1 (note on the missing limp in the setup and under the hand), P-2 (light 3-bet caller not drawn), P-3, P-4, P-6, P-7 (copy), P-5 (turbo has 4 hands per
  level, softer sentence) fixed. Left for later: a heads-up limp branch (BACKLOG T-11e).
- `/code-review low --fix`: a solve pushed out of the worker by the other table is solved again (fixed, then narrowed to that very error).
- `/simplify`: shared `readJson`, `bestOf`, `shuffle`, `deal`; bounded exploit cache; dead fields removed. Skipped: a worker that keeps several solves, one stack and chip rule for
  9-handed and heads-up hands, `covers` derived from the depths (larger than the gain now; the last one needs a flop rebuild).
- `/security-review`: done by the orchestrator without sub-agents; no findings (client-side only, stored state validated, no HTML injection, no endpoint, table or secret).
