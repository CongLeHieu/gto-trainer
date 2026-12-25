# Realism check, round 3: Đấu bot and Giải tay đôi

Build served on 4177, played on screen with `table.cjs`. 16 hands of Đấu bot (10 desktop, 6 phone): 7 vs Bot GTO, 3 vs "Hay bluff", 6 vs "Call quá rộng";
tables btn40, btn20, co30, sb25; both seats. One Giải tay đôi (2 người, Nhanh), 9 hands, lost to the GTO bot. The ≤2bb hands were reached by editing
the stored tournament (`gto.miniTourney`), not by play. Engine scripts: `qa/scripts/realism-play.mts`, `realism-ownsize.mts`, `realism-flopjam.mts`, `realism-reraise.mts`, `realism-jamshare.mts`.

**Verdict: options, chips and order of play are right; the bot's answer to a big flop bet is not (R-1). Fix R-1 and R-2 before shipping.**

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, BTN / CO | fold, limp, any raise, all-in | fold, 2.2bb, all-in | missing limp and own size; the note beside the buttons covers sizes only |
| SB first in (25bb, heads-up from 12.5bb) | fold, limp, any raise, all-in | fold, limp, one raise, all-in | missing own size, said beside the buttons |
| SB first in, heads-up, under 12.5bb | same | fold, all-in | missing limp and small raise (R-7) |
| BB facing an open | fold, call, any 3-bet, all-in | fold, call, 9bb (28bb and up), all-in | missing own size / small 3-bet, said beside the buttons |
| BB after a limp | check, any raise, all-in | check, one raise, all-in | missing own size, said |
| Opener facing a 3-bet | fold, call, small 4-bet, all-in | fold, call, all-in | missing small 4-bet; note has the wrong word (R-6) |
| Flop, no bet | check, any bet from 1bb, all-in | same | options OK; bot's answer wrong for big sizes (R-1) |
| Flop, facing a bet | fold, call, any legal raise, all-in | same | options OK; same R-1 |
| Turn / river, no bet | check, any bet, all-in | same | options OK; big sizes silently not graded (R-2) |
| Turn / river, facing a bet or raise | fold, call, any legal raise, all-in | same | options OK; small re-raise never graded (R-2) |
| Facing an all-in | fold, call | fold, call | OK |
| SB, BB already all-in (2bb or less) | fold, call the rest | fold, "All-in 1bb" | OK, wording R-7; wrong numbers after a fold (R-3) |

## Critical

**R-1. On the flop the bot answers every big bet as if it were the largest solved size, so it calls all-ins of 3 to 8 pots with nothing.**
`closestSize` returns the largest solved size for anything above it; the chips that go in are the real ones.
- Seen, btn20, Bot GTO, I am BB with K♥9♦. Bot opens 2.2, I call. Flop Q♣3♣2♦, pot 5.9. I type 16,5 (goes in as all-in 16.8, 2.8x pot). Bot calls its stack with A♥6♥: ace high, no draw. Review: "Call 16.8bb 48%".
- Seen, Giải tay đôi hand 4, flop K♥7♥3♥, pot 3. I jam 25.3 (8.4x pot). Bot folds 6♣4♠, but the review says "Call 25.3bb **45%**" under the line "Số % là tần suất solver chọn mỗi hành động với đúng tay đó". That is the frequency against 1.5bb, not 25.3bb.
- Measured, lead as BB on btn40, 400 hands per size. The fold share hardly moves with the size:

| Lead | 0.17 pot | 0.33 | 0.75 | 1.3 | 2 | 4 | 6.2 (all-in) |
|---|---|---|---|---|---|---|---|
| Bot folds | 8% | 16% | 16% | 17% | 17% | 17% | **23%** |
| Folds that make a pure bluff break even | 15% | 25% | 43% | 57% | 67% | 80% | 86% |

- Other jams the solved flop does not have: opener after a check, 36.8 into 5.9 (btn40): bot calls 42%; co30, 26.8 into 5.9: 43%; btn20, 16.8 into 5.9: 36%; check-raise jam, 36.8 into 9.1: 58% (67 hands). A bot that is not to be bluffed at 6.2 pots needs to call about 14%.
- Effect: the player learns that jamming a strong flop gets paid. That is false against people, the decision is not graded, and the win still counts in the totals. The note beside the buttons says only "không được chấm", not how the bot answers.
- Smallest honest fix: above the largest solved size, keep only the best hands calling, up to a share near pot / (pot + bet) of the bot's range, and drop the raise. Until then, cap the typed flop size near the largest solved one and say why beside the box. Do not show the solver % for an answer to a typed size.

## Major

**R-2. Turn and river: many ordinary sizes are not graded, nothing warns before the bet, and the reason shown is false.**
The review says "Không chấm: flop được giải sẵn và không có cỡ bet này…" on the turn and river. The note beside the buttons limits this to the flop.
- *Cause A, bigger bets.* With `allinThreshold` 0.15 the new solve turns the size into an all-in when it leaves less than 15% of the pot after a call. The size is then missing from the tree, and the bot answers a neighbouring size.
  - River Q♠8♠3♦5♥4♦, pot 28.5, 25.5 behind, bet 24: not graded.
  - Turn 7♥4♦2♦6♥, pot 19, 15 behind, bet 9.5 (**half pot**): not graded; the only bet button there is all-in.
  - Turn K♦J♠T♥8♠, pot 26.4, 24.1 behind, bet 18: not graded.
  - Script, typed sizes not graded: 17 of 17 at 80-95% of the stack or river 60-80%; 6 of 12 at turn 60-80%. River bets under 60%: 2 of 6, both with a very short stack.
