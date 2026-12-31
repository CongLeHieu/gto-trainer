# Đấu bot on the newly solved flops: realism check

**Verdict: not ready.** Rules, chips, options and the flop play are right. The preflop grades punish normal plays (R-1, R-2) and the on-screen texts describe bet sizes and causes that are no longer true (R-3, R-4). None of this needs new flop solves unless the preflop model itself is changed.

Scope: btn40, co30, sb25, btn20. Not in scope: Giải tay đôi (flops still being solved), the temporary folder `qa`.
Preview http://localhost:4178, bot GTO. Percentages of hands are combo-weighted.

## Options at a real table against the app
| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, BTN / CO | fold, raise any size, all-in | fold, 2.2bb, all-in; the note says only these sizes | ok (open limp not offered: rare from these seats) |
| First in, SB | fold, limp, raise, all-in | all four, raise 3.2bb | ok |
| BB against a raise | fold, call, 3-bet, all-in | all four | ok; the grade is R-1 |
| BB against a limp | check, raise, all-in | all three (seen as the bot's options) | ok; the grade is R-2 |
| Opener against a 3-bet | fold, call, 4-bet, all-in | small 4-bet missing, said beside the buttons | ok |
| Facing an all-in | fold, call | both, price right | ok |
| Flop, turn: first to act | check, bet any size, all-in | solved sizes and own size; own flop size not graded, said beside the field | ok |
| Facing a bet | fold, call, raise any size, all-in | all, own size from the minimum raise | ok |
| Order, showdown | blinds first after the flop, all-in hands face up | the same | ok |

## Played by hand
| # | Screen | Hand | Checked |
|---|---|---|---|
| 1 | desktop | btn40, BB, K9o: call, check-call, own 3.5bb lead on the turn | pot 4.7 / 5.9 / 9.7, net +4.6: right; own size solved and graded |
| 2 | desktop | btn40, BB, Q6o: light 3-bet to 9bb | uncalled chips back, +2.7 right |
| 3 | desktop | sb25, SB, 33: limp, 5bb overbet into 3bb | limped pot 3bb, stacks 24 / 23 right; not graded, as announced |
| 4 | desktop | btn20, BB, Q5s against a 20bb shove: fold | price 18bb right |
| 5 | desktop | btn20, BB, Q8o: call, donk 1.9bb, turn all-in 14.9bb | pot 9.7, net +4.6 right |
| 6 | desktop | co30, BB, J2s: call, check, fold on A-A-T | right |
| 7 | phone | co30, CO, T7s: call a 3-bet, call the flop, turn all-in | 3-bet pot 19.5 / 25.9 / 32.3, net +16.9 right |
| 8 | phone | sb25, BB, 53o: call a 25bb shove | board dealt out, SB keeps 1bb, pot 49, kicker named, -25 right |
| 9 | phone | sb25, BB, K9s: call, check-raise | uncalled 6.2bb back, net +5.6 right |

One more hand (sb25, SB, AKo, raised, bot shoved 24bb: price 20.8bb right) was cut off by the machine restart before its review. No automatic action in any hand.

## Findings
### R-1 (major) Normal preflop plays are graded "Hơi lệch"
`qa/scripts/cc-bots-grades.mts`, `cc-bots-hands.mts` (the app's own grading function):
- **SB first in, 25bb: a small raise is graded wrong with 19.5% of all hands**: AKo, AQo, AJo, KQo and every offsuit ace. AKo: limp 100%, raise "loses" 0.16bb. T5s, 94s and Q6o are raised as "best".
- **BB flat call is graded wrong with 10.0% of hands at btn40, 10.7% co30, 12.8% sb25, 18.3% btn20.** At 40bb this includes AJo, AQo, 77 and 88. The review shows AJo call −0.99bb, before the softening of the grade.
- **SB with 33 at 25bb (hand 3, on screen):** limp and raise are both "Hơi lệch", only the 25bb shove is right. The review adds "Đừng học theo tần suất all-in ở đây". The page marks the player down for not doing what it tells him not to learn. The loss also enters his totals.

Smallest fix: where the best action is an all-in at 20bb or deeper (`deepJamBest`), a call, limp or small raise that beats folding counts as right, or is not graded, and stays out of the totals. For the SB first in, treat limp and raise as equal within about 0.3bb.

### R-2 (major) BB against an SB limp: trash is raised, good hands are not
sb25: check 51.6%, raise 38.4%, all-in 10.0%. 72o, 32o, 94o and T5o are raised 100% of the time ("tốt nhất"). K9o, QTo, JTs and 87s always or nearly always check. A raise with K9o (−0.34) or 87s (−0.31) is graded **"Sai"**; in all, a raise is graded wrong with 51.1% of hands. By my count of the range, more than half of the raised hands are offsuit trash.
At a table, raising K9o, JTs or 87s over a limp is a normal play, so the player learns the reverse. The likely cause is the fitted value of weak hands in a raised limped pot; I did not test that against a flop solve.
Smallest fix now: do not grade the raise at `vsLimp`, and say so beside the buttons. Real fix: check the raised-limp values of trash hands in the realization fit. That changes ranges, so the sb25 flops would need solving again.

### R-3 (major) Help text: wrong size in limped pots
"Cách chấm và giới hạn của bot" says "pot limp 50%". The buttons and the files have **33% and 75%** (hand 3: "Bet 1bb 33%", "Bet 2.3bb 77%"). `docs/BOTS.md` has the old 50% as well.
Fix: `PlayBot.tsx` "pot limp 33% hoặc 75%", and the same in the doc.

### R-4 (minor) Texts that still describe the old model
- Donk at 20bb: "donk nhiều hơn, có lẽ nhiều hơn thực tế". It is now **10.0%**, was 19%. Still above 30-40bb, but the warning is too strong.
- Not mentioned: in a raised limped pot (sb25) the **SB leads 43.6%** of flops into the BB who raised. This is the line that needs the warning now.
- "Vì nó đánh giá thấp phần chơi sau flop" (review, `PlayTable.tsx`): called pots are now measured. `docs/PREFLOP.md` §2.1 gives another cause: one value per hand cannot see that the calling range is capped.
- "thích 3-bet hơn call với đôi tầm trung": at 40bb 55, 77 and 88 are now mostly **all-in**, not a 3-bet, and AQo, AJo and KQo too.
- `docs/PREFLOP.md` §10, listed there as current: "SB folds 15–19%, limps 39–62%". At sb25 it folds 31.5% and limps 26.1%. `docs/BOTS.md`: donk shares 2.9 / 7 / 19%.

### R-5 (minor, model) Too many all-ins
BB all-in over the open: 10.5% at btn40, 14.2% co30, 23.6% sb25, 25.5% btn20. SB open-shoves 19.6% at 25bb; the only reference I have is 21% at 15bb (`realism-1/research.md`), and it should fall with depth. §2.1 admits the 15-25bb part. The page says it only in the review of the player's own hand, not where the bot shoves.
Fix: one sentence in the help text, "bot all-in preflop nhiều hơn người chơi thật".

## Frequencies
| | btn40 | co30 | sb25 | btn20 |
|---|---|---|---|---|
| Opener: fold / limp / raise / all-in | 50.0 / – / 50.0 / 0 | 64.5 / – / 35.5 / 0 | 31.5 / 26.1 / 22.9 / 19.6 | 58.5 / – / 27.2 / 14.4 |
| BB: fold / call / 3-bet / all-in | 14.0 / 65.8 / 9.8 / 10.5 | 25.0 / 58.1 / 2.7 / 14.2 | 25.1 / 47.1 / 4.2 / 23.6 | 30.4 / 41.4 / 2.8 / 25.5 |
| Lead of the caller out of position, raised pot | 3.1 | 4.3 | – (SB raised) | 10.0 |
| C-bet of the raiser (33% + 75%) | 72.4 | 74.1 | 82.3 (out of position) | 76.9 |
| BB fold / raise against 33% | 44.7 / 19.2 | 48.7 / 21.0 | 28.4 / 6.9 (in position) | 51.7 / 17.2 |

Believable: BTN c-bet at 40bb (reference about 75%), BB donk at 40bb (about 2%), higher on low connected boards, BTN 20bb open 41.6% (reference 42.5%, about a quarter of it all-in; here a third). All shipped flops used are solved to 0.30% pot. I have no reference for the BB's fold or check-raise shares, so they are measured, not judged.

## Not checked
River play and a normal showdown without all-in; an SB limp with the player in the BB on screen (R-2 is from the engine and the bot's review); flawed bots and Đối thủ ẩn danh; split pots; Giải tay đôi.
