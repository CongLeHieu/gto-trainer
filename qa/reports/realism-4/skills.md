# Realism round 4: checks

- `player` on production (42 hands, 30 drill answers): `player.md`. Fixed: P-1 (grade and texts; the flaw itself is backlog R-10), P-2, P-4, P-6, P-8 to P-11, P-13, P-14. Open: P-3, P-5 (need a flop rebuild, R-10), P-7 (preflop drill: thread of the cold-call release), P-12, P-15.
- `realism-checker` on the branch: `realism-checker.md`. R-1 to R-8 fixed; the 13 stored turns of `rc4-screen.cjs` and `rc4-bb50.mts` were run again after the fixes (the BB behind an all-in blind now calls 11–23 % instead of 50 %).
- `/code-review --fix`: 6 findings, all fixed. `/simplify` and `/security-review` done by the author on the diff, without their agents: no new input from outside but two browser-storage values, both checked on reading.
- Not run: `tester` (the author and the review ran the full suite, both type checks, the build and the 209 smoke steps), `performance-engineer` (the overcall value takes 0.1–0.2 s, once per such turn, in the worker), `ux-critic` (one line in the plan, no new layout), `poker-critic` (the realism-checker recomputed eight EVs with its own code).
