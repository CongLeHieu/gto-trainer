# Player report: "Chơi cả giải" with small raises and streets

Build at http://localhost:4173, 2026-12-31. 54 hands dealt and decided one at a time by hand with `qa/scripts/table.cjs` plus a waiting/reading aid, `qa/scripts/player-watch.cjs` (it clicks only what I chose). No random or volume script.

| Run | Hands | Screen |
|---|---|---|
| Đầu giải 60bb | 15 | desktop |
| Giữa giải 30bb | 10 | desktop |
| Gần bubble 20bb | 15 | phone size 390x844 |
| Bàn cuối 15bb, to my bust (7th) | 10 | desktop |
| Giữa giải 40bb | 4 | desktop |

Personas were not scored separately; I played as one tournament regular. Satisfaction 6/10: it feels like a table until the flop heads-up out of position.

## Findings, most serious first

**U-1 (P0, bug) The app checks the flop for me when I am out of position heads-up.** 3 of 3 such flops. I pressed Call before the flop, the next screen already said "Flop Bạn Check, … Bet". No donk bet possible, no notice on the table or in "Cách chấm điểm và giới hạn mô hình", and the check is not counted among my decisions.
- Đầu giải hand 3: UTG limp, call LJ's raise to 4, flop T♣8♣K♣. `player/h3-autocheck.png`
- Đầu giải hand 13: SB K♠6♠ calls UTG, flop 9♠6♦2♠. `player/h13-autocheck.png`
- 40bb run hand 4: BB Q♣8♣ calls CO, flop 7♦J♦J♥.
- Three-way flops, and turn and river out of position, do offer the first action.

**U-2 (P1, bug) A seat with about 1.4bb appears to switch the solver off for the whole table.** Bubble run, hands 11, 12, 13: a 1.4bb seat was present and even the simplest spots said "chưa có lời giải cho đường đánh này". Hand 14, after that seat doubled up, was graded again. Same after a reload. The cause is my inference from the timing; hand 10 also had that seat but was a raise plus 3-bet.
- Hand 11: 151 left, 150 paid, UTG+1 open-jams 8.3bb, I hold T8s with 8.2bb. Not graded. `player/phone-jam-ungraded.png`
- Hand 12: folded to me, 66, 8.2bb. Not graded. `player/phone-66-ungraded.png`
- In hand 11 the BB called 7.3bb, nearly all his chips, with A♣5♣ against that jam, one place from the money with a 1.4bb stack at the table. No regular does that.

**U-3 (P1, content) The review calls worse plays "(tốt nhất)".** Actions inside the model's noise are printed as "0% (tốt nhất)" with no EV loss.
- BB Q8s vs CO, 25bb: "Call 100% (tốt nhất), Raise 7bb 0% (tốt nhất), All-in 24.1bb 0% (tốt nhất)". `player/q8s-allin-best.png`
- The app's own Tra cứu page for the same spot at an even 25bb says 3-bet +0.85bb against call +0.95bb, marked "cũng ổn".
- Final table J2s on the BTN vs a CO open: "Fold 100% (tốt nhất)", "Raise 6bb 0% (tốt nhất)". Final table Q8s HJ: fold, raise and all-in all "tốt nhất".
- Also 52o BB 3-bet to 10bb, 53s SB 3-bet to 8bb. Expected: the "cũng ổn" wording and the real EV difference.

**U-4 (P1, content, needs poker-critic) One flop grade looks impossible.** Đầu giải hand 13: K♠6♠ in the SB on 9♠6♦2♠, UTG bets 2bb into 6bb. Review: "Fold −7.95bb", so continuing is worth the whole 8bb pot with middle pair out of position. After UTG's jam it says "Call 49.4bb 100%" while calling the line too rare to grade. I did not verify the solver's ranges.

**U-5 (P1, realism) Re-raises jump to all-in at depths where nobody does that.**
- Hand 5: BTN opens 2bb, I 3-bet 8bb, BTN jams 54.6bb.
- Hand 13: 2bb bet, I raise to 7bb, UTG jams 56.4bb (pot 15bb before the raise).
- Hand 2: BB 5♦9♦ on 8♠T♣7♣3♦T♥ leads 7.1bb, I raise to 20bb, he jams 35.2bb with nine-high when I need 17% equity.
- Opposite oddity, hand 4 (three-way flop 2♠5♥8♠): UTG makes it 28.4bb and leaves 14.4bb behind.

