---
description: Run one QA round - tester, poker-critic and reviewer in parallel, then fixer, then tester again to verify.
argument-hint: "[round-name] [focus area]"
---

Run one QA round on this repo. Round name: first word of "$ARGUMENTS" or today's date (YYYY-MM-DD). Extra focus: rest of "$ARGUMENTS" (may be empty).

1. Create `qa/reports/<round>/`.
2. In parallel, launch the `tester`, `poker-critic` and `reviewer` subagents. Tell each the report directory `qa/reports/<round>/` and the focus area.
3. When all three return, launch `fixer` pointing at `qa/reports/<round>/`.
4. Launch `tester` again with report directory `qa/reports/<round>/verify/` to confirm the fixes and check for regressions.
5. Summarize for the user: findings per agent, what was fixed / rejected / deferred, final test status, and remaining open items. Do not commit unless the user asks.
