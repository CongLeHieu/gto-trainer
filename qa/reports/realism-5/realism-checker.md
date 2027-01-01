# Realism round 5: realism-checker

Branch `claude/project-thread-i4who4` (e9d80b7), build in `dist/`, 2026-12-31.

**Played on screen:** 16 resteal hands on desktop, 4 on a phone profile; 4 imported hands (6-max, 8-max, 3-handed, own stacks; 5 decisions) with "Các lựa chọn" and the Study link.
**By script:** every dealt hand of every node at 20-60bb on the 8-max grid (`qa/scripts/rc6-sweep.mts`), every resteal hand (`rc6-resteal.mts`, `rc6-pool.mts`), 115 tournament starts (`rc6-bubble.mts`; the hero always folds), folds to a shove (`rc6-jamcall.mts`, `rc6-price.mts`).

## Options at a real table against the app

| Decision | Real table | App | Verdict |
|---|---|---|---|
| Resteal, 15-25bb, one open | fold, call, any 3-bet size, all-in | fold, call, one 3-bet size, all-in; blinds at 15bb have no small 3-bet, said beside the buttons | OK |
| Facing a squeeze shove (import) | fold, call | same, graded with the price | options OK, grades R-2 |
| Facing a small squeeze | fold, call, 4-bet, all-in | call, fold, all-in in the nodes I read | options OK, grades R-5 |
| BB over an open and a call | fold, call, squeeze, all-in | same | options OK, grades R-4 |
| Bubble hand | hand for hand, one table does not set off the others | other tables lose up to 11 more in the same hand | R-1 |

Pot (4.5bb), prices (31 %, 25 %, 18 %), BB stack after the ante and seat order were right in all 20 resteal hands.

## Findings

### R-1 (major) The bubble still bursts by 5-12 players in one hand
- **Steps:** Chơi cả giải, Bubble, field 1,000, 10bb. `npx vite-node qa/scripts/rc6-bubble.mts bubble 40 1000 10`.

| Start | Runs | Mean hands to the money | Ends on hand 1 | Last hand takes out 5 or more |
|---|---|---|---|---|
| Bubble, 1,000 players, 10bb | 40 | 2.0 | 17 | 18 |
| Bubble, 1,000 players, 20bb | 30 | 2.6 | 9 | 5 |
| Bubble, 200 players, 10bb | 30 | 2.7 | 10 | 0 |
| Gần bubble, 1,000 players, 20bb | 15 | 13 (5-27) | 0 | 1 |

- **Cause:** `finishHand` computes the field's rate from `left` after the busts at the hero's table. One bust there makes 150 left, `fieldBustRate` sees nobody to go and returns the full rate for the same hand: 151 becomes 141. In 19 of 40 runs the hero's own table ended the bubble.
- **Right:** in hand-for-hand play all tables finish the same hand under bubble pressure. One or two go, not ten.
- **Fix:** use `plan.left` (before the hand) for the rate. The start is 1 place off the money, so 2-3 hands will stay normal; start 3-5 places off if the exercise should last longer.
- P-5 is partly closed: before, every start ended on hand 1. "Gần bubble" is now good.

### R-2 (major) Folding any hand but TT+ / AK to a squeeze shove at 25-30bb is "Hơi lệch", whoever shoves
- **Steps:** drill or import, 25bb. BTN opens, SB calls, BB shoves, hero folds AQs: model loss 9.5bb, shown 0.29bb. 99: 9.0bb, AJs: 8.1bb.
- **Contradiction 1:** the same shove without the SB's call is "Sai nặng" (AQs 8.5bb, 99 9.6bb), although the pot is smaller there.
- **Contradiction 2:** import, HJ open, hero BTN calls AJs, SB shoves. 20bb: "Sai nặng" 4.86bb. 24bb: "Hơi lệch" 0.29bb.
- **Check at 25bb (43 % needed):**

| BB shoves | AQs | 99 | AQo | AJs |
|---|---|---|---|---|
| TT+, AQs+, AKo | -3.7bb | -5.2bb | -5.9bb | -5.6bb |
| 88+, AJs+, KQs, AQo+ | -0.1bb | -0.3bb | -1.7bb | -3.4bb |
| 66+, ATs+, A5s-A4s, KTs+, QTs+, AJo+, KQo | +5.2bb | +4.2bb | +3.8bb | +1.9bb |

