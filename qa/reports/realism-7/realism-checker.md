# Realism 7: "Gặp shove và call" (2027-01-01, commit 53871f8)

Played on screen: 32 hands (mid 5, nearBubble 5, bubble 5 phone, ftBubble 4 phone, finalTable 5, PKO mid 4 phone, satellite bubble 4). No console errors.
Scripts: `qa/scripts/realism7-overcall.mts <stage> <event> <hands> <seed> [d]` (deals with the app's own functions, values again with own evaluator, side pots, ICM, dealing), `qa/scripts/realism7-canon.mts`.

## Options
| Decision | Real table | App | Verdict |
|---|---|---|---|
| Shove + call, hero has the bet or less | fold, call (all-in for less) | fold, call | ok |
| Shove + call, hero covers, chips behind | fold, call, min-raise or any size, all-in | fold, call, all-in (not graded, said beside the buttons) | smaller re-raise **missing and not said** (R-3) |
| Side pot after a call | bets on flop, turn, river | checked down, said beside the buttons | ok as a stated limit; the call is still graded |
| PKO | bounty is part of the price | graded without bounty, said only after the answer and in the side panel | **misleading** (R-2) |
| Satellite bubble | almost nobody calls a shove | deals callers from a range of about 0% | **impossible / misleading** (R-1) |
| Order of play, blinds, bb ante, all-in from the blind, price, winnable pot, side pots, split, two busts | - | as at the table in all hands read | ok |

## Blocking
**R-1 critical. Satellite bubble: hands that do not happen, graded against solver noise.** On screen: "UTG shove 30bb, LJ call", graded "Sai nặng", 3.70bb (5.86 buy-in), under "UTG all-in với khoảng 1% số tay, LJ call với khoảng 0%"; they show 86s and 75o. Another: LJ shoves 11.6bb, CO calls with A3o ("0%").
Script `bubble satellite 30 4`: 27 hands, caller's range 0.1-2.7% (23 of 27 have shove < 2% or call < 1%), call right in **0 of 27** (16 were meant to be calls). Always folding scores 100%; the docs promise about half calls where the table has them. AA is "fold" by 0.1-0.2bb.
No such thin range in the other stages sampled (freezeout mid, bubble, final table; satellite mid). Smallest fix: refuse a deal when the shover's or first caller's range is under about 2% (the thinnest sound caller seen was 3.1%), and do not offer the bubble stage for satellites if no table is left.

**R-2 major. PKO: graded without the bounty.** A fold verdict can be wrong in the real game, and nothing beside the buttons says so before the answer. Seed `mid pko 30 3 d`, K7o in BB behind HJ + BTN: app -0.23 (own -0.31, graded fold); 0.66 knockouts per call, so +1.33bb with 2.5bb per knockout. 2.5bb is my estimate of only the cash half (half the field left, 10bb average, half the buy-in in bounties); the ranges were not solved again. It flips 1 of the 8 clear folds I recomputed. Fix: say it beside the buttons, and do not grade a fold verdict when the hero covers someone in the pot.

## Major
**R-3. Smaller re-raise missing, not said.** Mid: UTG+1 shoves 6.3bb, LJ calls, hero 25.2bb: call, all-in 25.2bb or fold. A raise to about 11.6bb is legal. Fix: add to the all-in note that other sizes are not offered.

**R-4. "Ngoài đời ở chỗ này bạn fold gần hết" is false for the mid stage.** With the hand dealt at random, call wins in 45 of 124 deals at mid (36%), 6 of 54 at the final table, 1 of 40 on the bubble. Fix: limit the sentence to bubble and final table. The intro "Bạn phải thắng cả hai" also ignores side pots and the better price.

**R-5. The lesson is rarely tested.** Answering as if there were only one shove scores 84% (mid, 80 hands), 88% (bubble, 40), 83% (final table, 40). Hands that call one shove but fold here are only 13 of 80, 5 of 40, 7 of 40. A hand that folds against one shove never became a call (0 of 55). Fix: draw the fold answers mostly from hands that call one shove alone.

## Minor
- **R-6** Two numbers for one loss: AA folded, nearBubble, UTG 5.4bb + HJ: "EV mất 3.95bb" and "call lời khoảng 4.2bb". The loss is capped at the hero's stack (`scoreOvercall`), but here the gain is larger.
- **R-7** Shoves over 15bb in 7 of 32 hands (LJ 17.9bb with 23%, UTG 20.1bb with 37%); behind the LJ sat a 30bb stack. Most players raise small there. The depth rule compares only hero and shover. Fix: say the shover is a push/fold model, or limit the shover's depth against the whole table.
- **R-8** The question never says "Bạn ở BB"; only the seat is marked.

## EV check
50 graded spots recomputed at 20,000 deals: same sign in 49; the other is a tie (97s -0.07 / +0.01). Largest gap 0.30bb (KTs 0.56 / 0.26, standard errors 0.13 and 0.10), the rest within 0.20bb. Shared with the app: the solver's ranges and the rule for players behind.

| Spot | App | Own |
|---|---|---|
| mid T9s HJ | 1.33 | 1.24 |
| mid KTo SB | 0.63 | 0.64 |
| mid 55 BB | 1.30 | 1.11 |
| mid A5o BTN | -0.56 | -0.53 |
| FT QQ BTN | 5.46 | 5.26 |
| FT TT SB (16% / 5%) | -1.21 | -1.40 |
| FT KQo BB (27% / 7%) | -1.93 | -1.91 |
| FT 88 BTN | -3.60 | -3.50 |
| FT AKo BB | 0.56 | 0.56 |
| FT AQs CO | 0.22 | 0.23 |
| FT K6s BB | -4.98 | -5.12 |

Advice, 10bb each, 8-max (EV of call in bb):
| | TT | 99 | AQs | AJs | KQs | AKo |
|---|---|---|---|---|---|---|
| chips, UTG 17% + HJ 10%, hero BTN | 2.3 | 1.4 | 1.6 | -0.3 | -0.2 | 1.6 |
| chips, CO 34% + BTN 23%, hero BB | 5.4 | 4.3 | 3.7 | 3.1 | 2.0 | 4.1 |
| final table, UTG 18% + HJ 3%, hero BTN | -2.6 | -2.7 | -2.8 | -3.3 | -3.1 | -2.3 |

This fits the usual teaching as I know it (pairs and AK/AQs on chips, AJs/KQs marginal behind early seats, near AA/KK only at a final table). I looked up no chart. Ranges are plausible except R-1 and R-7.

## Share and tells
Call is best in 42 of 80 (mid), 19 of 40 (bubble), 19 of 40 (final table), 14 of 30 (satellite mid), 0 of 27 (satellite bubble). All-in button offered or not: 31 of 56 against 63 of 134 calls, no tell. Seat and price: no strong tell. The only giveaway is R-5.

## Not checked
Own EV where players sit at other tables (nearBubble, bubble, ftBubble, satellite: field ICM), spots with two callers or a blind all-in on its post, EV of the all-in over the top, antes other than bb ante, other table sizes, KO and re-entry. Hands on screen are random; the script seeds are fixed.
