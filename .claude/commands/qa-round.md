---
description: Run one QA round - tester, poker-critic and reviewer in parallel, then fixer, then tester again to verify.
argument-hint: "[round-name] [focus area]"
---

Run one QA round on this repo. Round name: first word of "$ARGUMENTS" or today's date (YYYY-MM-DD). Extra focus: rest of "$ARGUMENTS" (may be empty).

1. Create (or reuse) the branch worktree per CLAUDE.md "Working directories" and `qa/reports/<round>/` inside it. Pass the worktree path to every agent.
2. In parallel, launch the `tester`, `poker-critic`, `reviewer` and `performance-engineer` subagents. Tell each the report directory `qa/reports/<round>/` and the focus area.
3. When all three return, launch `fixer` pointing at `qa/reports/<round>/`.
4. On the fixer's diff (working tree vs HEAD), run these skills in order:
   - `/code-review --fix` — find and fix correctness bugs in the diff
   - `/simplify` — clean up the changed code
   - `/security-review` — security pass; fix anything critical/major
   Save a short summary of each to `qa/reports/<round>/skills.md`.
5. Launch `tester` again with report directory `qa/reports/<round>/verify/` to confirm the fixes and check for regressions.
6. Summarize for the user: findings per agent, what was fixed / rejected / deferred, final test status, and remaining open items. Do not commit unless the user asks.
