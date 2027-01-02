# Realism 15: B-130 (review of "Gặp shove và call") and B-131 ("Ván đã chơi với bot")

Build at http://localhost:4173, commit c72f482, signed out. Scripts: `qa/scripts/r15-*.cjs`, `r15-redo.mts`, plus the two shipped scripts at 390px.

**Verdict: not ready. 0 critical, 4 major (R-1 to R-4), 3 minor.** The replayed hand itself is right. The gaps are in what is counted and what the screen says around it.

## Decisions

| Decision | At a real table | In the app | Verdict |
|---|---|---|---|
| Review: behind a shove and a call | fold, call, all-in when he has more chips | the same buttons as the first time; "All-in lại" is offered and marked not graded beside the buttons | OK; see R-6 for the count |
| Review: stacks, line, pot, price, cards, board | the same hand | 8 of 8 on screen: same prompt and same result text; 118 of 118 in the engine | OK |
| Review: second turn after an all-in over his call | call or fold | never came up (0 of 45 hands on screen, 0 of 118 in the engine) | not seen live |
| Review after a change of settings | the format decides the answer | the old freezeout hand under a "PKO" or "Satellite" header | misleading, R-2 |
| Bot hand dealt again | same cards, flop, seat | same cards, marked as not counted | OK |
| Bot list: what was played | every decision, the full board, the result | only graded decisions, called "N quyết định" | misleading, R-4 |
| Match hands in the list | real stack | rounded to the 40bb or 30bb table | wrong number, R-3 |
| List during an unnamed session | no hint of the type | "Đối thủ ẩn danh", solver grades only, no replay button | OK, no leak |

## Findings

**R-1, major: a mistake repeated after midnight is not counted.** Leave the page open over midnight, then make the same mistakes again in the review (`node qa/scripts/r15-midnight.cjs`, 3 cards, clock moved).
All 3 answers are graded and saved, but the bar stays at 0/3 and the review ends at 0/3. Opening Hôm nay signed out re-reads the browser and shows "Xong".
Cause: `rowKey` in `src/lib/leaks.ts` takes session, hand, action and stacks. The replay has the same ones as the original, so `joinRows` drops it. Its comment "its stacks are new every hand" is no longer true.
From the code, signed in is worse: the account's rows are not read again, so the plan should stay at 0/3 and deal the cards again until a reload. Not tested with an account.
Fix: save a decision time (`spot.ms`) for this exercise, which is already in the key. Adding only `replay` to the key fixes the first return, not the second. Add a test.

**R-2, major: changing the tournament settings during a review leaves the old hands under the new header.** Start the review, "Đổi thiết lập giải", PKO, Lưu.
The header says "PKO", the hand keeps its freezeout stacks and has no bounties, it is graded "Chuẩn fold", and the next card is another freezeout hand. With Satellite the stage box says "Giữa giải" over the bubble hand.
In a PKO the right answer can be another one. `planRun.ts` itself says such cards wait until the settings are back; that check only runs at the start.
Fix: when the settings change, drop the hand and the cards `redoPlan` no longer accepts, and say that they wait. Or show the hand's own format beside it.

**R-3, major: match hands show the wrong stack.** Giải tay đôi, then the list in Đấu bot (`node qa/scripts/r15-list.cjs`).
A hand saved at 34.8bb is listed as "SB – BB tay đôi, 40bb", and one at 31.1bb as "30bb". Nothing says it was a match hand.
Cause: `botSpotLabel` uses the label of the nearest solved table and ignores `spot.stack`.
Fix: "Giải tay đôi · SB – BB, 34.8bb" from `spot.stack`.

**R-4, major: the list leaves out decisions and cards without saying so.** Raise, bet 3bb (free size) on the flop, call 5bb, call 28.8bb (`r15-free.cjs`).
The review says 2 decisions graded and 2 not graded, a loss of 39bb, and a 5-card board. The list says "2 quyết định", jumps from preflop to "Turn, pot 50.7bb", and shows 4 board cards. The result of the hand is nowhere.
Fix, smallest: "2 quyết định được chấm" and, in the intro, "quyết định không chấm không hiện ở đây; bài chung tới quyết định cuối được chấm". Better: save the number of ungraded decisions, the final board and the net result.

