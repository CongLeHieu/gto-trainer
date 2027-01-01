# Realism 4, realism-checker

Build on port 4177, branch claude/project-thread-i4who4, 2026-12-31. Screens: Chơi cả giải, Đấu bot, Hôm nay.

**Covered.** 14 tournament turns on screen (`rc4-screen.cjs`, `rc4-header.cjs`), 12 of them graded; each was a stored state put in `gto.tourneyRun`, not a run played by hand from the start. In the engine: 171 turns with someone already in, start average 10bb (`rc4-scan.mts`), plus 43 states where I shortened a blind until it was all-in on its post (`rc4-post.mts`). Bot game: about 120 scripted hands against 4 flawed bots, reasons read in text (`rc4-bot.cjs`).

| Decision | Real table | App | Verdict |
|---|---|---|---|
| Behind a shove and a call | fold, call, all-in over if someone can answer | the same buttons; pot, price and capped pot right in all 13 turns read | **R-2, R-3** |
| Behind a blind all-in on its post | the same; blind can only win the main pot | the same; named in the prompt, main and side pot paid right | **R-1** |
| Villain BB, SB all-in on post, one shove | calls by price and range | calls half of all hands | **R-1, wrong** |
| Chips behind after the call | side pot is played on | checked down; said beside the buttons, but graded | **R-3** |
| Hero busts with another player | bigger starting stack finishes higher | the result does this; the ICM EV does not | **R-2, wrong** |
| Đấu bot, flawed bot | n/a | options fine; some reasons false | **R-4** |
| Header while a hand is in play | n/a | keeps the hand's opponent; unnamed type not leaked | ok, R-6 after the hand |
| Hôm nay, bot hands | n/a | counts right on desktop; line shown and works on phone | ok, R-7 |

## Critical

**R-1. With the SB all-in on its post, the BB calls any shove with half of all hands.**
Screen: seats 18 / 5.3 / 6 / 28 / 3.8 / 9.5 / **0.4** / 19.8bb. UTG shoves 18bb, I fold, the BB calls with **9♣2♠** (`realism-checker/bb-calls-junk.png`; state in `realism-checker/bb50-state.json`, key `state`, for localStorage `gto.tourneyRun`).
Engine: 50 to 52% calls in four setups, in the deepest the call costs 17.3bb on average (983 shoves; called with J3o, 92o, T5o).
Cause: the SB is a forced caller, so the one-caller solution never reaches the BB's node and `call[opener][BB]` stays at its starting value, 0.50 for every hand. `villainIn` does not count blinds on post as callers, so it uses that 0.5 directly; behind a caller at a cheap price it does too. `overcallEv` uses the same numbers for villains behind the hero.
The bug is older than this change, but these turns are now graded. An SB all-in on its post came up once in the 171 natural turns (`ftBubble` seed 301 hand 34, not graded).
Fix: when a forced seat sits between shover and villain, take the villain's range from a solve without that seat, or from the BB's range against the same shove; never read an unreached node. Test: BB, 72o, 17bb shove, SB 0.4bb folds.

**R-2. The ICM grade ignores who finishes higher when two bust together.**
TDA and the run's own `bustPlaces`: the bigger starting stack takes the higher place. `overcallEv` goes through `gameUtility`, which splits the two prizes equally. That is right for one caller (one bust), wrong here, where two busts are common.
- `ftBubble` seed 301 hand 38, K8o in the BB, 7bb against a 2.3bb caller: app +0.16bb, "Ổn" for a fold. Own calculation **+0.56bb**, so the fold is "Hơi lệch".
- `finalTable` seed 206 hand 18, 77, 6.9bb against 8.6bb: app −0.59bb, own **−0.76bb** ("Sai", not "Hơi lệch"). The result box on the same screen then gives hạng 6 to the hero and 5 to the SB.
- `finalTable` seed 224 hand 38, ATo: −0.75, with places −1.36bb.
- 73 graded ICM turns: 41 move by more than 0.1bb, 11 by more than 0.3bb, 6 change grade, 2 of them also change the best action (`rc4-places.mts`).
Fix: in `overcall.ts value()`, when the hero ends with 0, use the payout of his `bustPlaces` place.

## Major