- **Right:** the rule is fair for an early open (P-2). Against a late open and a blind's call people shove wide, and AQs and 99 are calls.
- **Fix:** limit the rule to openers up to the HJ, or add AQs and 99 to `SQUEEZE_CALLS` when the opener is CO or BTN. Let the relief fade in from 20bb instead of starting at 24bb.

### R-3 (medium) `bestDeep`: 30bb all-ins with weak aces and connectors are now "tốt nhất"
- With the 10 % rule 980 dealt hand-and-seat pairs at 25-30bb now name the all-in, though a smaller play is within 0.1bb (0.2bb at 30bb). Most are fine (pairs, AK, AQ).
- **Looks wrong to a coach:**
  - SB first in, 30bb: open-shove A8o, A7o, A6o, A5o, A4o, A2o, A3s, A2s. A8o: all-in 1.53, raise 1.53, limp 1.52.
  - BB against BTN, 30bb: A5o, A4o and 76o all-in (76o 0.22 against call 0.21).
  - BB over an open and a call, 30bb: 33, 44, J9s, T9s, Q9s all-in.
- The other plays still count as "Ổn", so only the lesson is wrong, not the grade.
- **Fix:** apply the 10 % rule only to pairs, AK, AQ and AJ, which covers P-8 (77 in the SB). For the other hands keep the smaller play as best, as before.

### R-4 (medium) One hundredth of a bb separates "Ổn" from "Sai" for the same squeeze
- BB over an open and a call, squeezing small:

| Spot | Hand | Trails call by | Grade |
|---|---|---|---|
| 25bb, UTG open, CO call | AJs | 0.79bb | Ổn |
| 30bb, UTG+1 open, CO call | AJs | 0.81bb | Sai |
| 40bb, UTG+1 open, LJ call | AQs | 0.77bb | Ổn |
| 40bb, UTG open, UTG+1 call | AQs | 0.85bb | Sai |
| 60bb, UTG open, UTG+1 call | TT / JJ | 2.11 / 1.20bb | Sai nặng |

- **Right:** AQs and JJ are normal squeezes. The large gaps come from callers who slow-play aces (P-4).
- **Fix:** past 0.8bb make these hands an Inaccuracy at most while the raise beats a fold.
- Over a single open the rule holds: no JJ, TT, AQs, AJs or KQs 3-bet is below "Ổn" at any seat from 25 to 60bb. I found no bad play there that is now free. The thinnest is KQs UTG+1 against UTG at 40bb (raise +0.08, call +0.83): loose, but played.

### R-5 (low) The relief for calling a small squeeze also covers calls it was not meant for
- **Steps:** 20bb, LJ opens, HJ calls, CO squeezes, hero calls K8s (-0.58bb), T8s, 76s or ATo: "Hơi lệch". At 25bb the same for JTs, 55-88, KTs.
- The reason (callers slow-play aces) was measured at 40bb with an early caller. It also applies when the caller is the BTN or SB, where P-4 found no problem.
- **Fix:** from 40bb, and only with a caller up to the HJ.

### R-6 (low) Resteal exercise: most opens come from early seats
- Openers dealt (20,000 draws): UTG to LJ 55 %, HJ 18 %, CO 13 %, BTN 9 %, SB 5 %. Stacks: 15bb 42 %, 20bb 33 %, 25bb 25 %. On screen 19 of 20 hands were against UTG to HJ.
- **Right:** a resteal is mainly a re-shove over a late open. This is where the ranges are wide and where the mistakes happen.
- **Fix:** weight the draw by how often the seat opens, so that CO, BTN and SB are at least half.
- Otherwise the exercise is sound: options, prompt and stacks are right, half the hands are all-ins, and I would reject none of the 20 graded answers. All-ins with strong hands are never worse than "Hơi lệch".

### R-7 (low, to confirm on a real phone) The Study link may show another hand
- Phone profile, "Mở range trong Tra cứu": 3 of the 4 openings for AQs showed JJ in the detail, both openings for A5s were right. Desktop was right all 4 times. The finger lands where the new grid appears, so the emulator's hover may be the cause.
- **Fix:** ignore hover from touch for the first moment after the link opens.

## Imports, what was right
- A call of an all-in the solution never reaches is graded with its price and says so; Study shows the same number (AQs +6.70bb).
- "Các lựa chọn" matches Study's table. 3-handed opens the right seats (BB against BTN). Own stacks say why there is no link.

## Not checked
ICM and PKO grades, resteal in ICM mode, the bubble through the screen (script on the same functions), GGPoker files, 6-max and 9-max grids by sweep. "Right" for ranges is my judgement plus the equity table; no commercial solver was available.