- *Cause B, small re-raise* (I bet, bot raises, I raise the minimum): 8 of 8 not graded (6 turn, 2 river), e.g. sb25 seed 5012, turn, raise to 10.5 of 23. The tree has only all-in there, so the bot answers an all-in.
- Fix: lower the threshold for the solve with the typed size and allow that one extra raise. At least use a separate, true text for turn and river, and show the note before the bet.

**R-3. Wrong pot and stack after folding the small blind at 2bb or less.**
Giải tay đôi, blind 40/80, I have 3,890 and the bot 110. Before: pot 1.9bb, I have 48.1bb. I fold: the table shows **pot 2.4bb, còn 47.6bb**, as if I had called. The header is right (3,850 = 48.1bb). `shortFold` keeps the pot and stacks of `forcedHand`. Fix: set both in `shortFold`.

**R-4. The bot's % beside its answer to a typed flop size belongs to another bet.**
co30 "Hay bluff", flop T♠T♥5♥: I re-raise from 4.2 to 7.2, 3bb more into 14.3. The review shows "Fold 0% (solver 100%), Call 3bb 100% (solver 0%)". The 100% is the fold to an all-in of 26.8. The reader concludes that the solver folds A♦2♦ to a minimum re-raise. Likewise btn40, raise 6.4 to 12.8: "Fold 61%, Call 7%", and the bot called. "Bot trả lời như gặp cỡ gần nhất" is also untrue when the bot takes a small bet as a check and cannot fold. Fix: hide the solver % for these answers.

**R-5. Preflop all-ins no real player makes, shown as the model answer.** Known (B-47, B-49), but it came up on my first open at btn40 and again in the first heads-up hand.
- btn40: BB jams 39bb over a 2.2bb open with T♣9♣ (99%). Heads-up 40bb: jams 39bb with Q♦Q♥. sb25: 5♥4♥ in the SB is told "All-in 25bb 100% (tốt nhất)", and the limp is graded "Hơi lệch".
- BB jam share over an open: btn40 2.3%, co30 9.8%, btn20 20%, sb25 20%; heads-up 3.8% at 40bb, 19.2% at 30bb, 29.5% at 22bb, 36% at 17bb.
- Fix until B-47: say it beside the preflop grade, not only in the folded help text.

## Minor

- **R-6.** Facing a 3-bet the note says "Ở bàn thật bạn còn có thể **3-bet** nhỏ"; it should be 4-bet (btn40, 8♦5♣, 2.2 against 9). After limp and raise it is a re-raise, also not a 3-bet.
- **R-7.** Under 12.5bb heads-up the SB sees only Fold and All-in. The note speaks of sizes, not of the missing limp, and the prompt says "Đến lượt bạn." instead of "Bạn cần thêm 0.5bb". With the BB already all-in, "All-in 1bb (hết stack của bot)" is really "Call 0.5bb".
- **R-8.** From 95% of the stack the bet becomes all-in, but the button still says "Bet 16.5bb 280%" (stack 16.8). Name it "All-in 16.8bb".
- **R-9.** Heads-up with the bigger stack, typing 48 (I have 48.3, the bot 26.3) is refused with "Từ 1bb tới 26.3bb". A real table takes it as all-in. Accept it, or say that 26.3 is the bot's stack.
- **R-10.** Calling a 36.8bb jam with T♥3♦ after opening it is "Không chấm". The call is a plain mistake against the jamming range and could be graded whatever the hand did before.
- **R-11.** After a typed flop size, calling the bot's raise with a normal button also reads "không có cỡ bet này", which is not the reason.

## What looked right

- Rules replay (`realism-play.mts`, 247 hands, 517 player decisions): **no rule errors, no automatic actions**. It uses the offered buttons, not typed sizes.
- By hand: pots, stacks, to-call and net results matched in the hands I added up, including the uncalled part returned, BB ante, a split pot (+0.5bb at 4.3bb) and the chip counts in the header.
- Minimum bet 1bb. Minimum raise right each time: 6.4 to 12.8, 1.9 to 3.8, 5.8 to 11.6, and a re-raise 1.2 / 4.2 to 7.2. 0,5 and 12 (under the minimum) are refused with the allowed range. Decimal commas and Enter work, on phone too.
- Typed turn and river sizes that stay in the tree are answered and graded sensibly: 10.3 into 7.9, 6 into 3, 1 into 3, 5.5 into 27.5, check-raise to 11.6, river raise 3.8 to 7.6.
- Order of play: BB first after the flop heads-up, SB first in SB – BB. Dealer button on the right seat; none in SB – BB, where the BTN has folded.
- All-in and called: both hands turned up, then flop, turn, river about a second apart.
- Kickers: "Pair T, kicker Q, J, 4" against "Q, J, 9"; "Pair 4, kicker K, J" against "K, Q".
- The SB really chooses at 2bb or less; typed sizes are whole chips at the blind levels I met.

## Not checked

Đối thủ ẩn danh, Chơi cả giải, the bots "Call air", "Call 3-bet nhẹ" and "Fold quá nhiều", tournaments of 4 and 8, a hand won at 2bb or less, reload in the middle of a hand.
