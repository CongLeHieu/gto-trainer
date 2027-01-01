# Realism round 7 ("Gặp shove và call"): checks

- `realism-checker` (`realism-checker.md`): R-1 (satellite bubble), R-2 (bounty), R-3 to R-8 fixed after the report. It recomputed 50 graded spots: 49 with the same sign, one tie.
- After the report, by the author: in the middle stage about half of the hands had a shove or a first call of 45-100 % of hands (stacks of 2-5bb, one-caller model). `realRanges` refuses them, in the exercise and in the run. `overcall-yield.mts`: 30 of 30 tables give a hand on the bubble and at the final table, 25 of 30 in the middle; average shove 21-26 %, call 9-19 %.
- `/code-review medium --fix`: 4 findings, fixed with tests where they are in `src/lib`.
- `/simplify`, `/security-review`: by the author on the diff, without their agents: one small view on existing parts; no request, no HTML from strings, one localStorage key that is checked when read.
- Not run: `poker-critic` (the realism-checker recomputed the EVs and read the advice), `ux-critic` (the table and grade of the run, seen on desktop and phone), `performance-engineer` (a hand takes 1-2 s), `tester` (suite, type checks, build, smoke by the author).
