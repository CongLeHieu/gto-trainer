# Realism round 8: exercise "Stack lệch" (B-48b) and settings in a running drill (B-93)

Checked 2027-01-01 on commit 1fa0f36, build served on :4173. Nothing in `src/` was changed.

**Verdict: freezeout is sound. PKO is not ready: in most PKO questions Fold is never right, one bounty note is false, and light calls of a shove with players behind are graded as if the others folded. Satellite ICM stops with an error.**

## What was played
- Browser: about 45 questions (freezeout and PKO, chipEV and ICM, final table with 5 and then 2 left, satellite bubble; desktop and iPhone 13). No console or page errors.
- Engine: 537 questions, same code path as `prepareUneven`, dealt from fixed seeds. Pot and amount to call were recomputed independently in every one: **0 differences**.

| Setup | Seeds from | Questions | Fold is best |
|---|---|---|---|
| Freezeout chipEV, mid | 1 | 36 | 22 |
| Freezeout ICM, bubble, SB limp on | 200 | 103 | 51 |
| Freezeout ICM, final table, 5 left | 300 | 119 | 78 |
| PKO chipEV, mid | 100 | 34 | 4 |
| PKO chipEV, mid, SB limp on | 600 | 47 | 12 |
| PKO ICM, bubble | 700 | 91 | 21 |
| PKO ICM, final table, 4 left, SB limp on | 500 | 105 | 26 |
| Satellite ICM, bubble | 400 | 2 (184 nodes rejected) | 2 |

Repeat: `npx vite-node qa/scripts/uneven-realism.mts <event> <chipEV|icm> <stage> <limp|nolimp> <seed> <seconds> [players left]`. Each table gives up to 3 questions. The run is time-limited, so the number of questions varies with the machine; a seed always gives the same table and questions, but the cards can differ between runs.

## Decision types

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, UTG to BTN | fold, limp, raise any size, all-in | fold, one raise size, all-in | limp: said. Other sizes: not said (older gap) |
| First in, SB | same | with limp when the setting is on | OK, said when off |
| Facing an open | fold, call, 3-bet any size, all-in | fold, call, one 3-bet or only all-in | said when the small 3-bet is missing |
| BB facing open + call | fold, call, squeeze, all-in | same, or only all-in | said when missing |
| Facing a 3-bet | fold, call, small 4-bet, all-in | fold, call, all-in | **missing, not said (R-5)** |
| Facing a shove, players behind | fold, call, smaller re-raise, all-in | fold, call, all-in | **missing, not said (R-5)**; PKO grade unreliable (R-3) |
| Facing a shove, nobody behind | fold, call | fold, call | OK |
| Opened, then 3-bet shove | fold, call | fold, call | OK |
| BB facing a limp | check, raise, all-in | same | OK |

## Findings

### R-1 (high) Facing a 3-bet, the screen says you can win a bounty when you cannot
- **Repro:** PKO, mid, chipEV. `node qa/scripts/uneven-settings.cjs http://localhost:4173 notes`, question 2 of my run: hero UTG+1 23.5bb opened, BTN 40.5bb 3-bet to 6bb, everyone else folded. The note says "Bạn có thể ăn bounty của người ít chip hơn". BTN covers the hero and no one else is in the hand. (Browser deals are random; the node count below is fixed.)
- **Cause:** `bountyOpen` counts every seat after the hero (`p > r.node.hero`), also at `vs3bet`, where those seats have folded.
- **Size:** in 1,000 drawn PKO tables the note shows at 7,960 of 8,937 vs-3-bet nodes. At 3,509 of them (44%) the 3-bettor covers the hero (`qa/scripts/uneven-vs3bet.mts`).
- **Effect:** the false note also removes every folding hand from the deal and caps a too-loose answer at Hơi lệch.
- **Fix:** at `vs3bet` only test the 3-bettor. Count seats behind only for first in and facing an open. Add a test.

