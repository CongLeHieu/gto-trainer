# Realism check: run hands with small raises and streets (realism-6)

Commit 6c121df. Engine: 380 hands through an independent referee (`qa/scripts/realism6-referee.mts`: 90 loose, 70 with 6bb opens, 60 four-handed,
160 with a hero who always folds), rules probes (`realism6-rules.mts`), price and range probes (`realism6-sizes.mts`), fixed hands (`realism6-flip.mts`).
Screen: 7 hands on port 4173 (`realism6-play.cjs`), the prompts of 4 of them recorded.
Live solves in Node were cut to 6 iterations, so nothing below rests on a postflop grade from Node.

**Verdict: not ready. R-1 (the app checks the flop for the hero) blocks; R-2 to R-4 give wrong grades or wrong numbers.**

| Decision | At a real table | In the app | Verdict |
|---|---|---|---|
| First in | fold, limp, any raise, all-in | all | options OK; limp / own size not marked as ungraded beside the buttons (R-6) |
| Facing a limp or raise | fold, call, any legal raise, all-in | all | options OK; opponents ignore the hero's size (R-2), price wrong when covered (R-5) |
| Facing an open-jam | fold, call, re-jam | all | graded against another range (R-4) |
| After a short all-in | call or fold if already acted | same; next player's minimum raise right | OK except several short all-ins in a row (R-9) |
| SB, BB all-in for 0.5bb or less | no decision | Fold / Call 0.5bb | impossible (R-8) |
| Flop, two players, first to act, other raised or pot limped | check, any bet, all-in | nothing: checked for him | **automatic (R-1)** |
| Flop, two players, other cases | all | all | OK |
| Turn and river, two players | all | all | OK |
| Three or more after the flop | all | all, marked as not graded | OK |
| Side pot beside an all-in player | betting goes on | goes on | OK |
| After the hero folds | others play on | others check to the river | misleading (R-7) |

## Findings

### R-1, P0 (automatic): the flop is checked for the hero when he is first to act
Two players, hero out of position, opponent raised last, or limped pot. The solver game has no lead (`liveFlop` `donk: false`, `tableHand.ts`), so the only
option is Check, and `playStreet` (`playHand.ts`, "a check without a choice") plays it without asking. 12 of the 24 two-player flops where the hero
acted first; the other 12 were asked.
- Screen: hero UTG limps, HJ raises 4bb, hero calls. The next prompt is the **turn**; the log says "Flop Bạn Check, HJ Check". The review lists no flop decision.
- Engine (`referee 90 30 71 loose`): id 71034, 71050 (BB calls a 2bb open), 71005, 71040 (3-bet pot), 71069 (SB limps, BB checks). Also 71006, 71060, 81048.
- This is the gap the owner found before, and it breaks "never decide for the player". The start page promises "chơi đủ như bàn thật".
- `limpPot` has no raiser, so `oopRaised` is false and the SB may not bet either; opponents out of position never lead for the same reason.
- Fix: always ask, with Check, bet sizes, all-in and own size. Let the solver lead (`donk: true`, or `oopRaised: true` in a limped pot); if too slow, mark the bet as not graded and answer it by the rule.
  Test: hero's actions in `acts` = times he was asked.

### R-2, P1 (misleading): opponents answer every open as if it were 2bb
`lineKey` has no sizes. LJ opens at 30bb, same 400 deals, BB with nobody else in (81 cases):

| Open | Fold | Call | Raise | All-in |
|---|---|---|---|---|
| 2bb | 24 | 44 | 9 | 4 |
| 6bb | 24 | 44 | 9 | 4 |
| 10bb | 24 | 44 | 9 | 4 |

A player learns that a 10bb open gets called as often as a min-raise. Opponents also 3-bet 6bb to the legal minimum 11bb (id 81048, 81058).
Fix: when a size in the line is more than about 15% off the solved one, use the nearest solved size, or the rule of thumb with the real price, and say so.

### R-3, P1 (wrong grade): after his own open size, the hero's next choice is graded at the price of a 2bb open
The open itself is not graded, the answer to the jam is. LJ opens 8bb at 30bb, BTN jams 18bb: he pays 10 to win 28.5 (needs 26%). Same jam range (12.1%), chips alone:

| Hand | Real value of the call | App says to calling | App says to folding |
|---|---|---|---|
| KJo | +4.9bb | blunder, -1.07bb | best |
| A5s | not listed in my probe output | mistake, -0.46bb | best |
| T9s | +4.8bb | blunder, -1.17bb | best |

Call/fold is turned round by more than 0.8bb both ways for 59 hand classes after a 6bb open, 118 after 8bb, 137 after 10bb; none after 2bb.
Repro: `npx vite-node qa/scripts/realism6-flip.mts`, `realism6-sizes.mts`. Fix: once a size in the line is off, do not grade later preflop choices, or compute call/fold at the real price.

