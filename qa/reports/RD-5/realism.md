# RD-5 realism: the oval table on the five play screens

Checked at http://localhost:4181, 390x844 and 1280x900, by reading the table out of the page at every decision and comparing it with the log, the prompt and the code. Options and engines are unchanged by the diff.

| Screen | Options offered | What the table shows | Verdict |
|---|---|---|---|
| Preflop 15-60bb | unchanged | seats, button, bets, pot right; stacks count the bet twice | R-1 |
| Stack lệch | unchanged | same | R-1 |
| Đấu bot | unchanged | play right; end of hand misleading | R-3, R-4, R-5, R-6 |
| Giải tay đôi | unchanged | play right (button on SB); end of hand as above | R-3, R-4, R-6 |
| Chơi cả giải, with streets | unchanged | all-in size missing after the flop | R-2, R-7 |
| Chơi cả giải, push/fold (and Gặp shove và call) | unchanged | bets and pot right while playing; stacks count the bet twice, final pot too big | R-1, R-8 |

## Findings

**R-1 major, misleading: the stack at a seat still includes the chips now drawn in front of it.**
Preflop drill, push/fold hands and "Gặp shove và call". Overcall: BTN "15.4bb, call" with 3.8 in front (real table: 11.6 before any ante). Stack lệch: UTG 80bb with 2 in front; BB seat 10.5bb with 1 in front while the prompt says 11.5bb. The hands with streets show what is left behind, so "Chơi cả giải" changes meaning from one hand to the next. After a call for all 10bb the player's seat still says 10bb.
Fix: show stack minus ante minus bet at the seat in PreflopDrill.tsx and TourneyRun.tsx (DrillRun.tsx has the same pattern by code), keep the starting stack in the prompt, and reword the "Số ở mỗi ghế" note.

**R-2 major, missing: a villain's all-in after the flop shows no amount at a table of four or more.**
Phone, run mid 15bb, river: LJ "all-in" only; the 24.8bb is in the log, prompt and button. `.ov-street .ov-bet` hides the chips and RunTable.tsx sets `say` false for an all-in.
Fix: `say: x.inHand && !!x.last`, as PlayTable does.

**R-8 major, wrong number: the pot of a finished push/fold hand includes the uncalled shove.**
Final table, 10bb: the player shoves 10bb from UTG, nobody calls, the table says "Pot 12.5bb". He can only win 3.5bb (1 of his matched by the BB, SB 0.5, BB 1, ante 1). The hands with streets show 3.5bb for the same line. `settle` (pots.ts) returns an uncalled layer only when two or more are still in; with one left the whole shove is in `pots[0]`. Final stacks are right, and called shoves are right. Only the finished table is affected; the run-out text needs a showdown.
Fix: in `onTable`, when one player is left, cap every bet at the second biggest (as `contested` in tableHand.ts does).

**R-3 major, misleading: a bot that folded looks like a showdown.**
Every hand the bot folds ends with its cards face up, full colour, and no "Fold" at the seat (only for screen readers). A real table never shows them. The cards were open before this diff too; the lost "Fold" is new.
Fix: keep "Fold" visible and dim the seat; label the cards as shown for study.

**R-4 minor, desktop only: the board covers the bot's stack at the end of a hand.**
1280px, both heads-up screens, whenever five cards are out and the bot's cards are open: 8px overlap, the number is half hidden.
Fix: move the open seat up or the board down.

**R-5 minor, wording: blinds left by folded players are not named.**
Đấu bot BTN v BB: 1 in front of BB, "Pot, có ante 2.5bb". The folded SB's 0.5 is in the pot but not drawn; the old text said "có blind và ante".
Fix: restore that wording.

**R-6 minor, misleading: the pot is shown twice after the hand.**
Bot wins 79.5bb: seat 79.5bb and "Pot 79.5bb" together. The numbers are from the engine, not new.
Fix: label it "Pot đã chia" or hide it.

**R-7 minor, missing: stacks vanish at a full table once the board is out.**
Folded seats show no stack after the flop, and players with open cards show none (also in a run-out). Near the money ICM depends on them. The old table showed them.
Fix: small muted stacks, at least in ICM hands.

## Right
Clockwise order, button (SB heads-up), blinds and bets in front of seats, pots with antes, uncalled bets returned (except R-8), main and side pot in the result text, board street by street, callers in front and players behind, cards hidden until the hand ends. One decision at 0.3bb showed the winnable pot correctly.

## Not checked
In the preflop drill only first-in and facing-an-open spots came up; 3-bet, squeeze, limp and shove nodes were read in code only. An all-in from the blind was seen only as a finished hand, and the animated run-out was not watched street by street. No PKO table, no heads-up or three-handed run table. Push/fold hands: only three in the run plus one of "Gặp shove và call", short of the six asked for.
