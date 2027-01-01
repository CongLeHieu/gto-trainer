# Realism 13 (push/fold drill, Study, table and hand review with few bb; B-136): what ran

- poker-critic three times and realism-checker three times (reports beside this file). Not fit at first (2 blockers), not fit on the second look (S-1, S-2), fit to ship on the third after T-1.
- `/code-review low --fix`: two findings fixed (old charts kept in the browser storage, text of the FGS comparison). `/simplify`, `/security-review`: by hand on the diff (solver maths and sentences; no new input, request or stored field). Nothing to change.
- Skipped: `performance-engineer` (waits timed by realism-checker and `settled.mts`, 1-2 s per opener), `ux-critic` (sentences only, same screens), `tester` (the author ran typecheck, tests, build, smoke), `reviewer` (`/code-review`).

| Finding | Result |
|---|---|
| R-1, P-1 blockers: push/fold table crash, PKO cut with tables measured without bounties | fixed: ranges settled at the table's own stacks, antes, prizes and bounties |
| P-2..P-6, R-2..R-8 | fixed |
| S-1, S-2: callers behind a caller with bounties; the run graded near the money with cut ranges | fixed |
| S-3, R-9, R-14, T-2: calls with players behind were graded as if they fold | played out from a 6.5 % chance of a second caller (to about 16bb); `rc13-twelve.mts`: beyond it the verdicts agree except hands near zero, and the drill says who is not counted |
| T-1 major: a villain who folded came back into the pot in the grade | fixed, test |
| R-11, R-13: share needed | on the card, with ICM and bounties marked as chips only |
| R-10 minor: next hand 1.4 s with 2 s of reading, 3.3 s at once, longest 8.3 s | open, kept in BACKLOG as B-139 |

After the third look only T-1, T-2, R-13, R-14 and one of the five welcome hands (KQo, now with the players behind) were changed: checked with `rc13-twelve.mts` and unit tests, no fourth round.
