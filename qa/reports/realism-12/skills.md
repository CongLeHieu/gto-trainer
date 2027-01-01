# Realism 12 (side pots at short tables, ranges under 6bb; B-135): what ran

- realism-checker twice (99 side-pot hands on screen, 14,000 engine deals) and poker-critic twice: reports beside this file. Not ready at first; fit to ship after the fixes.
- `/code-review low --fix`: first pass found nothing, its second look did not finish. `/simplify`, `/security-review`: by hand on the diff (solver maths, sentences; the one new stored field `pre` is checked against a fixed list). Nothing to change.
- Skipped: `performance-engineer` (one pass over the ranges per solve, no new loop; the play-out is the one that was there), `ux-critic` (sentences only, same screens), `tester` (the author ran typecheck, tests, build, smoke), `reviewer` (`/code-review`).

| Finding | Result |
|---|---|
| Villains under 6bb shove and call ~90 % (found by the author while testing) | `shortRanges.ts`, reference `qa/scripts/multicall-nash.mts` |
| P-1, P-2 major: cuts near the money and blind against blind | nothing cut where a second caller is rare; S-1: the cut grows from 10 to 35 % |
| P-3, P-4, S-2: call widths of blinds and short stacks | follow the shove's width; a blind of 3bb or less against a much bigger shove is not cut |
| P-5, P-6 | fixed |
| R-1, R-2: the grade leaves out later bets, lost its explanation | both on screen |
| R-3, R-4, R-6: wrong sentences, order of the story | fixed, tests |
| R-5 (older): equal stacks out together do not tie | B-138 |

After the second look only S-1, S-2 and R-6 were changed: checked with the critic's scripts `pc12-limit.mts`, `pc12-jump.mts` and unit tests, no third round.