### R-4, P1 (wrong grade, unreal opponent): opponents under 15bb only jam or fold, and the hero is graded against another range
`firstIn` uses push/fold under 15bb effective. In the 160-hand run: 127 first-in turns under 15bb, 40 all-ins, no small raise. Our own rule elsewhere
(`OPEN_SHOVE_MAX_BB`) says UTG to CO rarely open-shove above 12bb. The hero's call is then graded against the jam range of the other solution.

| First in, others 30bb | Jams in the game | Jams in the grading solution | BB hands turned round |
|---|---|---|---|
| UTG 13bb | 13.7% | 3.0% (raises 16.1%) | 15 |
| LJ 13bb | 19.9% | 8.4% (raises 15.9%) | 4 |
| CO 14bb | 30.1% | 17.5% (raises 16.7%) | 2 |
| BTN 14bb | 36.6% | 26.5% (raises 16.0%) | 0 |
| SB 14bb | 64.9% | 46.2% (limps 28.4%) | 0 |

UTG 13bb jams, BB **folds 22**: the app says mistake, -0.78bb; against the range he really jams the call loses 1.45bb. Same for 33 (-0.94bb against a real -1.25bb) and KQo (-0.94bb against a real -0.21bb).
Fix: take opponents from 12.5bb from the table's own solution (raise, jam, fold), or grade with the range that was played.

### R-5, P1 (wrong number): the pot and equity needed count chips the hero cannot win
When a bet covers him, `ask.pot` holds the uncalled part. 14 of 365 prices in the three runs where the hero plays.
- id 81020: CO 30bb, called 28bb to win: shown 69.4bb, 29%. True pot 36.0bb, **44%**.
- id 71004: shown 38%, true 44%. id 81049: 29% against 36%. id 71066: 26% against 32%.
- Screen: BB calls 8.9bb of a 13.8bb all-in; shown pot 69.3bb, true 64.4bb.
The summary's price (`tableRun.ts priceOf`) and the opponents' rule (`byRule`, `manyWay`) use the same number, so short opponents call too much there.
Fix: `pots.ts priceOf` already does it right; use it in all four places.

### R-6, P2 (misleading): choices that will not be graded are not marked beside the buttons, and guesses are graded
- Limp before the SB and own sizes before the flop or on the flop: no note beside the buttons; the player learns it after the hand. The start page mentions only the limp.
- Hero UTG limps with Q5o and calls a raise, both "chưa có lời giải". The turn call is then graded "Sai nặng mất 4.05bb" and the river "Hơi lệch", although both ranges come from a rule of thumb. (Screen.) Same after an own open size.
- Fix: note beside the limp and the size box; do not grade streets when a range came from a rule.

### R-7, P2 (misleading): after the hero folds, the others check every street
160 hands with a folding hero: 93 ended in a showdown without him, 48 of them with no all-in, just checked down. No bets or folds after the flop, so the other stacks and busts are off.
It is stated only in the closed "Cách chấm điểm và giới hạn mô hình". Fix: play them by the rule of thumb (`manyWay` takes any number), or say so in the hand's result.

### R-8, P2 (impossible): SB asked to pay a BB he already covers
BB all-in on his post for 0.4bb, all fold: SB gets "Fold / Call 0.5bb" although his 0.5bb covers it. With 0.7bb he is asked for 0.5bb, not 0.2bb. Rare: BB under 1bb while two others have 12.5bb.
Probe: `realism6-rules.mts`, first two lines; not seen in a played hand. Fix: cap what he owes at the biggest stack still in; no question when nothing is owed.

### R-9, P3 (rule): several short all-ins that add up to a full raise do not reopen the betting
Open 2.5bb, all-in 3.5bb, all-in 4.4bb: the opener faces 1.9bb more, a full raise is 1.5bb. TDA (rule 47, from memory, not looked up) lets him raise; `betting.ts act` compares each all-in alone. Fix: compare the total since his last action.

## Checked and right
- Order of action on every street, heads-up button and blinds, BB option after limps, minimum raise, a single short all-in not reopening.
- Chips conserved in all 380 hands; uncalled bets returned, main and side pots paid to the right players in the hands read.
- Reviewed in code only: bust places by stack after the ante, level steps, balancing, moving blinds (no dead button, stated).
- Opening shares with 25bb or more, folding-hero run: UTG 20% (16 of 81), LJ 18% (10 of 56), HJ 17% (8 of 47), CO 22% (7 of 32), BTN 38% (10 of 26). Plausible; VPIP 24%, PFR 15% over all seats. 3-bet samples are too small to judge.

## Not checked
ICM hands near the money, PKO, satellites, classic antes, tables of 2 and 3, the phone, reload in the middle of a hand, auto-fold, own sizes typed on the screen, quality of postflop grades at full solve time.
TDA and player frequencies were not looked up on the web in this round.
