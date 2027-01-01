# B-129 (PKO graded by the solver's bounty model): what ran

- realism-checker (50 hands, one replay) and poker-critic (190 tables, 545 questions): reports beside this file. Not ready at first; findings below.
- `/code-review low --fix`: one finding (two QA scripts with an old argument), fixed.
- `/simplify`, `/security-review`: done by hand on the diff by the author, without agents (solver maths, a few constant sentences; no input, storage, network or HTML sink touched). Nothing to change.
- Skipped: `performance-engineer` (no new loop per iteration beyond one table lookup; solve times printed by `pko-published.mts` stay the same), `ux-critic` (no layout change, sentences only), `tester` (the author ran typecheck, tests, build), `reviewer` (`/code-review` covered it).

## Second look
Both agents again (verify-realism.md, verify-poker.md): P-1..P-5 and R-1, R-3..R-7 closed. New: `softUneven` (small raise where the model shoves and a thin SB fold cost Hơi lệch at most), a note at BTN / SB opens, a line on players behind in the price, `rareOpen` also for the opener's own next decision, the small 4-bet named from 15bb, a note in the BB after a caller, figures of PREFLOP §12 refreshed.

## Findings and what became of them
| Finding | Result |
|---|---|
| R-1 / P-1 critical: a short all-in winner lost part of the pot to two deeper players | fixed in `preflop.ts` `flop()`; test "bounties of 0 change nothing" |
| R-2 / P-2: BTN and SB over short blinds shove far more than published | stated in PREFLOP §12, Study note and B-134; small opens under a third of the opener's play are not asked (`rareOpen`). The model itself is not fixed |
| R-3: ICM price without the bounty | the price line names the bounty it leaves out |
| R-4: history says chipEV for bounty decisions | "+ bounty" |
| R-5: SB plays too wide | note at the decision |
| R-6: bounty note speaks of a fold that is not offered | only with a Fold button |
| R-7: missing sizes not named | notes for a missing small raise and small 4-bet (from 22bb) |
| P-3: `sureFold` at an all-in in a bounty event | skipped there |
| P-4: `covers` ignored the ante | compares stacks after the ante |
| P-5: thin flats | 0.25bb margin outside the BB in every event |

## Test bounds lowered on purpose
The P-1 fix makes the model tighter with bounties. HJ against a UTG+1 open gains 2.8 points (bound 3 → 2; published: 8.8), BTN open gains 6.8 (bound 10 → 5; published min-open: 5.3). The HJ stays below the published figure: B-134.
