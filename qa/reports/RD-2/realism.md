# RD-2 realism: push/fold drill on the oval table (commit 06be0e3)

Read on http://localhost:4175 with Playwright: 39 hands through a checker that compares each screen with its own reading of the rules (2, 3, 4, 5, 6, 7, 8 and 9 players; first in and facing a shove; PKO; classic ante; 0.8bb stacks; custom drill; "Bàn của tôi" with a moving button), plus 4 hands of the default level 1. Widths 1280, 390 and 360. Pot, price and chips in front also recomputed on about 4000 random nodes in a script: the code matches its own definition on all of them (see R-1 for the definition).

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, not SB | fold, limp, raise any size, all-in | Fold / Shove | small raise and limp missing, said under the buttons: acceptable |
| First in, SB (heads-up too) | fold, limp, raise, all-in | Không shove / Shove | same, said under the buttons: acceptable |
| Facing a shove, hero covered or equal | fold, call (all-in) | Fold / Call | options right; the button does not say it is all-in (R-4) |
| Facing a shove, hero covers, nobody behind can answer | fold, call | Fold / Call | right |
| Facing a shove, hero covers, a player behind can answer | fold, call, all-in over it | Fold / Call / All-in lại Xbb | right; note says call and all-in are graded alike |
| Table: seat order, button, who holds cards | | clockwise, hero at the bottom, D on BTN (on SB heads-up), card backs only on seats still in | right on every hand |
| Table: chips, stacks, pot | | see R-1, R-2 | misleading when facing a shove |

## Findings

**R-1 (major, misleading) The pot in the middle is smaller than the chips drawn on the table when the shover covers the hero.**
Steps: "Bàn của tôi", stacks 45,12,28,8,60,19,33,15, hero seat 4, button 2, PKO. UTG+1 shoves 19bb, hero BB 8bb. Chips in front: 19 + 0.5 + 1 = 20.5 (plus 1bb ante), middle shows "Pot 9.5bb". Also heads-up: 17.5 + 1 in front, "Pot 8bb". It happened on 1154 of 2394 random call nodes.
The 9.5 is the part the hero can win and is right for the price (6 / 15.5 = 39%). But the oval now puts it beside the full shove with the bare word "Pot". The same word means all the chips when the hero covers.
Expected: the middle shows all chips in (21.5bb here), and the price line says "Pot bạn tranh được 9.5bb, call thêm 6bb…". Smallest fix: label the middle that way whenever it is capped.

**R-2 (major, misleading) The shover's chips are shown twice.**
Steps: any hand facing a shove, e.g. 7-max, UTG "14.5bb / shove" with a 14.5 chip in front. At a real table the stack is 0 / "All-in" once the chips are in. Blinds are also counted twice (BB "7bb" with 1 in front and 1 ante paid: 5 behind). The grey line "Stack ghi trước khi trả blind và ante" covers the blinds, not the shove.
Expected: stacks left behind, "All-in" for the shover. Smallest fix: replace the shover's stack by "All-in" and keep the grey line for the blinds.

**R-3 (major, unreadable) Seats cover each other with bounties and seat numbers, 8-9 players.**
Steps: "Bàn của tôi", 9 stacks 45,12,28,8,60,19,33,15,11, bounties 3,1,2,1,5,1.5,2,1,12.5, hero seat 4, button 2, width 360. With UTG shoving and hero SB, the BB label is printed over the word "shove"; KO of UTG+1, HJ and CO are covered by the next seat; the 11 chip touches "shove". Same kind of overlap at 390 with 8 players. At 1280 with 9 players neighbours overlap by 6-7px and the shove chip touches "shove". The bounty decides the call, so it must be readable. 8-9 players without bounties at 1280: no overlap; 9 players at 390: only the chips touch a seat.
Expected: no text over other text. Smallest fix: on narrow tables drop "ghế N" and put stack and KO on one line.

**R-4 (minor, was there before) "Call" does not say when it is all-in.**
Steps: 7-max, UTG shoves 14.5bb, hero HJ 11bb: button "Call (C)". The amount is only in the price line. Expected: "Call 11bb (all-in)". True for about half of the random call nodes (1189 of 2394).

**R-5 (minor, was there before) The note is wrong when the BB is already all-in on his blind.**
Steps: "Bàn của tôi", stacks 12,7,0.8,16,9, hero seat 2, button 2, Xoay button, third hand: CO shoves 9bb, hero SB 7bb, BB has 0.8bb, all in front. The note says "coi như những người sau bạn fold hết", but the BB cannot fold: a call is a 3-way showdown with a main pot. I did not check how the solver values that showdown.
Expected: do not deal the spot, or say the BB is all-in and do not grade it.

**R-6 (minor) The BB ante is not on the table.** First in, chips read 0.5 and 1 and the pot 2.5. The ante is only in the grey summary line, and the price line that used to sit here is gone. Expected: "Pot 2.5bb (có ante 1bb)".

## Checked and right
Call price and percentage; BB ante taken before the blind; classic ante taken from the shove (9bb stack, 8.88 in front); the "fold" seats; folded blinds stay in front; seat numbers and bounties follow their stacks when the button moves; the verdict names the chosen action, including "all-in lại".

## Not checked
ICM values of the verdicts, satellite spots, the replay of mistakes, the timebank, bounties at levels 2-5, and widths between 390 and 1280. A hero with 0.8bb gets no spot; the app says so and offers "Thử lại".
