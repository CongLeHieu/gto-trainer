# T-11b poker-critic

**No change to `BOTS` is needed, so no rebuild of the flops.** All five bots have the weakness they are named for, and I found no
sign of a bug in the exploit maths. What must be fixed before shipping is text: P-1 and P-2 (review text), P-3 (docs table and hints).

Measured: btn40, all 30 SRP and 30 3-bet flops from `/tmp/fb/bench/results/flops`; preflop in all four spots; live turn and river solves
on 8 SRP flops (one turn and one river each, 30-80 iterations, a small sample). co30, sb25 and btn20 flops, the browser UI and whole
hands through `playHand` were not checked. Numbers read "solver > bot".

## 1. Does each bot have its weakness?
| Bot | Measured | Verdict |
|---|---|---|
| Hay bluff | SRP flop: check-raise 15 > 26 %, c-bet 56 > 61 %. 3-bet pot: BTN stab 35 > 53 %, raise vs c-bet 28 > 35 %. BTN turn barrel 47 > 65 %, river 33 > 62 % | Yes. Subtle in the SRP c-bet, plain later |
| Call air | Flop fold as BB 47 > 19 %, as BTN vs check-raise 41 > 16 %. BTN turn bet 47 > 65 %, river 32 > 57 %; BB river bet 65 > 73 % | Yes. As BB it cannot steal on the turn (P-4) |
| Call 3-bet nhẹ | Fold to a 3-bet 62 > 25 % (btn40), 60 > 24 % (co30); call 23 > 61 %, 18 > 55 % | Yes, strong |
| Fold quá nhiều | BB fold to c-bet 47 > 56 %, to a turn bet 42 > 53 %, river 43 > 57 %. BB fold to an open 41 > 53 %. Fold to a 3-bet only 62 > 66 % | Yes after the flop and in the BB; hardly visible vs a 3-bet (P-5) |
| Call quá rộng | BB fold to c-bet 47 > 27 %, raise 15 > 6 %; river fold 43 > 23 % | Yes |

## 2. Do the exploits point the right way?
Player's best action per hand, "solver > exploit":

- **Station: textbook.** SRP c-bet with hands under 35 % equity 62 > 3 %, with 50-70 % equity 40 > 99 %. Turn air bets 38 > 1 %, strong 77 > 94 %.
- **Folder, SRP and later streets: right.** Check-raise air 5 > 92 %; c-bet air 62 > 92 %; turn air bets 38 > 86 %; river 15 > 99 %.
  Preflop: BTN opens 45 > 70 %; BB 3-bets or jams 16 > 70 %.
- **Folder, 3-bet pot flop: looks wrong, is explained by the tree** (P-1).
- **Light 3-bet caller: right.** 3-bet for value A9s-A3s, AKo, KJo, A9o-A6o, 44; stop 3-betting JTs, T9s, 54s, J5s, Q2s. 54s: a 3-bet is worth
  -2.74bb, a call +0.25bb. AA by 3-bet 11.1 > 17.2bb.
- **Bluffer: call down, and also bluff-raise more.** Facing a turn bet, middling hands fold 50 > 1 %. But air check-raises the SRP flop 5 > 41 %
  and shoves over the turn bet 0 > 50 %. The docs say "bluff-raise less" (P-3).
- **Floater, bot on BTN: right** (check, then call or raise). **Bot in BB: check back the turn**, opposite to the docs (P-3).

Cross-check of the flop files against live turn solves (15 flops, 4 turns each, calling a check-raise): with the GTO bot the mean of
call minus fold is 3.99bb in the file and 4.50bb live. With the bluffer it is 12.5 and 16.6bb. The two disagree on the direction by more
than 8 % pot for 2 % of hands against the bluffer, 13 % against the floater. So file grades mostly point the right way, but understate the bluffer.

## 3. Findings

### P-1 (major, fix before shipping; text) C-betting a 3-bet pot against "Fold quá nhiều" is graded a mistake, with a reason that contradicts it
- As the 3-bettor in the BB, best play is check with 100 % of hands under 50 % equity and 98 % at 50-70 %. On 26 of 30 flops a c-bet is graded
  Sai or worse for 64-98 % of the range. Examples: 8c7d3h, solver bets 99 %, c-bet loses 15 % pot on average; Tc6d2h, 93 % and 21 %.
- The review then says: "Trước bot này tốt nhất là Check, còn solver chọn Bet. Điểm yếu của bot: Bỏ bài quá dễ khi bị bet". The reason
  argues for the opposite action.
- It is not a bug. The flop bet is only 33 % pot and this bot still raises it 30 %. A checked range folds far more to the 66 % turn bet.
  Kh7d2c, air, check / bet EV in bb: solver play 1.98 / 1.29; flop flaw only 4.39 / 4.49; turn flaw only 6.88 / 3.93; all 9.98 / 6.47.
- New numbers would not cure it cheaply. On Kh7d2c the c-bet is still a mistake for 14-89 % of hands in all seven variants I tried (softer turn
  and river, fewer flop raises); betting becomes best for most hands (65 %) only with no turn and river flaw at all.
