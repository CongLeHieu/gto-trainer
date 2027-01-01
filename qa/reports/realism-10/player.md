# Player report, round realism-10

Build: local `dist/`, port 4174, signed out. Screen: phone 390x844 only (desktop not tested). Persona: tournament regular, one evening.
Played by hand, read and decided one at a time (31 hands + 1 replay): 5 push/fold, 5 "Gặp shove và call", 3 preflop, 3 from the leak drill, 9 Đấu bot (5 UTG – BB 40bb vs Bot GTO, 4 BTN – BB 40bb vs "Call quá rộng") + 1 replay, 6 in Chơi cả giải. No volume scripts.
On purpose: opened 82o and 32o UTG, called 43o, led into the raiser, jammed a river bluff, limped 62s, flatted A9s, called AJs light.

## Sessions

| Session | Got what I needed? | Note |
|---|---|---|
| (a) Plan + Gặp shove và call | Partly | Drills work and the pots add up; mistakes in "Gặp shove và call" do not come back (U-1), and the explanation has no equity (U-4) |
| (b) Đấu bot | Yes | Custom sizes graded on the turn, double grade vs the weak bot is clear, replay works. Older hands cannot be reopened (U-5) |
| (c) Soi hand | Yes | AJo folded in the BB vs an 11bb shove: −3.73 (chip), −7.24 (+ bounty), −2.96bb (ICM + bounty, 160 left). 10 hands with one leak gave "chủ yếu fold quá nhiều" and a Luyện button. The drill is another tournament (U-3) |
| (d) Sau flop | Yes | K72r: BTN bets 89% (77% at 1/3, 12% at 3/4); "7 trở xuống": 58%, from 2 flops only. Solved in 160 s (machine shared), then walked to the river |
| (e) Chơi cả giải, 165 left, 30bb | Yes | Limp, min-raise, sizes and all streets are there; what is not graded is said. Doubt about the price of trash opens (U-2) |

Did something decide for me? No case seen. The fast-fold option is off by default; the one hand passed without me was a walk in the BB, and it was reported.
Goal reached: yes, mostly. Satisfaction: 8/10.

## Findings

**U-1 (bug, medium) Mistakes in "Gặp shove và call" never come back for review.** Called 88 in the CO, graded "Sai −0.82bb". Hôm nay then says "Đang theo dõi: 0" and "Tay bạn chơi sai sẽ tự quay lại đây". Control: one wrong push/fold shove (Q2o) gives "Đang theo dõi: 1". The exercise says its answers count in the Kế hoạch luyện, and the weekly table did count them (9 push/fold decisions) while the plan row stayed at 4/15, also in the bar above the exercise. `player/a5.png`, `player/a7.png`

**U-2 (content, medium; for poker-critic to judge) Near the bubble, opening trash is almost free.** Chơi cả giải, 164 left, 150 paid, 30bb UTG, seven players behind: opening 32o is "Hơi lệch −0.26bb". Tra cứu (UTG 30bb, chipEV, equal stacks) says −0.66bb for the same open, and 82o UTG at 40bb in Đấu bot was "Sai −0.94bb". Same run: 87o UTG+1 raise 2bb "0% (ổn)"; T3o BTN 3-bet to 6bb −0.11bb. Stacks and model differ, so more folds under ICM may explain part of it, but the screen does not say so. A player reads it as "punting near the bubble is a small error". `player/e4.png`, `player/e2.png`

**U-3 (friction, medium) The drill made from my real leak uses another tournament.** The leak came from PKO hands graded by ICM + bounty with 160 left. "Luyện" deals freezeout, mid-stage (309, 400, 513 left of 1,000), "gần chipEV", and does not say that it differs. Calling ranges are not the same. Expected: the imported setup, or a line saying which setup is used and a way to match it. `player/c6.png`

**U-4 (friction, medium) "Gặp shove và call" does not say why.** Feedback gives the EV and "cần khoảng 26% equity nếu chỉ tính chip; ICM đòi cao hơn", but not my hand's equity nor the ICM requirement. The push/fold drill does: "44.2%; cần ≈ 46.8%". `player/a5.png`

**U-5 (missing-feature, medium) No list of hands played against the bot.** Only the hand on screen can be reviewed or replayed. "Quyết định tốn nhất" on Hôm nay shows bot hands and imported hands as plain text, with no way to open, replay or drill one. Cards are written "2h 8d" there, with suit symbols elsewhere. `player/b7.png`

**U-6 (bug, low) Stacks in Chơi cả giải are stale after the pot is won.** LJ jams 16.2bb, all fold, "LJ ăn pot", LJ shows "0bb" (next hand: 18.7bb). Same when I won with a bet: I stayed at 19.6bb. Đấu bot shows the right stack. `player/e2.png`

**U-7 (bug, low) Sau flop: "còn" is the bettor's stack, not that of the player to act.** "Lượt BB · pot 54.44 bb · còn 0 bb" above "Call 25.06 bb"; on the flop "Lượt BB … còn 34.85 bb" when BB has 36.8. `player/d5.png`

**U-8 (visual, low) Đấu bot on the phone: my cards are covered when the setup panel stays open.** Open "(đổi)", change something, press Ván tiếp: the panel stays open and the buttons that stick to the bottom cover my cards. `player/b3.png`

**U-9 (content, low) Wrong side-pot note.** Hero in the BB, shover and caller both all-in for less: "bản này chưa có cược thêm ở side pot". Nobody is left to bet against, so nothing is missing. Seen twice (A9s, AJs).

**U-10 (friction, low) Chơi cả giải review: streets after the flop do not show the options.** Flop and turn mistakes said only "Hơi lệch mất 0.20bb / 0.33bb"; the better action is only in the table further down. Đấu bot lists every option with its EV. `player/e4.png`

**U-11 (content, low) Small texts.** The beginner box says "bấm Bắt đầu drill" when the drill from the plan has already started and there is no such button. Soi hand heads the "ICM và bounty" result "Chấm theo ICM", without bounty. Sau flop says BTN bets least on "T, 9 hoặc 8" (62%) while the table shows 58% for "7 trở xuống" (dimmed, 2 flops).

Known limit that still matters for the goal: Soi hand grades preflop only.

## What would help most, in order
1. Put "Gặp shove và call" mistakes in the review list (U-1) and show equity vs required equity there (U-4).
2. Check, then explain, the price of trash opens near the bubble (U-2).
3. Drill the leak in the tournament it came from (U-3).
4. A list of played hands to open and replay, with the costliest decisions linked (U-5).
5. Right stacks after each pot and for the player to act (U-6, U-7).
