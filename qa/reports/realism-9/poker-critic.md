# Poker critic, realism-9: grading of the last call (R-3b) and villains after the hero's fold (R-3c)

Branch `claude/project-thread-i4who4` at 08653a5. Verdict: the ICM price and the equity are right heads-up. Fix P-1 and P-2 before shipping, P-3 and P-4 if possible.

## Checked and right
- **ICM price, one rival.** Same as an independent Malmuth-Harville (payouts 50/30/20, `qa/scripts/poker-icm-call.mts`):

| Spot (chip price 36.6 %) | App | Independent | Bubble factor | Risk premium |
|---|---|---|---|---|
| 4 left, 3 paid, even 20bb, call 15 | 53.3 % | 53.3 % | 1.98 | 16.7 |
| Same, a 4bb stack at the table | 62.6 % | 62.6 % | 2.90 | 26.0 |
| Hero covers | 42.5 % | 42.5 % | 1.28 | 5.9 |

- **Equity from the chip losses.** EV(call) - EV(fold) = equity x (pot + call) - call, so (more + call) / (pot + call) is right when no betting follows. Excess chips and the hero's all-in for less are handled.
- **12 points, one rival, guessed ranges.** Simulated river, 720 hands, 60 % bet: of the hands the villains' own rule would call with, calling is marked wrong in 1 of 475.
- **Raises and slow plays.** A right call is left ungraded where a raise may be better. Bets and raises are never graded here.
- **fromGrid.** By reading only: seat shift, effective stack, all-in size and the exclusion near the money are right. No finding; frequencies were not compared.

## Findings

### P-1 (critical) Near the money, guessed ranges are graded as if they were solved
`headsUp`: `none = icm ? NEAR_MONEY : guessed ? GUESSED : undefined`, then `sure: none !== GUESSED`. Near the money `sure` is always true, so the 12-point rule, the cap at "mistake" and the words "theo range ước lượng" are all skipped.
- Measured, same hand and same actions (J9 on 8c5hQd9c9h, hero limp-called, so both ranges are guesses; `qa/scripts/poker-guessed-icm.mts`). Mid: "Theo range ước lượng bạn có 63% equity". Bubble: "Bạn có 63% equity".
- `qa/scripts/table-price.mts`, avg 20, hand #1 (Th3h turn call, 8 % equity): mid "mistake", bubble "blunder". Folding J9 above on the bubble: "blunder", -7.26bb.
- **Fix:** `sure: !guessed[hero] && !guessed[villain]`, independent of `icm`. Regression test: a limped pot on the bubble says "theo range ước lượng", is never "blunder", and is not graded inside 12 points.

### P-2 (major) Near the money, every bluff-catcher call is marked wrong
The equity is against a villain who bets by chips. On chips a bluff-catcher has exactly the chip price, so once the risk premium passes 4 points the call is always graded down. With ICM for both players the bettor bluffs more and the hero still calls about half the time. River toy game, nuts or bluff, 4 left, 3 paid (`qa/scripts/poker-last-call-rules.mts`):

| Spot | Chip / ICM price | Call graded | Calls in ICM equilibrium |
|---|---|---|---|
| Even 20bb, jam 10 into 21 | 24 / 40 % | mistake (16 % pot) | 53 % |
| Even 30bb, bet 8 into 13 | 28 / 33 % | inaccuracy (5 %) | 57 % |
| Bettor covers, jam 10 into 21 | 24 / 43 % | blunder (21 %) | 63 % |
| Hero covers, jam 10 into 21 | 24 / 29 % | correct (3 %) | 50 % |

Folding is best against this bot, but the lesson "never bluff-catch near the money" is wrong as theory.
- **Fix:** for a call, when equity is between the chip price - 4 points and the ICM price, give no grade (or at most "inaccuracy") and say: "Đối thủ ở đây bet theo chip. Theo ICM cả hai bên, tay này có lúc call." Below the chip price - 4, grade as now. Folds that are wrong at the ICM price can stay graded.

### P-3 (major) Two rivals near the money: the price is off by 5 to 8 points, either way
`callPrice` splits the pot between the rivals when the hero does not win. In reality one wins and an all-in loser busts.

| Spot, two rivals (chip price 24.6 %) | App | One rival wins |
|---|---|---|
| Both all-in, 5 left, 3 paid | 38.5 % | 45.3 % |
| Both all-in, 4 left, 3 paid | 45.3 % | 53.0 % |
| Same, hero covers | 36.3 % | 28.3 % |
| One of them all-in | 44.4 % | 49.7 % |

This uses up to two thirds of the 12-point margin. On chips there is no error.
- **Fix:** average `util` over each rival winning the whole pot (equal weights are enough), for fold and for lose.

### P-4 (major) Against two rivals the rule never bluffs the river, and the hero is graded by it
`postRule` with `others` > 1 and no draw left bets only value. Simulated, 3 in the pot, 60 % bet, the other folds (708 hands): calling is marked wrong for 65 % of all hands, and for 26 % (86 of 328) of the hands the villains' own rule would call with. Few multiway bluffs is realistic; none at all is an assumption, and the 12 points do not cover it.
- **Fix:** do not grade a river call as wrong when the bettor bet into two or more, unless the hand loses to nearly everything (for example equity under 5 % and it beats no missed draw). Or give the rule a few multiway river bluffs (about 10 to 15 % of bets) and grade after that.

### P-5 (minor) "Gần tiền càng nên fold" is too absolute before the last call
Right for the chips at risk. But a hero who covers can win more later, because the rival is under more pressure; streets solved on chips do not show that. Not measured.
- **Fix:** when the hero covers the villain, grade only calls that lose 8 % of the pot or more, and write "thường càng nên fold".

### P-6 (minor) `table-price.mts` fails with its own defaults
Average 25 is not in `RUN_AVG_BB`: "Stack trung bình không hợp lệ". **Fix:** default 20 or 30.

## Limits of this audit
Live samples were small: about 40 hands in two modes, few last calls. P-2 is a toy game, P-4 a simulation of the rule with a simplified line (flop bet, turn checked, river bet), not app hands.

## Ideas
- Show chip price, ICM price and risk premium together: "chip cần 24%, ICM cần 40% (+16)". That is the number a student should learn to estimate.
- An exercise on river bluff-catching by stack (covering, covered, even) near the money.
