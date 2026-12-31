# Realism check: Giải tay đôi (heads-up knockout)

**Verdict: do not ship yet.** Rules, options, pots and chips are right. The softer preflop grades miss two everyday decisions (R-1, R-2) and pass some trash shoves as right (R-3). All fixes are in `src/lib/play/fairGrade.ts` and texts; no new flop solves needed.

Preview http://localhost:4178. Grades: `qa/scripts/rc-mini-grades.mts`, `rc-mini-loss.mts` (the app's own `fairPreflop`, GTO bot), stacks 38, 30, 25, 20, 17, 14bb. Shares are combo-weighted over all 1,326 combos.

## Options at a real table against the app
| Decision | Real table | App | Verdict |
|---|---|---|---|
| SB first in, 12.5bb and deeper | fold, limp, raise any size, all-in | all four, raise 2.2bb; "only these sizes" beside the buttons | ok; grade R-4 |
| SB first in, under 12.5bb | the same | fold, all-in; missing limp and small raise said beside the buttons, except at 2bb behind or less | ok; R-5 |
| BB against a raise | fold, call, 3-bet, all-in | all; at the short stacks seen (13bb) the small 3-bet is missing and said | ok; grade R-1 |
| SB against a 3-bet | fold, call, 4-bet, all-in | small 4-bet missing, said | ok; grade R-2 |
| BB against a limp | check, raise, all-in | all (from the engine, seen on screen only as the bot's options); raise not graded | ok; grade R-3 |
| SB against a raise over his limp | fold, call, re-raise, all-in | small re-raise missing, said | ok |
| Facing an all-in | fold, call | both, price right | ok |
| Flop | check, bet or raise any size, all-in | solved sizes and own size (minimum raise right); own size not graded, said | ok |
| Turn, river | the same | the same | ok |
| BB all-in from blind and ante | nothing to decide | cards run out, not graded, explained | ok |
| Order, button, blinds, ante | SB has the button, first preflop, last after the flop; BB pays the ante | the same, button moves every hand | ok |

## Played by hand
Hands 4-6 and 8-10 were started from a stored state with chosen chips and blinds.

| # | Screen | Hand | Checked |
|---|---|---|---|
| 1 | desktop | 40bb BB 82s: call, check, check, fold to a pot bet | -3.2bb = 160 chips, right |
| 2 | desktop | 37bb SB T7o: limp, call a raise, minimum raise the flop to 5.2bb, call the shove | pots 5.5 / 10.6 / 46.5 / 74.6 right; minimum 5.2 right; bot keeps 5.4bb; out in 3rd-4th place |
| 3 | desktop | 40bb BB A6s: 3-bet, bot folds | uncalled 6.8bb back, +2.2bb right |
| 4 | desktop | 9.4bb SB 76o: fold | -0.5bb right; "Hơi lệch" by 0.13bb, fair |
| 5 | desktop | 13bb BB Q9s: call, turn all-in with the straight | +2.2bb right; the preflop call graded "Hơi lệch" (R-1), flop not graded |
| 6 | desktop | 40bb SB TT: raise, call a 3-bet, bet, call the shove | pots 19 / 55.3 / 79 right; keeps 1bb; the call graded "Hơi lệch" (R-2), flop not graded |
| 7 | phone | 20bb BB Q5o: call, check, bet the turn, called | pots 5.4 / 10.8 right; left at the river |
| 8 | phone | 14bb SB AJo: raise, bot folds | +2.0bb right |
| 9 | phone | 1.3bb SB J7s: all-in, called | -1.3bb, 2nd place right |
| 10 | phone | 0.75bb BB: forced all-in | pot 1.5bb, loss right |

No automatic action while the player had a choice.

## Findings
### R-1 (major) Under 20bb a normal BB call of an open is graded "Hơi lệch"
The softening stops at `DEEP_JAM_BB` = 20. At 19bb and below, calling with KTs, QJs, JTs, T9s, K9o, 55 or AJo is "Hơi lệch, mất 0.29bb" at most. Calls graded wrong: 11% of all hands at 20bb, **48% at 17bb, 54% at 14bb**. On screen: hand 5, Q9s at 13bb. The help text says calling an open "thường vẫn được tính là đúng", with no lower limit. The flop after such a call is not graded either. 12.5-20bb is a long part of every match.
Fix: use the BB call rule at every stack with a small raise (12.5bb up), still only where the call beats folding and not for `RERAISE`.

### R-2 (major) SB calling a 3-bet is graded "Hơi lệch" with the hands that call
`vs3bet` is not in the softening list. At 38-40bb TT, 99, AJs, ATs, KQs and AQo may only shove 39bb; at 30bb QQ, JJ, AQs, KQs and QJs as well. Calls graded wrong: 59% of all hands at 38bb, 71% at 30bb, 99% at 25bb (these shares include hands that should fold). On screen: hand 6, TT.
Fix: add `vs3bet` where the model's best is all-in and the call beats folding, from 25bb or so; `JAM_NOTE` already fits.

### R-3 (major) Trash all-ins over a limp are graded right
BB against a limp: shoving 38bb with T5o, 95o, J4o or J8o is "Ổn" (model gap 0.02-0.06bb). An all-in is right with 57% of hands at 38bb, 69% at 30bb, 77% at 25bb, 90% at 20bb, 94% at 17bb (72o included). The app does not grade the raise over a limp because the numbers are no measure, but it trusts them for the all-in. That the model jams a lot is known; that the player is told a 38bb shove with T5o is fine is not.
Fix: no grade for the all-in at `vsLimp` either, from 20bb up at least, and say so beside the buttons ("Raise và all-in ở đây không được chấm").
Same cause, milder: against an open at 38bb a 3-bet with 72o is right, with 87s or K5s "Sai" (-0.44, -0.33).

### R-4 (minor) SB small raise just outside the 0.3bb limit
At 38bb raising QJs, QTs, JTs is "Hơi lệch" (0.32-0.36bb), while Q2o and 32o are right. At 14bb raising KK is "Hơi lệch" (0.30bb).
Fix: `LIMP_OR_RAISE_BB` 0.4.

### R-5 (minor) No word about the missing limp at 2bb behind or less
SB with 1.3-2.5bb gets fold or all-in without the note (`PlayTable.tsx`: `v.stack.hero > 2`). A limp is possible there.
Fix: show the note from 0.5bb behind.

### R-6 (minor) First hand on a 1280x800 screen
After "Bắt đầu giải" the buttons are below the edge of the screen (hands 1 and 3); later hands and the phone are fine.
Fix: scroll the buttons into view on the first deal too.

## Fair already
SB first in: limp right with 95-100% of hands, raise eased at 20-30bb. BB call at 20-38bb right except AA-JJ, AK and trash. Checking a limp right except with 99+, AQ, AK. The notes shown in the review match the grades.

## Not checked
Grades against the flawed bots by script (only hands 1 and 2 on screen), postflop grades by script, a BB decision over a limp on screen, tied pots, a full match to the end without a stored state, turbo speed. No independent solver was used: "normal play" is my judgement as a player.
