# B-129 poker audit (poker-critic, 2027-01-01, HEAD 1799e1c)

**Verdict: do not ship as is.** One accounting error (P-1, critical, one line) makes every short all-in beside two deeper callers worth too little to the short player.
It is old code, but until now it only ran under ICM; this diff also sends chip-EV PKO tables through it. Two more findings are major. With P-1 fixed in a scratch copy, the results look sane.

How checked: 9 hand-made tables (4 chip EV; 5 ICM: heads-up, 3 left, two final tables, bubble) with 1x and bigger bounties; 190 tables drawn with `drawUneven` + `pickUneven` + `unevenClasses`
(545 questions, 8-max, field 1000), each solved with today's code and with the P-1 fix; `pko-published.mts` with both. `src` was not edited.
Kept scripts: `qa/scripts/b129-critic-zero.mts` (oracle for P-1), `qa/scripts/b129-critic-tables.mts` (hand-made tables, `hands=AA,KQo` prints EVs).

## Findings

### P-1 critical: an all-in short stack that wins a pot against two deep callers is paid only part of it
`src/lib/preflop.ts` `flop()`, the line `win = win.map((u, w) => mix(u, ai.win[w], both))`.
`mix` gives an outcome weight pot/potAI to "w wins" and the rest to "one of the two deep players wins everything". For a deep w that keeps his mean chips. For the short player who is already
all-in it hands part of a pot he won to the others, and pays out his bounty although he did not bust. Example: 12bb all-in, SPR 0.35, phi 0.86: he keeps about 65 % of the pot he won.

Oracle: on chips, bounties worth 0 must change nothing. They do:

| Table (UTG..BB) | Decision | plain chipEV | bounties of 0, today | bounties of 0, fixed |
| --- | --- | --- | --- | --- |
| 25/25/25/25/50/25/12/25, CO opens | SB 12bb all-in / call | 19.6 / 21.3 % | 13.2 / 29.9 % | 19.6 / 21.3 % |
| same | AA all-in, EV | 8.54 | 6.06 | 8.54 |
| same | BTN 25bb defends | 21.3 % | 31.3 % | 21.3 % |
| CO 12bb, the others 30 | open all-in / raise | 28.1 / 7.1 % | 0 / 32.3 % | 28.1 / 7.1 % |
| same | BB calls the shove | 27.6 % | 13.1 % | 27.6 % |

After the fix all 8 decisions compared are identical to plain chipEV in frequency and AA's EV.

With real bounties (1x = 4.4bb), first table: the SB with 12bb **never** shoves over the open, he flats 46 % including AA, AKo, TT and 66 (AA: call 5.53, all-in 5.10). Fixed: all-in 20.1 %, call 20.5 %, AA all-in 10.77.
The 12bb CO never open-shoves (raise 25.2 %); fixed: all-in 25.9 %.

What the exercise teaches wrongly today (bounties in bb):
- CO 17.5bb facing a 66bb HJ open, stacks 23.5/15/8.5/66/**17.5**/35.5/12/31.5: KQo all-in "Sai nặng" (-0.41 against call 0.62); fixed: 0.32 against 0.33. 99: all-in "Sai"; fixed: best.
- BTN 15.5bb facing a 60.5bb open, 20/11.5/17.5/60.5/55/**15.5**/46.5/41.5: 99 all-in -0.83 and AJo -2.26, "Sai nặng"; fixed: all-in best, 3.48 and 2.03.
- UTG+1 11.5bb facing an 80bb UTG: AQo all-in -0.61 and JJ 1.68 (call 2.89), "Sai nặng"; fixed: best, 1.54 and 4.11.
- ICM, 170 left, BTN 10bb facing a CO open, 55.5/14.5/25/25.5/80/**10**/10/38: AJo all-in -0.85 and A9o -1.87, "Sai nặng"; fixed: best, 1.62 and 0.43. Plain re-shoves.
- UTG+1 27.5bb facing the SB's 12bb shove (bounty 4.1): JTs, QJo, JTo are taught as folds (-0.37 / -1.51 / -1.46); fixed: calls (+1.22 / +0.26 / +0.21).

How often (weighted as the exercise deals):

| Run | questions | best answer changes with the fix | the right answer is graded Sai / Sai nặng today |
| --- | --- | --- | --- |
| PKO chip EV, 500 left (60 tables) | 172 | **15.0 %** | 1.2 % (4 questions with 20-71 % of their hands) |
| PKO ICM, 170 left (50) | 139 | 4.1 % | 0.3 % |
| PKO ICM, 8 left (40) | 114 | 3.7 % | 0.0 % |
| Freezeout ICM, 170 left (40) | 120 | 2.4 % | 0.1 % |

Most changes are close hands, but the wrong ones are the 10-17bb re-shoves this exercise exists for. The last row was wrong before this branch too. Hand review and Study use the same solver.

**Fix:** mix with `both` only when the winner has chips behind; for an all-in winner use `(1 - phi) * u + phi * ai.win[w]`. Regression test: the zero-bounty oracle above.

**Then set the two hand-set factors again**, they were fitted on top of the error. ICM + bounty, `pko-published.mts`:

