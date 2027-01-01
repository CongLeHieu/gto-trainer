# Realism 11: "Chơi cả giải" run-outs, and "Stack lệch" in a PKO

Commit 9c5d15b, preview 4177, Live 9-max. About 65 hands dealt on screen (20bb and 40bb "Đầu giải" on desktop, 10bb on a phone), 16 of them entered: slow-play, flop call and turn jam as a bluff, limp at 1.9bb and 7.5bb, 2.2bb open, 3-bet pot called, 11bb jam.
Plus crafted stacks (edited saved run) to force side pots, and 8 PKO decisions answered one by one (about 27 more by script).

**Verdict: not done. The heads-up all-in is fixed. The owner's complaint is still there with three players in the pot (R-1, R-2).**

## Decisions

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, small raises | fold, limp, raise any size, all-in | same; limp not graded, and it says so | ok |
| Facing an open / 3-bet | fold, call, raise any size, all-in | same | ok |
| Flop, turn, river, two players | check, bet any size, all-in; fold, call, raise, all-in | same | ok |
| Flop+, three players | same | same, not graded, and it says so | ok |
| All-in, two players | hands open, board street by street | same | ok |
| Hero all-in, two others still have chips | hero watches their betting street by street | flop, turn and river in one frame | **automatic, R-1** |
| Push/fold: call a short shove, another caller also has chips | flop, turn and river are played for the side pot | no turn, "không còn lượt cược" | **missing and misleading, R-2** |
| First in, whole table under 12.5bb | fold, limp, min-raise, all-in | shove or fold, graded; note beside the buttons | known gap, still graded |
| PKO "Stack lệch" | fold, call, raise, all-in | same or a note of what is missing | ok, one false note (R-3) |

## Findings

### R-1 major: hero all-in, the others keep betting, and the whole board appears at once
- Steps: hero UTG with 3bb, the rest 24-81bb, all-in, two or more callers. `manyWay` has no pause; `runOut` only runs when nobody can bet.
- Seen in 3 of 14 jams, sampled every 15 ms: 0 cards, then 5 cards and the result 0.7-0.9 s after the click. Example: "Bạn (UTG) all-in 3bb, CO call 3bb, SB call 2.5bb → Flop: check hết → Turn: check hết → River: SB bet 6.6bb, CO call 6.6bb". No sentence says why.
- In 3 more, the betting ended on the flop or turn: the board jumped to 3 or 4 cards with that betting already over, then the run-out was right.
- Fix: while the hero is in the pot and all-in, pause after every villain action and every new street, with Space to skip. Text: "Bạn đã all-in. Những người còn chip vẫn cược tiếp cho side pot."

### R-2 major: push/fold, the hero's side-pot streets are skipped and the reason is false
- Steps: table of 5bb and 12bb stacks. LJ shoves 5bb; HJ (12bb), BTN (5bb) and SB (12bb) call; hero in the BB with 12bb presses Call 4bb.
- Hero, HJ and SB each have 7bb left. At a real table they play the flop. The app deals the board and says "Pot này đã all-in, không còn lượt cược."
- Before the click it did say "Sau khi call, bài mở hết tới river: bản này chưa có cược thêm ở side pot." That line then disappears and the false one replaces it. This turn was not graded, because others had called first.
- From the code, not seen on screen: a call with players still to act shows the same note but is graded.
- Fix now: when two or more players still have chips, say "Bàn thật: bạn và HJ, SB còn chip nên còn lượt cược. Bản này chưa có, nên chia luôn board." Real fix: hand the pot to `tableHand.ts` from the flop, which already plays three players.

### R-3 major: PKO, new BB note contradicts the answer under it
- Note: "Ở BB khi đã có người call, lời giải này gần như không fold; bàn thật vẫn fold những tay yếu nhất."
- BB 39bb, UTG 20.5bb opens, UTG+1 calls, J9s. Answer: "Cả range ở đây: Defend 16.9% ... Fold 83.1%".
- Three such spots seen: fold 83.1 %, 18.2 %, 0.6 %. The note is true in one.
- Fix: show it only when the solution folds under about 5 %. Separately, `poker-critic` should look at the 83 % fold at a price of 17 %: it looks far too tight to me (my judgement, no published figure checked).

### R-4 critical by the scale (wrong rule), rare, older than this commit: two out in one hand, the shorter stack gets the better place
- Seen: hero 14bb and LJ 55.7bb out in the same hand: "Bạn (UTG) bị loại (hạng 963) → LJ bị loại (hạng 965)". In another, hero 14bb was 963rd, HJ 43.6bb 964th, SB 32.7bb 965th.
- The bigger starting stack must finish higher (TDA rule 22, which `finishHand` itself cites). `bustFinish` moves the hero past the busts at other tables and leaves his own table's places as they were.
- `qa/scripts/realism11-places.mts` (both busts forced, hero shorter, 20bb): hero placed above the bigger stack in 348 of 389 early, 288 of 386 near the bubble, 40 of 386 on the bubble, 0 of 400 at the final table. On the bubble 138 of 386 share one place, so the prize can be wrong too.
- Fix: draw the other tables' busts once, then place everyone at this table in stack order around them.

