# T-9 QA round: skills and fixes
Agents: tester, poker-critic, ux-critic (reports in this folder; they audited commit ff2a1f2, before the fixes below).
Skipped agents: reviewer - covered by /code-review on the same diff. performance-engineer - no solver, ICM or equity code
changed; bundle sizes read from the build (builder is a lazy chunk, first-load bundle about 198 KB).
The fixes were applied by the orchestrator, not the fixer agent. The agents did not re-audit after the fixes; the
orchestrator re-checked with unit tests, the smoke test and a browser walk at 1280 and 360 px.
Not covered: the signed-in list was not run against a real account (code read, RLS checked on Postgres).

## Fixed after the round
- Poker: any-two fixed spots are dealt with a note, BTN / SB shovers count by effective stack, stage changes keep seats,
  players left and bounties consistent, summary shows players left, clearer refusals, "Sit & Go" label.
- Tester T-1..T-8, UX D-1..D-18 except the deferrals below.
- Found while re-checking: the stage and EV-model selects overflowed at 360 px; picking BB defaulted to a shover too deep
  for push/fold (now the closest seat with a push/fold stack).

## Deferred (BACKLOG T-9b)
- Solve check before saving, `A2+` / `Ax` syntax, templates / range preview, tester T-9 (id clash between two accounts on
  one device), drill count on the entry button (D-12), separate "Chép link" button (D-17), focus back to the played row (D-9).

## Skills
- /code-review --fix: 7 fixes. /simplify (4 agents): shared helpers for session errors, dashes, event / field labels, shover
  rule, table-plan errors, opened links; local list parsed once per stored text; settings fields checked by the compiler.
  Skipped: `builder` flag on ConfigPanel, moving the form state to lib, a separate skip rule for picked shovers, an
  upfront 12bb position check (field stacks make it only partly true).
- /security-review (inline, no sub-agents): no findings. Rows are owner-only (RLS + explicit grants, anon revoked), links are
  rebuilt from known fields, all text is rendered by React.
