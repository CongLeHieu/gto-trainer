# Round B-44b: skills on the fixer's diff

Agents run: tester, poker-critic, reviewer, performance-engineer, ux-critic (all required ones; none skipped). Then fixer.

## /code-review --fix (medium)
Two important findings, both fixed with regression tests in tests/b44b-fix.test.ts:
- `icmComparison` could never return 'rare' (thresholds swapped): 'none' now = chip report `rare`, 'rare' below PREFLOP_REACH_EPS.
- The SRP lottery was still built for responders who cannot flat (extra ICM evaluations, possible false merged-field flag): now `ZL()`.

## /simplify (4 agents)
Fixed: ICM SRP lottery reuses `calledPot`'s `potAI` (no second pot formula); `flat` hoisted for srp / wS; chain kind computed once in getIcm; `chipReach` 'none' from the report's `rare` flag; players left / field formatted with vi-VN grouping (smoke regex + test updated); merged duplicate `.pf-nodes` / `.pf-model` CSS rules; full visually-hidden declaration list for `.pf-best-text`.
Skipped (bigger than a cleanup or deliberate): reuse the solver's own sub-game for chain seat values and an internal solveIcm without chipEV / equities (efficiency, a few % of a request — noted for F-2/F-6 follow-up); structured ICM-off reasons instead of the prefix check; shared merged-field copy constant across three components; onChange + onClick on the chipEV radio (deliberate, R-2/T-3); preflopFoldValue memo double walk (negligible).

## /security-review
No findings: client-side math only; no new fetch paths, sinks, deserialization or secrets.