### R-2 (high) PKO: where a bounty can be won in an open pot, Fold is never the right answer
- **Repro:** any PKO run. 22 of 34 questions (seeds from 100), 22 of 47 (600), 50 of 91 (700) and 54 of 105 (500) are such spots. `unevenClasses` drops every hand that chips fold.
- **Real table:** from UTG a player still folds most hands in a PKO. Folding is the decision to practise.
- **Effect:** the player learns "never fold" in these spots and can rule out Fold before looking at the cards. The screen does not say that those hands were left out. The stated reason ("chơi rộng hơn một chút") does not cover clear folds such as 72o from UTG.
- **Fix:** deal clear folds again (for example, hands that trail by more than the largest plausible bounty gain) and keep only the doubtful band out. Until then, say beside the buttons that folding hands are not dealt.

### R-3 (high) PKO: calling a shove with players behind is graded as if the bounty were won heads-up
- **Repro, seed 604** (PKO, chipEV, mid, limp): LJ shoves 13bb, hero BTN 29bb, SB and BB still to act. 95o: Call +2.91bb (chips alone −4.41), so Fold is a blunder. The range line says Defend 100%.
- **Repro, seed 603:** UTG shoves 9.5bb, hero SB 26.5bb, BB behind. 96o: Call +1.99bb. Defend 100%.
- **Repro, seed 107:** UTG+1 shoves 11bb, hero LJ 12bb with five players behind. The app calls 61% of hands.
- **Cause:** `withBounty` adds heads-up equity × full bounty, and the players behind keep their chips-only calling ranges. At the seed 107 table, when UTG shoves 11bb, chips-only folding is 93 / 92 / 92% for HJ / CO / BTN, but the same exercise tells those seats to fold only 50 / 45 / 37% once the bounty counts (`qa/scripts/uneven-bounty.mts`). The two cannot both be right. With an overcaller the hero wins the bounty less often.
- **How sure:** the contradiction is measured; the true calling range is not. The app's own bounty solver calls wider still (fold 33% against the app's 45% for the 12bb LJ facing that UTG shove), but the docs already call that model unfit for grading, so it does not settle the point. With nobody behind, the arithmetic is right for the assumed shoving range.
- **Fix:** ask the bounty-adjusted call only when nobody is left to act (BB facing a shove, or the opener facing a 3-bet shove). Otherwise show it without a grade, with the reason on screen.

### R-4 (high) PKO: when the hero is covered, his own bounty is ignored and nothing says so
- **Repro, seed 108** (PKO, chipEV, mid): BTN 44bb opens, hero SB 21.5bb with 22. Best is All-in, +1.03bb, no bounty note. Browser: HJ 12bb with a 2.25× bounty (about 26bb) against a 45bb open, All-in graded, label "chipEV", no note.
- **Real table:** the covering player gets the hero's bounty, so he calls wider. The shove has less fold equity: light shoves lose value and strong ones gain. The same bounty also widens 3-bet shoves made by a player who covers the hero, which the vs-shove answers ignore.
- **Fix:** add a note whenever a player still in the hand covers the hero, for example: "Người nhiều chip hơn có thể ăn bounty của bạn nên sẽ call rộng hơn; bài này chưa tính." Soften the grade of light all-ins there.

### R-5 (medium) Two real raises are missing and the screen does not say so
- **Small 4-bet:** freezeout seed 1, UTG 56bb opens, BB 3-bets to 8bb. Options: Fold / Call / All-in 56bb, no note. Also final table seed 301 (CO 68.5bb).
- **Smaller re-raise over a short shove:** freezeout seed 5, HJ shoves 11bb, hero SB 57.5bb. Options: Fold / Call / All-in 57.5bb, no note.
- **Fix:** two lines in `pfdNotes`, for `vs3bet` without a raise and `vsJam` with an all-in.

### R-6 (medium) Satellite ICM at the bubble stops with advice the player cannot follow
- **Repro:** `node qa/scripts/uneven-settings.cjs http://localhost:4173 satellite`: first question after 20.5s, second at once, then after 17.4s the drill ends with "Không còn tình huống nào có quyết định thật … chọn thêm loại tình huống hoặc mức stack". This exercise has no such choices, and there is no "Thử lại".
- **Engine:** 2 usable questions against 184 rejected nodes. Rejecting is reasonable, because nearly everything is a fold there.
- **Fix:** say before the start that satellite bubble ICM has too few real decisions and point to the push/fold drill, or give this exercise its own message with a retry.