| | GTO Wizard | today | fixed, 0.5 / 0.2 | fixed, 0.8 / 0.1 |
| --- | --- | --- | --- | --- |
| UTG+1 opens | 21.8 | 22.7 | 22.2 | 23.1 |
| HJ 53bb against him | 19.7 | 17.1 | 15.5 | 15.7 |
| SB against him | 25.9 | 48.4 | **43.2** | 42.7 |
| BB against him | 81.8 | 86.5 | 84.4 | 85.7 |
| HJ opens | 32.8 | 32.6 | 33.3 | 36.2 |

0.5 / 0.2 stays good after the fix, and part of B-134 was this error. I did not rerun the BTN rows of docs/PREFLOP.md.
Two bounds in tests fail after the fix because the bounty effect is smaller: `uneven-stacks.test.ts:91` (HJ gains 2.8 points, the test wants 3; published 8.8) and `b48-study.test.ts:71` (BTN opens 6.8 points more, the test wants 10).
Check those bounds against references, do not just lower them. (`b48-study.test.ts:103` hit my scratch 5 s timeout: not a finding.)

### P-2 major: Study claims the opens match GTO Wizard within about 4 points; the same table shows two that do not
`PreflopStudy.tsx:215`: "để range open khớp các số PKO mà GTO Wizard công bố (lệch tối đa khoảng 4 điểm %)". In `pko-published.mts`:
- SB 19bb: published all-in 61 %, ours **91.9 %** (without bounties 41.4 against 53.6 %).
- BTN 37bb over 19 / 12bb blinds: published min-open 30.1 %, ours **0.1 % min-open and 52 % all-in** (after P-1: 3.3 and 49.1 %). The published jam share is not in the script, so only the small open is comparable.

docs/PREFLOP.md §12 leaves both rows out. **Fix:** add the rows; write "ở các vị trí đầu và giữa", and say that BTN and SB shove far more than published.
For the exercise this is mostly harmless: open-jams at 18bb or more effective were best in 0.7 % of chip-EV questions, ahead of a raise by at most 0.22bb in those I read.

### P-3 major: hand review calls a fold "rõ ràng" from chips alone where the bounty makes it a clear call
`hhAnalysis.ts` `sureFold` accepts a fold that chips put 0.6bb behind, for every later kind, without solving the bounty. Facing an all-in the bounty is worth equity x 4-10bb.
Measured at 30 drawn tables (early openers, own-stack chip solution instead of the grid, P-1 fixed): of the folds it would wave through, **4.5 %** facing a 3-bet all-in and 0.4 % facing an open shove are worth more than 0.3bb as calls. None as opener or facing a raise.
Worst: ATo, LJ 53bb opens, BB 20.5bb shoves, bounty 4.1bb: call is +2.39bb, the review would say the fold is right.
**Fix:** in a bounty event skip the shortcut when the hero faces an all-in of somebody he covers, or add equity x bounty to the limit.

### P-4 minor: "EV ở trên đã cộng bounty" can be false against the big blind by half a bb
`covers` in `preflopDrillRun.ts` and `hhAnalysis.ts` compares stacks before the ante; the solver compares what is left after the BB ante. BB 12.5bb facing a 12bb SB shove: the solver rightly pays no bounty (EV of the top class 9.872 = chips alone),
but the note says about 4.4bb was added and the price line counts it. The reverse, a BB up to 1bb bigger than the hero, hides a bounty that is counted. Not met in 88 sampled all-in calls, so rare.
**Fix:** compare `preflopSizes(game, 0).allIn`.

### P-5 minor: the filter for loose flats only works when the hero covers somebody
`unevenClasses` drops thin flats only when `open > 0`. The flats are just as wide when he covers nobody: SB 13.5bb facing a 45bb UTG+1 open is taught to call K9o (+0.23). About 0.6 % of chip-EV questions deal an offsuit hand like K9o or J9o as a flat outside the BB (0.45 % after P-1).
Part of the accepted B-134. **Fix:** a small fixed margin (0.25bb) for every flat outside the BB, in every event type.

## Checked and fine
- All-in accounting: BB call of a 12bb shove, EV = chips + equity x bounty (14.248 against 14.260; 0.612 against 0.643; the rest is splits). Paid once; side-pot winner gets the right head; `settle` leaves out bounties that `prize` pays. No double payment found.
- Who covers whom in the solver, after antes, is right. Splits pay no bounty.
- Direction (after P-1): a bigger head on the 12bb CO makes the BB call 38 -> 99 -> 100 % (1x / 3x / 6x); a bounty of 17.5bb on an 8bb UTG: UTG+1 calls 72 % instead of 9 %. BTN 40bb opens 51 -> 71 % when the 15bb BB has a 4x head (today's code).
- Final tables: with 3 to 8 left 1x is 0.04-0.15bb before the heads have grown, and ranges move a few points. Heads-up the bounty is 0, as it should be: the winner takes both heads.
- No premium hand (QQ+, AK) was folded in any dealt question, in either version.
- `softBounty` is modest: 2.4 % of chip-EV questions have a fold softened, 0.01 % hide 1bb or more. The notes about the postflop estimate and the cap are honest.

## Limits
My loop copies the dealing code of `preflopDrillRun.ts` instead of driving the app. "Plainly wrong" is measured against the same solver with P-1 fixed, not a commercial one; published figures are those quoted in the repo, I did not reopen the articles.

## Ideas
- Show chips and bounty apart in the answer ("call +1.2bb: chip -0.4, bounty +1.6"): what PKO students need to learn is the discount per bounty.
- A PKO drill of 10-15bb re-shoves with the villain's head switched between 1x and 4x on the same hand.
