# Realism check, verification of 74d919e

Preview on 4177, new runs on desktop ("Giữa giải" 30bb) and phone ("Bubble" 20bb). Eight hands decided one by one (4 desktop, 4 phone); after that some hands were raised or folded by a small loop only to reach a flop as the raiser. Engine: `realism9-nobluff.mts`, `realism9-verify.mts 3000`, `realism9-lead.mts`.

| Finding | State | Evidence |
|---|---|---|
| R-1 last calls against a villain who never bluffs | **closed** | In the volume run no call with a hand that beats half of all hands is graded wrong any more (before: 42 such mistakes for bets into two or more). Bets into two now hold 12-13% bluffs, into three 14-15% (before 0%). "gần 0%" is gone: "dưới 5%". On screen: desktop hand 2, 7 high calls 11.6 on the river: "Sai ... dưới 5% equity, call cần 30%", fair |
| R-2 note on a turn that is not graded | **closed in the code, not met on screen** | `askSolved` now shows the note away from the money only on the river or for an all-in call. Seen: the river note appears and that call was graded. I did not face a turn bet of this kind again |
| R-3 "Bet 22bb" for an all-in | **closed** | Phone, J9 as the raiser, all-in not in the solution: "Bạn chọn All-in 29.5bb. Đang giải flop…" |
| R-4 check not echoed | **closed** | Phone hand 2: "Bạn chọn Check. Đang giải flop…" for 10 s, then "Bạn Check" |

Also seen: "Bạn chọn Bet 1.8bb. Đang giải flop…" (desktop hand 3). A flop fold near the money was graded as the note announced (phone hand 2, "Chuẩn").

## New

### R-5, minor: heads-up, the reason speaks of a pot with many players
- **Where:** the hero leads a heads-up flop into the raiser, gets raised all-in and calls. Engine only, `realism9-lead.mts`, seeds 71353 and 72820 (every seat plays the rule of thumb). The path where the device cannot solve a street gives the same text.
- **Seen:** "không chấm: chưa biết đối thủ bluff bao nhiêu khi pot nhiều người", with two players in the pot.
- **Fix:** "chưa biết đối thủ bluff bao nhiêu ở đây".

## Not checked
- On screen: a last call with a bluff-catcher into several players, and the new reason "đủ giá theo chip, thiếu theo ICM". I did not meet either.
- The other reviewers' fixes (`callPrice` with several rivals, the grid stack against an all-in, ICM between the two prices): I read the diff but did not test them.