- **Fix:** in `Review` (`PlayBot.tsx`), when the exploit is check or call and the solver action is bet or raise, add a sentence, for example:
  "Check ở đây không phải bỏ cuộc: tính cả turn và river, bet ở vòng sau (hoặc để bot tự bet) lời hơn." For this bot: "Bot fold nhiều hơn trước
  bet turn cỡ lớn; ở flop nó vẫn raise khoảng 30% khi bị c-bet 33%." The 30% holds for 3-bet pots only.

### P-2 (major, fix before shipping; code in `review.ts`) "solver chọn X" can name an action the solver mostly does not choose
- `deviation()` takes the action with the lowest GTO loss. In a mixed spot that is arbitrary. Over all btn40 flop decisions that show the message,
  the named action is played under 50 % in 17 %, and in 27 % the solver itself plays the "exploit" action at least 25 % of the time.
- Examples: 5s As on 9c4c2c: "solver chọn Call" at 48.5 % (fold 46 %). 3d As there: "Call" at 41.5 % while it folds 57 %. 3d5d on Ac4c2c: "Raise"
  at 38.5 % while it calls 61.5 %. The percentages are printed just below, so the page contradicts itself.
- **Fix:** name the most frequent action when `freq` exists. If the solver plays the exploit action 25 % or more, write "solver chơi lẫn cả hai;
  trước bot này nên luôn chọn X". Add a regression test.

### P-3 (major, fix before shipping; docs and one hint per bot) Two rows of "What the player practises" disagree with the computed advice
- **Over-bluffer, "bluff-raise less":** computed is more, because its extra bluffs fold to a raise. Its check-raised c-bet folds 41 > 44 %.
  Live, 7s Js on Qc9d4h: shoving over its turn bet is worth 19-29bb in a 23.6bb pot, on four turns.
- **Floater, "keep betting the turn":** with the bot in the BB, betting the turn is wrong for nearly every hand: average loss 24 % pot with air, 44 % with
  strong hands. It does fold 42 > 61 % to a turn bet, but checking earns more, because it then bluffs the river and folds to a raise. A player who double-barrels, the
  standard answer to a floater, sees Sai or worse with no explanation.
- Both are correct against these bots, and neither is a general rule against people.
- **Fix:** correct the table. Add a "Cách khai thác" line per bot under its weakness or in the review:
  - Hay bluff: "Call rộng hơn; raise lại cũng lời vì bot bỏ phần lớn tay bluff."
  - Call air: "Check để bot tự bluff rồi call hoặc raise. Người thật ít bluff river hơn thì nên bet tiếp turn."

### P-4 (minor; copy) The floater in the BB cannot "bet cướp pot ở turn"
There is no lead into the last aggressor, so after calling a c-bet in the BB it checks the turn automatically and can only steal on the river, after
the turn checks through. **Fix:** "Call flop với cả tay rác, rồi bet cướp pot khi bạn check (ngồi BB thì chỉ ở river)."

### P-5 (minor; copy) Over-folding to a 3-bet is too small to notice, yet it moves the advice a lot
Fold to a 3-bet goes 62 > 66 % (btn40) and 60 > 64 % (co30), because only calls gaining under 1bb are cut. The best answer still jumps from 16 to 70 %
3-bets and jams, as many hands were near break-even: 32s 3-bet is -0.19 > +0.24bb, and folding it is graded an inaccuracy.
**Fix:** say in the copy that preflop the flaw shows mainly in the BB. If the flops are ever rebuilt for another reason, raise `below` for `vs3bet` to
about 2; I have not measured that value.

### P-6 (minor; copy) Flop exploit losses against the bluffer are too low, not only "simpler"
See the cross-check: 12.5bb in the file, 16.6bb live. For some draws the direction flips: 9c8c6d with 4h Kh, calling a check-raise is -2.80bb in the file and
+5.69bb live. `docs/BOTS.md` notes the simpler turn, the page does not. **Fix:** add to "Cách chấm": "Điểm khai thác ở flop tính với turn và river
đơn giản hơn lúc chơi, nên có thể thấp hơn thực tế."

### Not settled
The same live check on the 3-bet pot root shows a gap even for the GTO bot: bet minus check is +0.06bb in the file, -1.71bb live. This may be the extra turn
sizes or my rough estimate, so I do not call it a bug. The folder's extra loss relative to that control agrees (-3.2 against -3.4bb), so P-1 stands.

## 4. Copy that is right
The two grades, "Hai điểm có thể ngược nhau", "không phải số liệu người chơi thật", chipEV without ICM and "Preflop chỉ tính lỗi preflop của bot" are honest and
clear. Not letting solver frequency turn an exploit loss into "best" is also right.

## Ideas
- Show the bot's own response in the review ("bot này fold 61%, solver 42%"): it explains an exploit better than the weakness sentence.
- After a session, one line per bot: which exploit the player missed most often.
- Per-seat skews, so that the floater in the BB can be tuned apart from the one on the BTN.
