# QA round T-11c: skills and agents

- Agents: `poker-critic` (`poker-critic.md`; the simulations are `qa/scripts/play-hidden-*.mts`).
- Skipped agents: `tester` (typecheck, tests, build, smoke and `qa/scripts/play-bot.cjs` with `BOTS=hidden` on desktop and phone were run by the
  orchestrator); `ux-critic` (the orchestrator read desktop and phone screenshots of setup, guess and answer); `reviewer` (`/code-review` and the four
  `/simplify` agents read the whole diff); `performance-engineer` (no solver change; the efficiency agent timed the session maths: under 0.1 ms at 600
  decisions); `fixer` (the orchestrator applied the fixes). To stay inside the usage limit.
- Poker audit, all fixed: P-1 (verdict by the likeliest type, regression test), P-2 (what the player has not tried, tests), P-3 (baseline is what the GTO
  bot plays), P-4 (row for a 3-bet all-in), P-5 to P-7 (copy, bold rows beyond two standard deviations).
- `/code-review low --fix`: the odds of the light 3-bet caller were filtered with the seated bot's range, so folds never counted against it (fixed,
  regression test; the simulation in docs/BOTS.md was run again after it).
- `/simplify`: reuse of `pick`, `pct`, `botOf`, `STREETS`; one notes block; `sessionOver`; totals without `hideType`. Skipped: keeping the real view
  in the store and hiding it in a selector, a config union instead of the `hidden` id, `PreflopNodeKind` on every decision, a filter per type (larger
  than the gain now).
- `/security-review`: done by the orchestrator; no findings (client-side only; stored sessions are validated before use; no HTML injection, new
  endpoint, table or secret). The hidden type can be read in localStorage; it is a practice game, not a contest.
