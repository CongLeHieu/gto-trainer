# Verify "Chơi cả giải" after the rewrite (realism-checker, 2026-12-25)

Verdict: the main fix holds. In every hand I played or simulated the player was asked whenever he had a turn. Two things are still wrong or misleading at the buttons with very short blinds (R-1, R-2), one street is still played for him without saying so (R-3), and "All-in lại" is graded as if it were a call (R-4).

## Decision table
| Turn | At a real table | In the app | Verdict |
|---|---|---|---|
| First in | fold, limp, raise, all-in | fold, all-in | accepted gap, stated on setup; >12bb (UTG-CO) and >20bb asked but not scored |
| SB, everyone folded, BB all-in for less than 1bb | call the missing 0.3bb, or fold | "All-in 10bb" or fold, scored | misleading, R-1 |
| Facing a shove that covers me | fold, call for less | same; price right | OK |
| Facing a smaller shove, players behind | fold, call, all-in again | same | OK; grading R-4 |
| Facing shove + call(s) | fold, call, all-in again if someone can answer | same, not scored, reason shown | OK; what follows a call is R-3 |
| Shove below 1bb, hero in BB with callers | check or all-in | check, all-in, fold | OK; fold is odd, R-7 |
| Shove below 1bb, BB also below 1bb | call a full 1bb | "Call 0.7bb" | wrong price, R-2 |
| All-in from the blind | no decision, showdown | same, explained; wins the main pot only | OK |
| Flop to river with chips behind | bet, check, fold | board run out | automatic, R-3 |
| Heads-up | button = SB, acts first | same; the 3-handed to heads-up change is right | OK |

## Findings
- **R-1 major, misleading: SB against a BB who is all-in on his post.** SB 10bb, BB 0.8bb: the buttons are "All-in 10bb (S)" and Fold, and no price is shown. The real choice is to call 0.3bb more into 1.3bb; only 0.8bb is at risk. The turn is scored as "shove" and the log says "Bạn (SB) shove 10bb". Fix: label "Call 0.3bb (C)", show the price, log "call". State `sbVsShortBB`, `verify-sb-vs-short-bb.png`.
- **R-2 critical by the role's scale (wrong number), but very rare: a short BB lowers the price for everyone.** UTG shoves 0.7bb, BB is all-in for 0.4bb: BTN is offered "Call 0.7bb"; he should owe a full 1bb, with the rest in a side pot. The engine takes the BB's actual post as the minimum bet. An independent pot model with a full 1bb price differs in 324 of 40,000 deals that I made deliberately short; with the app's price it differs in 0, so this is the only cause. Fix: use 1bb, not the BB's post, as the minimum bet to match. (Rule from my own knowledge, not in research.md.) State `price`, `verify-short-bb-price.png`.
- **R-3 major, automatic: after a call, live players with chips behind never play the flop.** UTG shoves 5bb, LJ (10bb) calls, hero BB (25bb) calls: the board runs out at once. At a table hero and LJ still play a side pot, 20bb against 5bb. In 1,500 simulated hands this was 51 of 689 showdowns (7%), 6 of them with the hero, who never called behind a caller there; he will meet it more often if he does. Neither the setup note nor the model notes say it. Smallest fix: beside Call / Check, when someone else has chips behind: "Sau khi call, bài mở hết tới river, không cược thêm". `verify-call-checkdown.png`.
- **R-4 major, misleading: "All-in lại" is scored exactly like Call.** LJ JTo against a 5.8bb shove with five players behind: "Chuẩn. all-in lại là lựa chọn tốt nhất", though the solver only knows call or fold. The two plays differ at a table when players are behind, and the "✓ tốt nhất" mark is coded for the Call button only. Fix: say "lời giải không phân biệt call và all-in lại", or do not score it.
- **R-5 minor: C on an unopened pot moves all-in.** BTN 10bb, only "All-in (S)" and Fold shown; pressing C shoves the whole stack, with no undo. A does nothing on a button that reads "All-in". Fix: S and A for all-in, C only when Call or Check is shown.
- **R-6 minor: a caller who folds to the hero's re-raise disappears.** UTG 0.7bb, six callers, hero all-in again: the log reads "UTG shove 0.7bb → Bạn (BB) all-in lại 15bb" and the six seats show "fold". Their calls did stay in the pot, but nothing explains why it grew. Fix: "LJ call, rồi fold".
- **R-7 minor: Fold is offered beside a free Check**, and F gives the hand up at once. Fix: hide Fold when there is nothing to call.
- **R-8 minor: "Pot" is only what the hero can win.** HJ shoves 33.8bb, hero has 20bb: the screen says 22.5bb, the chips on the table are 36.3bb. The price is right. Fix: "Pot bạn có thể thắng".
- **R-9 minor: the bounty line does not fit open shoves.** In a PKO, "giải thật call rộng hơn khi bạn loại được đối thủ" also appears after first-in all-in or fold. Fix: show it only when facing a shove.
- **R-10 minor, phone 390x844: with three actions, Fold wraps to a second row** below the first screen, even with the intro closed. Fix: keep the three buttons on one row.

## ITM, 45 players: closed for the random table
Freezeout, 7 paid: 14 of 14 drill spots said "còn 7/45 người, 7 giải được trả · ICM". The settings preset still gives 10 left and warns "Còn 10 người, 7 giải: chưa vào tiền".

## What I checked
- Browser runs from the setup screen: 20bb average (stacks to 36bb; out after 9 hands, 144th, 0.91 buy-in), final table turbo (24 hands, 5th, 18.75), hyper from mid on phone (3 hands, 446th, no prize). My scripted hero played loosely on purpose, so these runs are short.
- 14 more hyper final tables, alternating desktop and phone: best place 3rd, so none reached heads-up. Heads-up was played from stored states instead: 5 runs won there, 3 of them from three-handed.
- Pot recomputed from the seats on screen in the three setup runs: no mismatch. Chips conserved after every decision. The prize matched the payout table in the two paid runs; places followed the players left.
- Blinds 1.000/2.000, 1.250/2.500, 1.500/3.000, 2.000/4.000, 2.500/5.000. Reload in the middle of a hand: same cards and prompt (2 of 2).
- Pots, side pots, splits: 40,000 random deals against an independent model, no difference except R-2.
- Keys S, C, A, F, Space work apart from R-5. No console errors in the runs that recorded them; no sideways scroll.

## Not checked
Satellites, classic ante, 6-max and 9-max runs, two players busting with equal stacks, ITM drill in PKO, and the ITM drill on "Bàn của tôi" (it needs stacks per seat; I did not enter them).

Scripts: `qa/scripts/player-verify-*.cjs`, `qa/scripts/realism-verify-*.mts`.
