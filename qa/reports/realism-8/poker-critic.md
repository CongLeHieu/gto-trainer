# Poker critic: exercise "Stack lệch" (realism round 8)

Engine audit at 1fa0f36. All ranges were solved with the app's own code; "GTOW" = GTO Wizard blog charts, read from the published images.
Scripts: `qa/scripts/poker-uneven-{dist,nodes,bounty,bounty-eq,sb-call,bb}.mts`, `qa/scripts/poker-kosim.py`.

**Verdict.** Freezeout and ICM: the all-in parts are right and worth shipping; flats from the blinds are off in two places (P-3, P-4).
PKO / KO: do not ship until P-1 is fixed. The bounty is counted at about 2.6 times its value, so about a third of the dealt PKO calls are graded the wrong way in mid stage.

## Findings

### P-1 (critical): a bounty is worth 2-3 times too many bb
- Reproduce: `npx vite-node qa/scripts/poker-uneven-bounty.mts chipEV mid 40` (also `icm bubble 16`, `icm finalTable 16`).
- Cause: `bbPerBuyIn` (chipEV) and `1 / poolBuyIns` (ICM) price a chip by the non-bounty prize pool only. A chip also wins future bounties, so it is worth more and the bounty is worth fewer chips. `TOHEAD_FACTOR` 0.5 then adds half again.

| First hand, 50% PKO, 1x bounty | In starting stacks | Equity needed, all-in vs equal stack |
|---|---|---|
| App | 0.75 | 36.4% |
| GTOW "Theory of Bounty Tournaments, part 3" (instant bounty / entry fee) | 0.25 | 44.4% |
| Our simulation (64 players, 60,000 runs, future bounties and own head counted) | 0.24 | 44.7% |

- GTOW's worked example (UTG shoves 13bb, BB covers, 70% of 200 left, average 50bb): bounty 9.55bb, 32.4% needed, and their solver calls from about 33%. The app's formula gives 26bb there, so 22%.
- Effect on graded questions where the hero covers ("right" = cash half x value of a bb including its share of the bounties left):

| Stage | 1x bounty: app / right | Dealt combos whose answer flips | Of these, wrong by more than 0.5bb |
|---|---|---|---|
| Mid, chipEV | 11.3 / 4.4bb | 32% | 79% |
| Bubble, ICM | 3.3 / 1.6bb (one table) | 26% | 46% |
| Final table, ICM | about 1.75 times too much | 13% | 6% |

- Example: HJ shoves 15bb with a 1.5x bounty, BTN has 38.5bb. Chips 10%, app 83%, right 30%. The app teaches K4s and Q2s as calls.
- At 11 of 19 mid nodes the app plays over 97% of hands (5 with the right value), so the exercise drops those questions for the wrong reason.
- Fix: bb per buy-in = chips in play / (prize pool left + bounty pool left). In ICM: bb value = ICM value + bounty pool left / chips in play. Count the cash half only (`TOHEAD_FACTOR` 0). Bounty pool left is about `share x sqrt(field x players left)` buy-ins for a PKO, `share x players left` for a KO.
- `bountyPayoff` is shared, so the push/fold drill, Study, the run and the "bounty 1x = ...bb" labels have the same error. Regression test: the GTOW example must give 9.5bb +/- 0.5.
- The note "at 1x = 11bb it opens every hand on the BTN" (TRAINER 6.3) rests on this value. Re-test the solver's own bounty model after the fix.

### P-2 (major): a hero whose own bounty is in play is told nothing
- The note and the soft grade exist only when the hero covers somebody (`bountyOpen`). A covered short stack re-shoving gets a pure chip answer with no warning.
- Why: callers who cover him call much wider. GTOW (75% left): UTG+1 calls a 12bb BB jam with 88% of his opens in the PKO, 57% in the classic. The jam keeps pairs and Ax and loses fold equity.
- Our push/fold equilibrium at a right-sized 4.4bb bounty, CO 12bb: shove 31.8% to 29.2%, BB call 24% to 39%.
- Likewise, facing the all-in of somebody who covers the hero, the villain's range is wider than the chip range shown.
- Fix: a note in both cases ("Bounty của bạn làm đối thủ call rộng hơn: shove bớt tay bluff"). Cap the loss at Inaccuracy for a fold instead of a marginal shove.

### P-3 (major): the SB calls a small open about twice as wide as it should in chipEV
- Reproduce: `npx vite-node qa/scripts/poker-uneven-sb-call.mts`. SB 11bb against a CO open, close to GTOW's stacks (they open 2.1bb, we open 2bb).

| | All-in | Call | Fold |
|---|---|---|---|
| App | 18.6% | 30.7% | 50.7% |
| GTOW | 20.3% | 15.1% | 64.6% |

