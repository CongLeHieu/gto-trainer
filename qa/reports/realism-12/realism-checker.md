# Realism 12: side pots after a shove at short tables (B-135)

Commit c1ce603, build on port 4173.
- **On screen:** 56 side-pot hands watched to the result (1280px and iPhone 13 width, chipEV, bubble and four-handed ICM), from more than 200 deals. The saved run was edited to get the stacks; hero had 0.8, 2, 3, 7, 9 or 12bb.
- **Engine:** 6,000 random deals checked by a separate referee (own action order and own pot count), 1,582 with a side pot and the hero in it; about 840 more at three- and four-handed last tables.

**Verdict: not fit to ship as it is; fit once R-1 is fixed, and one sentence on screen is enough. The rules and the chips are right; no critical finding.**

## Decisions

| Decision | Real table | App | Verdict |
|---|---|---|---|
| Facing a shove, before the flop | fold, call, all-in, smaller re-raise | fold, call, all-in | smaller re-raise missing; the screen says so only on some graded turns (older gap) |
| Flop, turn, river with chips, no bet | check, bet any size from 1bb, all-in | same, free size included | ok, not graded, and it says so |
| Facing a bet | fold, call, raise, all-in | same; no raise after a short all-in that does not reopen the betting | ok |
| Who acts first | first live player with chips left of the button | same, all streets | ok |
| Hero all-in, others with chips | he watches every action | same, with a pause and "Xem luôn" | ok, one wrong sentence (R-3) |
| Hero folds after the flop | loses what he put in, keeps the rest | same | ok |
| Dry side pot, everybody folds to a bet | bet goes back, board runs out, cards open | same | ok |
| All-in on the blind, others play on | he can win only the main pot | same | ok (engine only, see below) |
| Showdown | all-in hands open, folded hands stay closed | same | ok |
| Bust places | more chips at the start finishes higher; equal stacks tie | first part right, equal stacks do not tie | R-5 |

## Checked and right
- **Chips:** total, pot on screen, price of a call, side pots, split pots, uncalled bets. No error in 1,582 + about 840 side-pot hands.
- **Count:** the preflop answer counts once and every later turn once, in every hand that reached its result. The script printed 3 "MISMATCH" lines: it counts one turn twice when it leaves the page. By hand they add up.
- **Reload:** at the first turn, at a later turn and during the run-out the same hand came back, without asking the preflop question again. After the result the count did not change.
- **Leaving:** 20 seconds in "Tra cứu" during a run-out: the hand finished and was counted. "Bỏ giải này" during a run-out clears the run and nothing comes back.
- **End of a run:** place and prize shown when the hero is out; about 125 wins at the last table, all first place (engine).
- No console errors. Buttons are visible at phone width.

## Findings

### R-1 major (misleading): the preflop call is graded as if nobody bets after the flop, and the screen does not say so
- Steps: hero BTN 12bb, LJ shoves 3bb, nobody has called. Above the grade: "Sau khi call, nếu còn người khác có chip thì ván đánh tiếp cho side pot." The hand is then played for the side pot, and below it: "Trước flop: bạn call Sai, tốt nhất là fold, mất 0.66bb" (`r12-realism-ui.cjs desk deep 8 1 cycle`, deal 10).
- The grade plays the board out without bets. `docs/TRAINER.md` §7 says this, the screen does not.
- The rule is also uneven. With one caller already in, the same 9bb behind gives "không chấm: ... còn nhiều chip để đánh tiếp ở side pot, và phần đó chưa được tính" (`overcallSkip`, limit 25 % of the pot). With nobody in yet the turn is graded.
- How often: hero BTN 12bb against a 3bb shove from the HJ, others 12bb, all 1,475 calls graded this way: 98 % lead to a side pot (the BB nearly always calls too), in a pot of 11.9bb on average, with 9bb behind. So it is the normal case. I did not measure how much the later betting changes the value of the call.
- Smallest fix: when the hero keeps chips, add to the grade (`PreAnswer` and `HandView`) "Điểm này tính như không ai cược thêm sau flop." Better: do not grade a call close to zero in that case.

### R-2 minor: after a side pot the preflop grade loses its explanation
- A normal hand shows the estimate, the equity he had and needed, and that ranges are approximate. After a side pot there is one line: "bạn call Sai tốt nhất là fold, mất 0.66bb". The punctuation between the grade and "tốt nhất" is missing too.
- Fix: show the same feedback text in `PreAnswer`.

### R-3 minor: "Những người còn chip vẫn cược tiếp cho side pot" when nobody can bet any more
- Steps: hero jams the turn, his only opponent with chips calls all-in. The sentence stays, with "Đang chia tiếp…", while nobody has chips (`desk deep 8 1 cycle`, deal 12). It also shows while one player only has to call or fold against the hero's jam, and no card is being dealt.
- Fix: in `watched()`, show it only when two others still have chips. Otherwise "Bạn đã all-in, chờ người còn lại trả lời."

