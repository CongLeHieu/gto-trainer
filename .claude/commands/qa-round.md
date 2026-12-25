---
description: Run one QA round - tester, poker-critic, reviewer, performance-engineer (and ux-critic for UI changes) in parallel, then fixer, then tester again to verify.
argument-hint: "[round-name] [focus area]"
---

Run one QA round on this repo. Round name: first word of "$ARGUMENTS" or today's date (YYYY-MM-DD). Extra focus: rest of "$ARGUMENTS" (may be empty).

1. Create (or reuse) the branch worktree per CLAUDE.md "Working directories" and `qa/reports/<round>/` inside it. Pass the worktree path to every agent.
2. Pick the agents from the diff against `origin/main` (`git diff --name-only origin/main...HEAD`), then launch them in parallel. Tell each the report directory `qa/reports/<round>/` and the focus area.
   - Always: `tester`, `reviewer`, `performance-engineer`.
   - `poker-critic` is REQUIRED when the diff touches poker logic or content: `src/lib/drill*`, `pushfold*`, `preflop*`, `icm*`, `equity*`, `evaluator*`, `hands*`, `study*`, `solveCache*`, the worker that runs solves, `public/preflop/`, or poker copy (ranges, terms, feedback). Otherwise run it anyway unless the diff has no poker effect at all.
   - `realism-checker` is REQUIRED when the diff touches a screen or engine where hands are dealt, played, graded or described (Trainer, Đấu bot, Giải tay đôi, Chơi cả giải, drills, Study, hand import). It plays the changed screens and compares the options at every decision with a real table.
   - `player` is REQUIRED for a new or changed feature people play or practise with: it plays the changed modes hand by hand like a person (`qa/scripts/table.cjs`), before the merge. What it finds is fixed and played again until a pass brings no critical or major finding.
   - `ux-critic` is REQUIRED when the diff touches `src/components/`, `src/styles*`/CSS, `index.html` or anything users see (copy, layout, brand). Give it the preview port 4175.
   - An agent may be skipped only with a written reason: add a "Skipped agents" line to `qa/reports/<round>/skills.md` naming the agent and why (e.g. "poker-critic: lazy-loads a library, no poker logic"). A skipped required agent with no reason means the round is not finished.
   - Launch 2 or 3 agents at a time, not all at once (all five together hit the usage limit).
   - Cross-check: critical and major findings of one agent are checked by another one (`player` or `realism-checker` on the real screen for a finding made from code, `poker-critic` with numbers for one made on the screen) before they are fixed or rejected. "Documented as a limit" is no reason to reject.
3. When all of them return, launch `fixer` pointing at `qa/reports/<round>/`.
4. On the whole branch diff including the fixer's uncommitted changes (working tree vs `git merge-base origin/main HEAD`), run these skills once, in order (the pre-PR checks in CLAUDE.md rely on this run and do not repeat it):
   - `/code-review --fix` — find and fix correctness bugs in the diff
   - `/simplify` — clean up the changed code
   - `/security-review` — security pass; fix anything critical/major
   Save a short summary of each to `qa/reports/<round>/skills.md`.
5. Launch `tester` again with report directory `qa/reports/<round>/verify/` to confirm the fixes and check for regressions; if `realism-checker` ran, launch it again too, on the fixed screens.
6. Summarize for the user: which agents ran (and which were skipped, with the reason), findings per agent, what was fixed / rejected / deferred, final test status, and remaining open items. Do not commit unless the user asks.
