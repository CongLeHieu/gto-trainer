# Realism check, round realism-9: "Chơi cả giải" on claude/project-thread-i4who4

Played by hand with `table.cjs` and `qa/scripts/realism9-hand.cjs` on port 4177: 16 hands on desktop ("Giữa giải" 30bb) and 5 finished hands on a 390x844 phone ("Bubble" 20bb). Two engine replays plus a volume run of last calls.

## Decision types

| Decision | At a real table | In the app | Verdict |
|---|---|---|---|
| Preflop, first in | fold, limp, any raise, all-in | all four, free size; limp marked not graded | matches |
| Preflop, facing a raise | fold, call, any 3-bet, all-in | all offered; ungraded ones named beside the buttons | matches |
| Preflop, facing an all-in | fold, call, re-raise only if chips behind can call | the same (two buttons when nobody else can call) | matches |
| Flop, hero raised last (asked before the solve) | check, any bet, all-in, after the villain's check | the same; the villain's check is on screen first | matches; wording R-3 |
| Flop, turn, river, facing a bet | fold, call, any raise, all-in | all offered | options match; notice R-2 |
| Last call, by estimated ranges | fold or call, against a villain who can bluff | graded as if a bet into two or more is never a bluff | **wrong grade, R-1** |
| Hero has folded | the others play on | they do, in order, chips right | matches |

## Findings

### R-1, major: last calls are graded against a villain who never bluffs
Introduced here (the grade is new; the villain rule is older).
- **Seen on the phone:** Bubble 20bb, hand 3. CO calls LJ's raise behind HJ with A6o, board A K 7 3 J, flop checked round, hero bets 2.8 on the turn, both call. River: LJ bets 10.1 into 16.9, HJ folds, hero calls. Screen: "Sai mất 6.44bb. Theo range ước lượng bạn có gần 0% equity, call cần 30% khi tính ICM". LJ held A9.
- **Cause:** `postRule` in `tableRules.ts` bluffs the river only against one player (`alone && place < 0.25`). Into two or more the river betting range is value only. `shareAgainst` then reads that as the truth. The 12-point margin does not help: the error goes one way.
- **Measured** (`realism9-nobluff.mts`, one sample range, board A K 7 3 J): into one player 18% bluffs, AT has 46%. Into two: 0% bluffs, and AT, KQ and QQ each have 0%.
- **Volume** (`realism9-lastcalls.mts 3000`; every seat plays the rule of thumb, the hero always checks or calls): river calls of a bet into two or more were graded a mistake 100 times and best 13 times. Worst cases, graded "mistake" with "gần 0% equity": seed 90834, a flush (7h2h on 9c Qc Th 3h Qh), -13.15bb; seed 91499, a straight (6c3c on Qs 2s Qh 5h 4s), -10.20bb.
- **At a real table:** these are bluff-catchers or better. The app teaches folding them.
- **Smallest honest fix:** do not grade a fold or call against a bet made into two or more by estimated ranges. Or, for the grade only, add bluffs up to bet / (pot + 2 x bet) of the betting range, and grade only when the answer is clear both with and without them. Do not print "gần 0%" from an estimated range.

### R-2, minor: a turn that will not be graded no longer says so
- **Steps:** desktop hand 4: A7 on the button, three to the flop, one left on the turn. He bets 5.8 with chips behind.
- **Seen:** "Chỉ chấm fold và call ở cú call cuối, khi đúng sai rõ ràng theo range ước lượng." After the call: "không chấm". The engine knows beforehand that this call is not the last one; away from the money it is never graded.
- **Fix:** in `askSolved`, away from the money, show this note only when the call ends the betting; otherwise keep "Lượt này không chấm: ...".

### R-3, minor: pressing "All-in 22bb" shows "Bạn chọn Bet 22bb"
- **Steps:** phone hand 2, flop J J 9 after a 2bb open. Press All-in while the flop is being solved.
- **Seen:** the waiting line says "Bet 22bb"; the log later says all-in, correctly. It happens when the button is the one the screen adds itself (all-in not in the solution).
- **Fix:** use the all-in word when the size is the whole stack.

### R-4, minor: a check out of position is not echoed while the flop is solved
- **Steps:** phone hand 1, SB against the raiser, press Check.
- **Seen:** for about 10 s only "Đang giải flop, có thể tới 30 giây…"; "Bạn Check" appears after the solve. The new path does echo the choice ("Bạn chọn ...").
- **Fix:** the same echo here. I did not check whether main behaves the same.

## Checked, no finding
- Pots, prices, antes, uncalled bets and next-hand stacks in the hands I followed. The bubble replay reported no chip error, no missing fold, no question asked twice, and no grade where the screen had said "not graded".
- Reload while the flop question was open: same question, preflop not asked again. Reload 0.7 s after the flop all-in, during the solve: the answer was kept and the hand finished with it.
- Villains after the hero folded: sensible order and sizes in the 5 hands I watched.
- Three last calls graded from the solution near the money (bubble replay): the equity and the price agree with the cards and the pot.

## Not checked
- PKO and satellites, "Chơi nhanh", final-table starts, and the path where the device cannot solve the flop.
- A last fold graded on screen: I only saw graded calls there.
- The mid-tournament replay (30bb) did not finish; it gave one priced call and no totals.
- Waiting times: the machine was shared and loaded, so the seconds here are not a benchmark.
