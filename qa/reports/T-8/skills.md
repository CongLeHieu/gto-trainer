# T-8: QA round, checks and decisions

**Agents (all five ran on the first version, cae1462):** tester, poker-critic, reviewer, performance-engineer, ux-critic; reports in this folder. The fixes were made by the orchestrator, not a separate `fixer`; the tester was not run a second time, its checks were rerun directly.

**Fixed**
- Poker: leak drills dealt spots outside their stack band (now redrawn until in band); a rare node could outrank a common one; following the RNG roll counted as a mistake; hands from other payouts / ICM stages were reviewed with a possibly different answer (they now wait); the longest-waiting hands could wait forever (4 of 12 places kept); weekly table mixed in the leak drills; wording.
- Review, tester: R-1…R-8, T-1…T-4. T-5 partly: a card missing on the current settings still counts as done for the day.
- UX: D-1…D-13; D-8 partly (the "Drill lại" banner keeps its name).
- Performance: F-1, F-2.

**Not done (T-8b in docs/BACKLOG.md):** P-12 (only BB leaks in "Gặp open raise" skip nodes whose answers come from the model's limits), F-3 payload caching, F-4 memoisation, budgets for `bench/trainingPlan.bench.ts` (not in `npm run bench`), B-30 same-run re-queue.

**Skills on the diff**
- `/code-review --fix` (medium): 6 findings, all fixed: account switch during a leak drill, free step opening on an old leak drill, a step stopping at midnight, hands answered during the session restore missing from the plan, satellite leak drills running out of attempts, the bench timing nothing. Only the midnight one has a regression test.
- `/simplify`: done by reading the diff, without its agents; nothing further changed.
- `/security-review`: done by reading the diff, without its sub-agents; no findings. No new table; the one new query uses a constant filter and RLS returns own rows only; stored plans and rows are validated on read; no raw HTML.

**Checks after the last code change:** both typechecks, 1,858 unit tests, build, smoke.cjs 190/190, t8.cjs 19/19, b45b.cjs, b66c-b81a.cjs 10/10.

**Not tested:** a real signed-in account; the account-switch, free-step and satellite fixes in a browser.