### R-4 minor: wrong order in the story after the hero goes all-in over a call
- Steps: UTG shoves 3bb, LJ calls, hero HJ 9bb presses "All-in lại" (`r12-realism-over.cjs`, OVER 20).
- Shown: "UTG All-in 3bb, UTG+1 Fold, LJ Call 9bb, Bạn All-in 9bb, ...". LJ seems to call 9bb before anybody bet 9bb.
- Real order: LJ call 3bb, hero all-in 9bb, the players behind, then LJ calls 6bb more. In the engine 13 of 15 such hands read wrong; the chips are right.
- A caller who then folds reads only "Fold": his call is gone from the story (read in the code).
- Also: before the flop "BB Call 3bb" is the total with his blind, after the flop "Call 8bb" is what he adds. Hand histories write what he adds.
- Fix: in `sideStart`, list the first calls, the over-shove, then the answers, each with the chips added.

### R-5 minor (older than this commit): equal stacks that bust together do not tie
- Steps: hero 3bb and LJ 3bb both bust in one hand. Shown: hero 497th, LJ 496th (`desk short 6 3 cycle`, deal 6). `bustPlaces` gives the later seat the better place.
- Real table: same chips at the start of the hand, same place, and the prizes of the two places are shared. It matters only in the money. Equal stacks are rare in a run that was not edited.
- Fix: share place and prize when the stacks are equal, as is already done between tables.

## Not checked
- Hero all-in on his blind with others betting: 34 hands in the engine, none on screen. My screen script for that setup (0.8bb) stopped on its own timing error after one hand, in which he shoved 0.8bb and the others played on correctly.
- Reload between a villain's actions was tried only at the points above. PKO and satellite runs, real phones and other browsers were not tried.
- Whether the villains' ranges and bets are good poker: that is for `poker-critic`. Known items B-136, B-137 and ungraded multiway pots are left out.

Scripts: `qa/scripts/r12-realism-side.mts`, `r12-realism-final.mts`, `r12-realism-ui.cjs`, `r12-realism-over.cjs`.

## Second look

Commit e082eb8, new build on port 4173. 43 more side-pot hands watched to the result on screen (1280px and iPhone 13 width; chipEV, bubble, four-handed ICM), and 8,000 random engine deals, 1,956 with a side pot and the hero in it.

**Verdict: fit to ship.** One new minor sentence error (R-6).

| Finding | State | What I saw |
|---|---|---|
| R-1 grade ignores later bets | closed | All 22 graded answers in the first 29 hands end with "Điểm này tính như không ai cược thêm sau flop.", on both widths. The same sentence in `HandView` (he calls with chips behind, no side pot follows) did not come up on screen; I only read it in the code. |
| R-2 explanation lost | closed | Estimate in bb is shown, and for calls the equity he had and needed. Left over: the grade and "tốt nhất là" still run together ("Sai tốt nhất là fold"), and after "All-in lại" the line no longer says that call and all-in were not compared, as a hand without a side pot does. |
| R-3 wrong sentence while watching | closed during the hand | "Bạn đã all-in, chờ người còn lại." appears when one player is left. It stays for one pause (about 1 s) after he has answered. See R-6 for the result screen. |
| R-4 order of the story | closed | Engine: "UTG+1 All-in 5.5bb, UTG+2 Call 5.5bb, hero All-in 9.4bb, ... BB Call 8.2bb, UTG+2 Call 4bb". An all-in over a shove without a caller reads right on screen (3 hands). Over an earlier caller with a side pot: engine and unit test only, no such hand came up in 240 deals. |
| R-5 equal stacks | open, in the backlog as B-138 | older than this work |

- **Calls of the blinds:** SB "Call 2.5bb" and BB "Call 2bb" against 3bb, BB "Call 1bb" when he has 2bb left after the ante. Blinds, ante and the added chips gave the pot on screen in all 24 hands where the script could compare them.
- **Again right:** chips, pots, order of action, one count for the preflop answer (29 of 29), reload at every stage, leaving the page. No console errors.
- The referee script stopped in 4 deals with "Lựa chọn không hợp lệ". That is the script: it rounds its own bet above the stack (1.1bb with 1.075bb). The screen caps the amount.

### R-6 minor (new): the result screen says he is still waiting
- Steps: hero jams the river and gets his answer (`r12-realism-second.cjs desk jam`, deals 407 and 412; phone, deals 403 and 419). Seen in all 6 river jams.
- Shown under the finished hand: "Bạn đã all-in, chờ người còn lại. Vì vậy bạn không có lượt nào ở các street còn lại." There is nobody to wait for and no street left. With two opponents it says "Những người còn chip vẫn cược tiếp cho side pot" in the same place.
- Cause: `v.runout` keeps the last sentence of `watched()` when the hand ends on the river without `runOut()`.
- Fix: clear `runout` in `finish()` when the hero had his turn on the river, or show the note in `RunTable` only for a run-out.