**U-6 (P2, realism) Villains in three-way pots are too passive with strong hands.**
- Hand 12: CO A♦J♠ on A♥4♦2♦Q♦A♠ checks flop and turn, then only calls 3.5bb on the river with trips.
- Bubble hand 8: BB 6♣6♦ flops a set on 2♦6♠A♦, checks, then only calls 3bb and 5.3bb.

**U-7 (P2, realism) Short stacks flat-call instead of all-in or fold.** 30bb run hand 4: CO with 6.4bb calls 2bb with KJo, then calls off. Final table hand 8: HJ with 9.5bb calls 2bb, then folds the turn. Bubble hand 10: UTG with 16.2bb calls a 3-bet to 6bb with AQs and keeps 10.2bb.

**U-8 (P2, friction) Normal bet sizes are not graded, and I learn it only afterwards.** "2.5x" and "½ pot" are the app's own shortcuts, yet both gave "cỡ bạn chọn không có trong lời giải" (hand 6). So did a 3-bet to 5bb where the solution has 6bb. A 2.3bb open was graded. Limps outside the SB also show no notice beside the button. In the first run 10 of my first 18 decisions were ungraded.

**U-9 (P2, realism) After I fold, the others always check to the river.** Hand 1: BB K♥K♦ in a 17.5bb 3-bet pot never bets on 6♠6♦T♠Q♦9♣. It is explained in the limits text, not in the hand, and it moves stacks at my table.

**U-10 (P2, performance) Heads-up flop waits.** 8.0, 8.2, 12.7, 15.0, 19.0 (after a reload) and 23.5 s; about 19 s with a tab switch. Next hand: 0.2 to 9.2 s, often 3 to 5 s. Later streets and three-way pots: under 1 s. Bearable, but 23 s for one c-bet with 33 breaks the rhythm. Measured on this 4-core machine; the phone run had no heads-up flop, so I have no phone figure.

**U-11 (P3, content) Small wording and display faults.**
- Final pot includes the uncalled part: 55.1bb shown, 23.2bb contested (bubble hand 1); 29.6bb shown, 14.1bb contested (my bust).
- "Flop, pot 10.5bb, 2 người … không chấm: pot từ ba người trở lên" contradicts itself (hand 4).
- Grade limits on screen (Ổn < 0.05, Hơi lệch < 0.3) do not match flop to river grades: 0.12bb is "Ổn", 0.49 and 0.96bb are "Hơi lệch", 0.13bb is "Chuẩn".
- Raise 20bb on the river (hand 2): "mất 0.96bb" with no list of options in the hand review; the better all-in is only in the right-hand table.
- "Raise 66.7bb" is offered when the only opponent has 42.8bb (hand 4).
- Near the money the "khoảng N% equity" hint is pot odds only and does not say ICM asks for more.

## What works
- Fold, call, limp, min-raise, own size and all-in were there in every preflop spot where the rules allow them; three-way flops, turns and rivers too.
- Reload before a decision and during a flop solve, and a tab switch before a decision and during a solve: same hand, cards and stacks each time.
- Arithmetic checked in about 15 hands, all correct within rounding. Example, final table hand 2: main pot 14bb to BB, side pot 4.1bb to me, BTN out 8th, my next stack 12.9bb. Hand 2: 91.8bb pot, my next stack 107.8bb.
- Phone layout: cards, pot and all buttons fit on one screen.
- The reminder "Mô hình preflop all-in ở stack này nhiều hơn người chơi thật" is honest and useful.

## Top 5 by satisfaction gained
1. Give me the flop action out of position (U-1).
2. Keep solving when a very short stack is at the table (U-2).
3. "cũng ổn" plus the true EV gap instead of "tốt nhất" (U-3).
4. Villain re-raise sizes other than all-in when deep (U-5).
5. Grade common sizes, or say beside the button that they are not graded (U-8).