- The app calls K2o-K8o, Q7o-Q9o, J8o, J9o, T9o, Q2s-Q4s, J4s-J6s and T6s: 184 combos GTOW folds. Folding costs 0.10-0.22bb for 84 of them, so a correct fold is not "best".
- It is not only CO: SB 12bb calls 31% against UTG (K6o, A2o, Q2s), SB 30bb calls 29% against UTG.
- In ICM the calls disappear (bubble 0%), which matches GTOW.
- Fix: lower the out-of-position realization of SB flats with a deep BB behind. Until then, do not deal offsuit SB hands whose best answer is a call by less than 0.25bb, or accept a fold there.

### P-4 (major): the BB over-folds at 14bb against a CO open
- Reproduce: `npx vite-node qa/scripts/poker-uneven-bb.mts` (GTOW's stacks: CO 36, BTN 10, SB 17.5, BB 14).
- App: all-in 21.8%, call 39.7%, fold 38.5%. GTOW: 20.0% (incl. 0.3% small 3-bet), 58.6%, 21.5%.
- The app folds K2o-K4o, Q2o-Q4o, 86o, 76o, 75o, 65o, 54o, 43s, 32s. Of the hands I checked it folds 204 combos GTOW calls, and for 92 the call is charged 0.13-0.47bb (65o, 54o, 43o, 32s). Over 0.3bb is a Mistake for a standard defend.
- Fix: in the BB at 15bb or less against a 2bb open, accept a call within 0.5bb as right, or raise the realization of these hands at low SPR.

### P-5 (major): with a bounty open, folding is never the answer
- Reproduce: last line of `poker-uneven-sb-call.mts`. By kind, a bounty is open in 612 of 764 opens, 727 of 970 answers to an open, 137 of 159 answers to a 3-bet.
- No hand that chips fold is dealt there. The player can learn "the note is shown, so do not fold", which is the main PKO leak (72o UTG is still a fold).
- Fix: deal also the clear folds (chips lose more than about 0.5bb against the best other option) and grade them. Leave out only the band a bounty can turn. Re-set the band after P-1.

### P-6 (minor): few of the questions the exercise was built for
- Re-shove spots with the hero at 10-14bb are 98 of 3,000 questions (3.3%). `docs/TRAINER.md` 6.3 presents them as covered.
- Fix: weight `vsRaise` nodes with a hero at 14bb or less three times.

### P-7 (minor): with ICM only CO, BTN and SB opens are asked, and the screen does not say so
- `unevenUnits(…, late)` starts at seat n - 4: 8-max has no UTG, UTG+1, LJ or HJ opener. I found no text about it in `PreflopDrill.tsx`.
- Early opens with short stacks behind are a main bubble and final-table lesson.
- Fix: say it beside the start button; later solve HJ and LJ too.

### P-8 (minor): the stack draw has few short stacks and ignores the stage
- Measured: median 26bb, 5th / 95th percentile 10.5 / 63.5bb, only 4-5% of seats under 10bb. Mid and final table draw the same tables; an early stage (80bb average) is silently cut to 30bb.
- My judgement, not a measured reference: late tables usually have about one stack under 10bb. Here it is one table in three.
- Fix: spread 0.65-0.7 near the bubble and later; say that the average is kept in 18-30bb.

## Checked and fine
- **Re-shove width by opener** (SB 12bb): UTG 11.7%, LJ 15.1%, CO 19.8%, BTN 26.5%. Right order and size; the CO case is within 2 points of GTOW.
- **BTN 15bb against UTG**: all-in 10.2%, call 7.1%. GTOW: 8.5% and 6.6% against an early open.
- **Short stacks behind an open**: BTN 30bb opens 47% with even blinds, 40% with an 11bb BB (29% small, 11% all-in). BTN 13bb: 12.9% small, 28.6% all-in (GTOW even 13bb: 13.1% and 25%).
- **Calls of a short shove with players behind**: CO shoves 8bb: BTN 16%, SB 24%, BB 39%. At 12bb: 12%, 18%, 28%. Going over the top with the vulnerable hands and flatting AA is sound.
- **ICM**: SB 12bb re-shoves 26.5% in chips, 17.6% on the bubble, 21.5% at the final table, and never flats. Right direction.
- **The rule "equity x bounty on top of the call"** is sound once the value is right: at 12bb and 4.4bb the equilibrium shove range moves by 2-4 points only. At the app's 11.3bb it jumps to 60%, so the chip-range assumption fails there.
- **Ties**: equity counts a tie as half, which matches a split bounty.
- **Players behind**: with 3 players behind who each come in about 5%, the bounty is overstated by roughly 0.1bb at a 4.4bb bounty (estimate, not solved). Not worth modelling.
- **Softened grade for bolder answers**: the right idea; keep it.

## Not checked
- Squeezes, limps and 3-bet pots at uneven stacks against published charts, the KO event's graded answers, and the screen itself.

## Ideas
- After a PKO call, show both prices: "không bounty cần 44%, có bounty cần 32%". That is the number players use at the table.
- A "who covers whom" mark on each seat.
- Ask the same hand twice, covering and covered.