**R-3. All-in over the top and live side pots are graded with numbers that do not cover them.**
- `mid` seed 106 hand 19: J9s, 45.2bb in the SB, a 3.4bb shove and three callers with 29 to 65bb. "All-in lại 45.2bb" gets **"Chuẩn. Vào tiền với J9s là đúng"**. The EV is the call's (2.9bb). The small print says call and all-in were not compared, but the grade counts in the accuracy. Before this change the turn was not graded.
- In turns like this the call is also graded as if the board were checked down. The note beside the buttons is there, yet the side pot is most of the money when stacks are deep. 55 of the 129 graded turns offered "All-in lại".
Fix: do not grade "All-in lại" unless fold is best by a clear margin or the raise adds little. Do not grade a call that leaves chips behind for both the hero and another player beyond a small share of the pot; otherwise put "chưa tính side pot" in the grade line.

**R-4. The reason for an aggressive exploit is still the bot's fixed weakness, and it can be the opposite of the truth.** Only the "wait" branch got new sentences.
- Call quá rộng, SB–BB 25bb, K♦J♣, no pair, river, 32% equity, pot 12: "tốt nhất là All-in 18.5bb … Sau flop call quá nhiều". Betting K-high can only win here if he folds about two thirds of the time (my estimate from the EVs shown). No one bluffs a calling station for that reason. Bet 4 graded "Sai", −2.03bb.
- The same bot, Q♦J♠, 49% equity, river: Bet 4 "Sai nặng" −3.40bb, best All-in 18.5, same sentence.
- Call 3-bet nhẹ, T♥3♥, river: best is **Fold**, reason "Open xong bị 3-bet thì call với quá nhiều tay yếu". That is a reason to call.
Fix: print the weakness only when it fits the action (over-folder: bet or raise; station: value bet with 50% equity or more; light 3-bet caller: preflop). Else no reason. Withhold the grade when a bluff is "best" against the station.

## Minor
- **R-5.** Cheap shoves are often not graded with a false reason: "lời giải chỉ tính một người call", although the page now says such turns are estimated. The real cause is an unreached node (15 of 38 ungraded calls), e.g. `mid` seed 103 hand 9. Say "tình huống hiếm, chưa có range đủ tin cậy".
- **R-6.** The header changes when the hand ends, not at the next deal: "Call quá rộng" stood above the review of an unnamed hand and reads like its answer (`header-over.png`). Keep the old header until the deal.
- **R-7.** The plan line says "từ preflop tới river", but the code counts every finished hand, so five preflop folds are "Xong". Write "Chơi 5 ván với bot".
- **R-8.** "Tay này yếu" for 8♦9♦ with a draw and 41% equity. Say "Tay này chưa thành".

## Independent EVs
Own evaluator, side pots and Malmuth-Harville, 60,000 deals; only the ranges are the app's (`rc4-ev.mts`).

| Turn | App | Own |
|---|---|---|
| chipEV, A4o BB (seed 11 h3) | +0.14 | +0.13 ±0.03 |
| chipEV, JJ BB (101 h8) | +4.64 | +4.67 ±0.04 |
| chipEV, 86o BTN (104 h1) | −2.33 | −2.28 ±0.04 |
| ICM, KK BB (215 h4) | +1.82 | +1.87 ±0.02 |
| ICM, 99 BB (223 h1) | +0.89 | +0.98 ±0.02 |
| ICM, AKo SB (201 h16) | +0.11 | +0.26 ±0.02 |
| ICM, 77 BB (206 h18) | −0.59 | −0.76 ±0.02 |
| ICM, K8o BB (301 h38) | +0.16 | +0.56 ±0.01 |

ChipEV agrees. The three larger ICM gaps are R-2.

## True and fine
The wait sentences matched the hand in the samples I read, apart from R-8 (e.g. 1% equity missed draw on the river against Hay bluff: check). Side pots, uncalled bets and places in the results I read were right. The counter stays 0 in mid-hand, counts Đấu bot, unnamed and Giải tay đôi hands, survives a reload and starts again the next day.

## Not checked
PKO, satellites, classic antes, how good the later callers' ranges are, whole runs on screen, Call air (float), the exploit EVs themselves, the "raise vs call" wait sentence on screen, tournament turns on a phone.
