# Realism 14 (all-in over a short shove B-137, equal stacks out together B-138): what ran

- realism-checker and poker-critic twice each (reports beside this file). Not ready at first; accepted on the second look.
- `/code-review low --fix`: no findings. `/simplify`, `/security-review`: by hand on the diff. Security: the one stored field that changed (`pre`, the answers kept for a reload) is checked against the three action names; nothing else from outside. Nothing to change.
- Skipped: `performance-engineer` (the play-out replays a deal up to twice more, only where somebody goes over a call: no longer waits seen), `ux-critic` (one more question on the same screen; looked at on 1280 and 390px), `tester` (the author ran typecheck, tests, build, smoke), `reviewer` (diff read by the author and by both agents).

| Finding | Result |
|---|---|
| R-1 major: all-in offered after less than a full raise | fixed (TDA 49-A), test, referee over 14,550 hands |
| P-1, R-2 major: chips of a caller who gave up, and of the hero's first call, were forgotten | fixed, tests |
| P-2 major: too many folds behind an all-in over | wider, by what earns in the play-out (chips, ICM) |
| R-3, R-4, R-5, P-3, P-5 | fixed |
| P-4: rank equal stacks by chips before the ante | not changed: TDA 22 was read as "after the ante" in rounds 1, 10 and 14 |
| P-6 minor: defends the same after somebody has called the all-in over | fixed after the second look by the critic's list, test |

R-5 and P-6 came after the last look: unit tests and `over-hero.cjs`, no third round.