### R-7 (medium) Late in a PKO the bounty is shown as "1× ≈ 0bb"
- **Repro:** PKO, ICM, final table, 2 players left: "bounty 1× ≈ 0bb" beside seats with 7× and 21.5×. Engine seeds 503 and 505 (4 left): 1× is 0.2bb, which the screen rounds to 0. At 0.3bb it shows 0.5bb, 67% too much.
- **Effect:** a 33× bounty is worth about 7bb, but the player computes 0 or double.
- **Fix:** show each seat's bounty in bb, or print 1× with two decimals below 2bb. In ICM, label it "bb tương đương".

### R-8 (medium) B-93: in the push/fold drill on "Tự chọn", the notice promises a change that does not come
- **Repro:** `node qa/scripts/uneven-b93.cjs http://localhost:4173 "" pko bubble`. After question 2 the settings change to PKO and Bubble. The notice says "từ ván sau theo thiết lập mới". Questions 3 and 4 still show "Giữa giải (mid)", ICM without bounties.
- **Cause:** stage and PKO come from the drill's own config, which `applySettings` leaves alone.
- **Works:** Cấp 3 deals PKO from the next hand. The preflop drill and "Stack lệch" follow event and players left, keep the session rows, and keep the hand on screen.
- **Fix:** update stage and PKO in the running config when they came from the settings. Otherwise say which parts stay with the drill's Cấu hình.

### R-9 (medium) Some bounty questions have no decision
- **Repro:** seeds 603, 604 and 532: Defend 100%, Fold 0%, yet the question is asked. The 97% limit looks at each action alone, so Call 53% + All-in 47% passes. Seeds 502 and 533: Call 95.0% and 95.7%.
- **Fix:** facing a shove, test the share that does not fold, with a limit near 90%.

### R-10 (low) Limits of the draw that the screen does not mention
- The average stack is held to 18–30bb. With the settings at 40bb (mid) the ICM line says "các bàn khác theo stack trung bình 30bb".
- With ICM only the last three openers (CO, BTN, SB) are dealt, so the hero never opens or faces an open from early position.
- **Fix:** one line in the exercise's description.

### R-11 (low) The PKO price line stops at chips
- "cần khoảng 46% equity nếu chỉ tính chip" is correct, but the PKO skill is the price with the bounty. Example: call 13bb into 15.5bb with an 11.5bb bounty: 13 / (15.5 + 13 + 11.5) = 33%.
- **Fix:** add the second number where the hero covers the all-in player and nobody is behind.

### R-12 (low) Phone: the notes push the cards and buttons below the first screen
- iPhone 13, first PKO question (`/tmp/uneven-phone-pko-ask.png`): the screen ends at the notes, above the cards. On a hand with three notes the player scrolls before every answer.
- **Fix:** cards and buttons first, notes directly below.

## Checked and right
- Hand-checked prices: LJ shoves 13bb, hero CO: pot 15.5, call 13, 46%. SB 44.5bb shoves over a 17.5bb open-raiser: pot counts only 17.5 of it, call 15.5, 42%. BB 30.5bb shoves over a 12.5bb BTN: pot 16, call 10.5, 40%.
- Uncalled chips are never in the pot. The BB ante is taken from the BB's stack and the seat shows what is left.
- The bounty is added only when the hero has at least the shover's chips, and only to calls of an all-in. In the code the cover test uses stacks before the ante, which could be wrong by up to 1bb for the BB; the 1.5× stack rule keeps such pairs out of today's questions.
- Fewer players than seats: 5, 4 and 2 left give tables of 5, 4 and 2 with the right positions and blinds.

## Not checked
- Classic ante, no ante, 6- and 9-max, KO events, early stage, replay of a saved "Stack lệch" mistake, signed-in history, the timebank, and the custom and daily-plan drills under B-93.
- No comparison with GTO Wizard or another solver. "A strong player would dispute" is judgement, except where a number is given.
- Web sources were not reopened this round.