**R-5, minor: changing the stage drops the review silently.** The bar still says "Ôn 12 tay … 0/12" over new hands that do not count. The cards are not lost: the plan deals them again.
Fix: end the bar, or say the review has stopped.

**R-6, minor: "All-in lại" in a review leaves the card open without a word.** One card, all-in: "Lượt này không chấm", the bar stays at 0/1, and the next hand is a new one.
Not grading it is right. Fix: add "tay này vẫn còn trong kế hoạch".

**R-7, minor: wording of the list.**
- Unnamed and match hands have no "Chơi lại" and no reason is given.
- The list does not say it holds only the newest 500 decisions. From the code, the oldest hand can be cut in the middle.
- From the code, the loss against a bot with a weakness is against the best exploit, not against GTO. The list does not say so.

## Checked and right

- Half-way: another view and back shows the same hand; a reload goes on with the next card (1/12).
- Review answers stay out of the side panel (29/45 unchanged) and are saved as replays. After the last card new hands follow.
- Replaying a named hand in an unnamed session: the title names the right bot, and the session stays at 2 hands and its totals.
- At 390px the list has no sideways scroll, and no console errors appeared in any completed run.

## Not checked

- Signed in (account history, database limits). The largest record measured was 502 characters; the limit is 4,000.
- The second turn in a review.
- Sit & go, PKO and satellite reviews on screen: only in the engine.
- Match hands under 29bb.
- The bot list and the settings change at desktop width; the midnight, match and free-size runs were at desktop width only.

## Second look (commit c4847d6)

Scripts: `r15b-change.cjs`, `r15b-last.cjs`, and `r15-free.cjs` and `r15-bot.cjs` again. R-1 was run by the coordinator; here only its code was read.

**Verdict: R-1 and R-3 to R-7 are closed. R-2 is closed except for one path (S-1). 1 major and 3 minor findings are open.**

| Screen | Now | Verdict |
|---|---|---|
| Review, settings or stage changed on the screen, in another view, or after an answer | hand gone, bar gone, reason shown, cards wait in the plan; PKO refuses to start them | OK |
| Review left while its first hand is being dealt, settings changed elsewhere | the old freezeout hand under the PKO header | S-1 |
| Bot list | graded and ungraded counts, whole board, result, match stack, reason for no replay, limit | OK, except S-2 |
| Ungraded answer in a review | "tay này vẫn còn trong Kế hoạch luyện" | OK |
| Caller with nothing behind, at the seat (D-8) | only "call": no stack and no "all-in" | not fixed, S-4 |

**S-1, major (rest of R-2): a review left during its first deal keeps its old hands.** Start the step, go to Hôm nay before the hand is on the table, change to PKO, go back, "Bắt đầu luyện".
The bar still says 0/12, no note is shown, and the freezeout hand is dealt under the PKO header without bounties. Later cards follow it.
Cause: `stale` needs a hand or `busy`. Leaving sets `busy` to false with no hand, while `again` is still full.
Fix: count waiting review cards as dealt (keep that in the store), or run `redoPlan` on the current settings before each card.

**S-2, minor: a fold on the button is listed as "hoà".** Fold on the BTN with no blind posted: the list says "hoà", which at a table means a split pot. The table itself says "Bot thắng (bạn 0.0bb)". Seen on every BTN fold.
Fix: for a net of 0 after a fold say "fold, không mất chip", and keep "hoà" for a showdown. The record has to keep which one it was.

**S-3, minor: a finished review is called stopped.** Answer the last card, then change the stage: "Đã dừng ôn … Các tay chưa ôn vẫn nằm trong Kế hoạch luyện", while the plan says "Xong".
Fix: show the note only when cards are left, or the hand on the table is not answered.

**S-4, minor: D-8 does not show "all-in" yet.** HJ calls 8.5bb with his whole 8.5bb stack (AQo hand, 390px): the seat says "HJ / call". The "0bb" is gone and "all-in" is not there, so the screen now says less than before.
Cause: the seat passes both `allIn` and `say`, and `SeatOval` writes "all-in" only when `say` is off.
Fix: for such a caller use the text "call, all-in" in `act`, and check it on the screen.

Not checked: signed in, a second question in a review (never dealt), and the D-8 seat in the tournament run.
