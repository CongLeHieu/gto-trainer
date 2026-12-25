# T-11d poker-critic: heads-up mini-tournament

Scripts: `qa/scripts/t11d-critic-ranges.mts`, `qa/scripts/t11d-critic-match.mts`.
Not checked: any hand that sees a flop (files still being built), flop grades between two depths, the UI in a browser.
Statements marked "coach knowledge" are not measured here.

**Verdict: no critical finding.** Chips, effective stack, ICM claim and push/fold are right. 2 major (what the simplified tree teaches), 5 minor.

## Verified correct
| Check | Result |
|---|---|
| `stackBb = min(SB+1, BB)` | Real unequal game (`solveMultiPushFold`) vs the equal game used, 9 stack pairs from 1.2 to 75bb: jam and call % differ by at most 0.5 points; EV(jam) − EV(fold) by at most 0.03bb, on any hand (two solvers, each with its own tolerance) |
| All-in without a decision at 2bb or less | Jamming beats folding with every hand at SB 0.4 / BB 1.4 / BB 0.8, and still at SB 1.2 (worst hand +0.40bb). No real decision is taken away |
| Chip settlement | 192 push/fold and forced hands with unequal stacks (162 showdowns, 30 folds) against separate accounting: 0 mismatches (tolerance 1 chip) |
| No-ante HU Nash | 10bb: jam 58.4 %, call 37.2 % (published: about 58 / 37) |
| Push/fold with BB ante | Jam / call: 12.49bb 68 / 48, 10bb 74 / 56, 8bb 77 / 67, 5bb 87 / 96, 3bb 100 / 100. Wider than no-ante, as it must be |
| Switch at 12.5bb | SB EV +0.418bb with raises, +0.407bb push/fold: no jump |
| Seats | SB = button, first preflop, last postflop: right in the code and in the rules text |
| Heads-up chipEV = ICM | Right for any payouts: two places left, so prize equity is linear in the chance to win |

## Findings

### P-1 (major) Without a limp the SB is told to fold 23–32 % of hands, and the player is not told this is an artefact
`playGame`, rules text in `PlayMini.tsx`.
- Measured SB folds: 40bb 23.2 %, 25bb 27.0 %, 15bb 30.1 %, 12.5bb 30.1 %, 12.49bb 31.8 %. Folded at 12.5bb: J3o (45.3 % vs a random hand), T2s (44.9 %), 96o, J2o, T5o.
- With a 1bb ante a limp costs 0.5bb to play for 3bb: 16.7 % of the pot. Even if the BB raised 35 % of limps and the SB always folded then, 25.6 % would do. Hands with at least 35 % equity make up 26 % of all deals among the folds at 12.5bb (19 % at 40bb).
- Coach knowledge: with this ante, solvers that may limp play nearly every button, and limping is a large part of it at 12–25bb. A student who trusts the grades learns to over-fold the button, the most frequent heads-up decision.
- "small blind không limp" is stated, but only inside the closed "Luật giải" section, and without the consequence.
- **Fix now:** one visible line in Setup, and the same in the rules: "Bot và lời giải không có limp ở small blind. Khi đánh thật với ante, nhiều tay bị fold ở đây nên limp: đừng học theo phần fold của small blind." In the review of an SB fold / open add "(lời giải không có limp)". **Later:** a limp branch for n = 2.

### P-2 (major) The "Call 3-bet nhẹ" bot almost never shows its weakness, yet the header always names it
`bots.ts` `botPlays`, `drawOpponents`, `Header`.
- The normal 3-bet (9bb) exists only from 28bb effective (9 ≤ (S−1)/3). At 25bb and below the BB's only re-raise is all-in (32.7 % of hands at 25bb, AA included). There the bot only calls 15 % of its folds, against 60 % vs a normal 3-bet.
- Simulated matches (called pots checked down, or 25 % of them all-in) have on average 5.6–11.7 hands at 28bb or more. Half have the bot on the button, it opens 76 %, and the BB makes the normal 3-bet 12–20 %: well under one chance per match for a player who follows the solver.
- The header shows "Open xong bị 3-bet thì call với quá nhiều tay yếu" down to 12.5bb.
- **Fix:** leave `opensOnly` bots out of `drawOpponents` (four flawed bots remain, at most two are needed). Otherwise show under 28bb: "Stack này chỉ còn 3-bet all-in: bot call all-in rộng hơn solver một chút."

### P-3 (minor) The missing small 3-bet under 28bb is not in the rules
At 25bb the BB jams 24bb over 2.2bb with AA, KK, all Ax and 52s. Coach knowledge: real solvers also use a small 3-bet there. The rules name one open size and no limp, not this.
**Fix:** add "Dưới 28bb, 3-bet chỉ còn all-in."

### P-4 (minor) "Khả năng thắng tỉ lệ với số chip" needs its condition
`Summary`, `BOTS.md`, header of `miniTourney.ts`.
- It holds for equal skill. Simulated at 25 % of the chips: 24.9 % (BB 50), 24.1 % (BB 160), 24.7 % (BB 300), ±0.6.
- It is off for the next hand at very short stacks: 25 % of the chips at 2bb wins 30 % on the button and 20 % in the BB; 10 % of the chips at 0.8bb wins 16 %.
- Against a flawed bot, a better player wins more than the chip share, so the figure is an estimate.
- **Fix:** "Khi chỉ còn hai người và trình độ ngang nhau, khả năng thắng gần như tỉ lệ với số chip…", and call the column an estimate ("Cơ hội mất (ước tính)").

### P-5 (minor) Setup promises a push/fold ending that most matches do not reach
- Simulated: median 8–20 hands (regular) and 8–16 (turbo); on average only 1.3–1.7 hands per match under 12.5bb. The two bounds are crude: real postflop play is in between.
- With equal stacks push/fold starts after level 6: 60 hands regular, 36 turbo. The schedule is sane and matches end, but 10 and 6 hands per level play almost alike.
- **Fix:** "Stack ngắn dần; dưới 12.5bb chỉ còn all-in hoặc fold." If push/fold practice is wanted, make turbo 4 hands per level or start it at 25bb.

### P-6 (minor) "Blind và ante đã ăn hết stack ngắn" is not always literal
At exactly 1bb in the SB, 0.5bb is still behind; the all-in is right with any hand, but it is not forced by the rules.
**Fix:** "Stack ngắn chỉ còn tối đa 2bb sau khi tính blind và ante: all-in luôn đúng với mọi tay, nên hai bên tự all-in."

### P-7 (minor) "Cơ hội mất" is a sum and can be misread
"Tổng phần trăm khả năng thắng trận" adds percentage points over decisions; over a long match it can pass 100 %, and it is not "you had X % less chance".
**Fix:** "Cộng dồn điểm phần trăm qua từng quyết định; dùng để so các quyết định với nhau, không phải xác suất thua thêm."

## Ideas
- Heads-up limp tree (SB limp, BB check / raise / jam): the most valuable next step for this mode.
- Choose the starting stack (40 / 25 / 15bb), so short-stack play gets enough hands.
- After a match: SB and BB results separately (how often you opened and defended, next to the solver).
- A rematch against the same bot.
