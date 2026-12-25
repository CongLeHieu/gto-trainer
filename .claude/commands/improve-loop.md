---
description: Autonomous improvement cycle - dogfood the app as real users, plan, build, QA, merge and deploy.
argument-hint: "[cycle-name] [focus]"
---

Run ONE improvement cycle. Cycle name: first word of "$ARGUMENTS" or `cycle-YYYY-MM-DD-HHMM`. Focus: rest of "$ARGUMENTS" (may be empty). Report dir: `qa/reports/<cycle>/`.

1. **Dogfood** (parallel): launch `player`, `ux-critic` and `performance-engineer` (benchmarks + scale review only, no code changes) against the production URL (see CLAUDE.md "Deployment"; fall back to a local preview build) with the report dir and focus.
   `player` plays by hand (its "Play by hand" section) and rotates through ALL modes over the cycles, the least recently played first; it lists in its report which modes it played and which it did not.
   This step is never skipped, even when the cycle (or a scheduled weekly run) only picks one small backlog item: `player` and `ux-critic` must each write their report to `qa/reports/<cycle>/` before step 2. If a run is too short for a full cycle, do steps 1, 2 and 6 and leave the build for the next cycle rather than skip the dogfood.
2. **Plan**: launch `product-manager` with the report dir. It updates `docs/BACKLOG.md` and writes the "## Next" spec.
3. **Build**: create the worktree for branch `feat/<backlog-id>-<slug>` (CLAUDE.md "Working directories") and launch `developer` in it.
4. **QA** on that branch: run `/qa-round <cycle>` (tester, poker-critic, reviewer, performance-engineer in parallel → fixer → `/code-review --fix`, `/simplify`, `/security-review` → tester verify).
5. **Ship** only if everything is green (typecheck, tests, build, CI on the branch, no open critical/major findings): follow the "Release procedure" in CLAUDE.md (PR into `main`, merge, verify production; the Vercel build applies the DB migration). Before merging, have `product-manager` mark the item done in `docs/BACKLOG.md` on the feature branch, so the update ships in the same PR.
   If anything is not green after one extra fixer pass, do NOT merge: leave the branch pushed and report why.
6. **Close**: check that `qa/reports/<cycle>/` holds `player.md` and `ux-critic.md` (and, if a branch was built, the QA round reports listed in `/qa-round` step 2); name any missing one and why in the summary. Then run `progress-reporter` and include its report in the summary. Summarize for the user: what users complained about, what was built, link to the live site, what is next in the backlog.

Guardrails: one work package per cycle; never weaken or delete tests to get green; never touch secrets or permission settings; never change the product direction in ROADMAP.md.