### R-5 minor: the reason reads as false when the hero is the one all-in
- "Bạn đã all-in, không còn ai có chip để cược với nhau." next to "UTG+1 17bb". Worst case: shown right after BTN bet 6.9bb with 49bb behind.
- Fix: "Bạn đã all-in và chỉ còn một đối thủ trong pot, nên không còn ai để cược." With three: "Bạn và CO đã all-in, chỉ còn HJ có chip, nên không còn ai để cược."

### R-6 minor: push/fold, reload during the run-out loses the hand
- After a reload at the flop the screen went straight to "Bị loại ở hạng 984/1,000", with no cards or board; the hand is only a line in "Diễn biến". With small raises the reload deals the run-out again, which is right.
- Fix: keep the finished hand and show its result after the reload.

### R-7 minor: push/fold run-out has no pot, and shows starting stacks
- "UTG+2 10bb shove", "BB 9.2bb đặt 2 call", no pot anywhere. The other mode shows "all-in" and "Pot 33.5bb". Fix: same two items here.

## Checked and right
- Two-player run-outs, preflop and turn, desktop and phone: about 1.1 s per street, hands open first, Space ends it.
- No leak: header, side panel and log stay as they were until the river. Leaving the view and coming back continues or shows the result, in both modes.
- Sums checked by hand: 33.5, 25.6 (split, 12.8 each), 76.7 (uncalled 12.4bb returned) and 24.8bb with a side pot; minimum raise 25 over a bet of 12.5; "phần bạn có thể thắng" for a 1.9bb stack.
- Multi-street hands come up and every street asks.
- PKO: bounty prices (38 %, 37 %, 36 %, 34 %), "Sau bạn còn người chưa hành động…", the cap at Hơi lệch and the SB note match the answer shown.

## Do villains fold too much to a small open?
No sign of it. `qa/scripts/realism11-opens.mts`, hero opens 2.5bb with any two cards:

| Stack, seat | Opens | All fold | Call only | 3-bet or all-in |
|---|---|---|---|---|
| 40bb UTG | 32 | 5 | 21 | 6 |
| 40bb BTN | 11 | 1 | 7 | 3 |
| 20bb UTG | 73 | 20 | 26 | 27 |
| 20bb BTN | 37 | 14 | 8 | 15 |

Small samples. If anything, 40bb UTG opens are called a lot.

How often there is only one turn: a tight-aggressive script had exactly one turn in 173 of 190 hands and saw 13 flops. Most of that is folding at a 9-max table, so the feeling in "chỉ được 1 action" will partly remain. The setup hint is honest, but could say that about 9 hands in 10 are one decision.

## Not checked
ICM stages and the final table on screen, PKO with ICM, antes other than the BB ante, real phones, reload in the middle of a side pot, production. No outside source was opened this round.

## What became of it (author)
R-1 fixed (`watched` in tableHand.ts: side-pot moves and streets one by one, reason on screen; test). R-2: the screen says the truth before and after; the betting itself is BACKLOG B-135. R-3: the note shows under 5 % folds; over 60 % another one says the BB folds more than players, and a call there costs Hơi lệch at most; the model is B-134. R-4 fixed (test, `realism11-places.mts` 0 wrong). R-5, R-7 fixed (words, pot). R-6 left: the hand is in the log after a reload.

## Second look (commit cec0d70)

**Verdict: OK to ship. R-1, R-4, R-5 and R-7 closed. R-2: wording closed, the missing side-pot betting stays open as B-135.** Same forced set-ups, on screen.

| Decision | Before | Now |
|---|---|---|
| Hero all-in, two others with chips | whole board in one frame | every move and street about 1.1 s apart, reason shown: ok |
| Push/fold, side pot after the hero's call | "không còn lượt cược" | true sentence during and after; still no turn: known gap |

- **R-1 closed.** 16 jams of 3bb, 7 with a side pot: no board jump in any. Example: flop, SB check, CO check, turn, check, check, river, SB bet 6.6bb (pot 17.6), CO call (24.2), then the hands. When a fold ends the side pot, the text changes to "trong pot chỉ còn một người có chip…", the uncalled bet goes back (17.6 to 11bb) and the run-out follows.
- No leak: opponents' cards stay closed while they can still bet; the side panel and header do not change before the end.
- Space in the middle of the side pot ends it at once (phone width). Reload there replays the same moves and the same result.
- **R-2 wording closed.** Before: "Sau khi call, bài mở hết tới river: bản này chưa có cược thêm ở side pot." During: "Pot 26bb. Ở bàn thật, bạn và những người còn chip vẫn cược tiếp cho side pot. Bản này chưa có phần đó nên mở hết board." When the hero is the shover it says "những người còn chip", and the line stays after the result. Still open with B-135: by the code, such a call with players yet to act is graded.
- **R-5 closed:** "Bạn đã all-in, trong pot chỉ còn một người có chip, nên không còn ai để cược."
- **R-7 closed for the pot** (26 and 26.5bb, checked by hand). Seats still show starting stacks; fine next to "shove" and "call".
- **R-4 closed:** `realism11-places.mts`, 0 wrong in all four stages.
- Heads-up run-outs in both modes: 3, 4, 5 cards about 1.1 s apart, Space works.
- **R-8 new, minor:** after the last call, check or fold of the side pot, "Những người còn chip vẫn cược tiếp cho side pot" stays for one more pause (1.1 s) though the betting is over. Fix: no such text when the street is over and no more betting can follow.

Not rechecked: R-3 on screen (only read in the diff), R-6 (left as it is).
