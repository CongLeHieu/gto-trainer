# DRILL-3 QA round: skills and fixes
Agents: poker-critic (design review, then audit of the build), tester, reviewer, performance-engineer.
Skipped agents: ux-critic — the UI change is two lines of muted copy in the drill config panel (seat range note, level
note); no layout, style or component change. Checked by the tester in the browser and by the smoke test.
The fixes were applied by the orchestrator (small diff), not the fixer agent.

## Fixed after the round
- P-1 / R-1 / F-1 (major): satellite spots keep the hero's other node types as extras; the balanced type only picks the
  designated node. Re-measured: 0 of 24 solves empty (was 10-25 of 24-60). Satellites stay mostly calls (documented).
- T-1 / R-2 / R-3 / P-3: the note gives the seat range over every players-left value, only under Tự chọn.
- P-2: Cấp 1 wants 3 classes per side in the first two attempts (20 of 24 freezeout 8-max solves pass; heads-up 11 of
  24, hence the fallback to 1 class). P-4: CLEAR_SIDE_MIN 12. R-4: comment, clearSides built on clearClasses.
- F-1 budget: bundle.drillField.js re-based (performance.md).

## Deferred
- Satellite scenario on split tables: B-92. Any-two satellite opens redrawn, dualSolver from 3 cores (perf F-1 / F-3),
  bench budget clean-up (F-4): not blocking.

## Skills
- /code-review --fix: no findings. /simplify (inline): two comment reflows, nothing to merge or remove.
- /security-review: no findings (pure client-side math and React text; no auth, DB, network or HTML injection surface).
