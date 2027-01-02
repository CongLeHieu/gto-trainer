# Realism check, round realism-14 (B-137 all-in over a short shove, B-138 ties)

Branch HEAD d262252, build on port 4173. Sources: TDA rules 22 and 49-A (read on pokertda.com), `qa/reports/realism-1/research.md`.

**Verdict: not ready. Two major findings (R-1, R-2) are in the new second turn; R-3 is a wrong sentence there. R-4 is an unsaid missing option.** Cards, chips, pots, order of play, places, prizes and reload are right.

## Decision types

| Decision (all stacks under 12.5bb) | Real table | App | Verdict |
|---|---|---|---|
| First in | fold, limp, raise of any size, all-in | fold, all-in; "Bàn thật còn raise nhỏ (min-raise) và limp" beside the buttons | OK (said) |
| Facing a shove, nobody called | fold, call, raise of any legal size, all-in | fold, call, all-in | **R-4**: smaller raise missing and not said |
| Facing a shove and a call, or an all-in over it | the same | the same three, smaller raise said missing when the turn is graded | OK when graded, **R-4** when not |
| Second turn, the all-in over his call is a full raise | fold, call, raise if somebody has chips | fold, call, all-in | OK |
| Second turn, the all-in over is less than a full raise | fold, call only | fold, call, **all-in** | **R-1**: impossible |
| Second turn, grade | - | refused or explained with chips he no longer has | **R-2** |
| After the call, others have chips | bets on all streets | side pot played on, not graded, said | OK |
| Exercise "Gặp shove và call", all-in over his call | as above | as above, board opened without side-pot bets, said | OK except R-1 to R-3 |
| Equal stacks out in one hand | share place and prize | the same | OK |

## Findings

### R-1 (major, impossible): all-in offered after an under-raise
He has called the shove. Somebody goes all-in over it for less than a full raise. TDA 49-A: betting is not reopened for him, so he may only call or fold. The app offers "All-in lại" and plays it, and others pay it.
- Steps: 6-max, UTG 3bb, hero HJ 11, CO 4.2, BTN 12, SB 11, BB 12 (run `r14-realism-find.mts`, which writes the deals, then `r14-realism-screen.cjs <url> 390 ILLEGAL "All-in lại"`). UTG shoves 3, hero calls, CO all-in 4.2 (1.2 more; a full raise is 2), BB calls. Screen: Fold / Call 1.2bb / All-in lại 11bb. Log: "Bạn (HJ) all-in lại 11bb → BB call thêm".
- How often: 193 of the 319 second turns that offered an all-in, over 88 push/fold tables (`r14-realism-behind.mts`).
- Fix: in `resolveHand` (`src/lib/tourneyRun.ts`) keep the size of the last full raise, and after his first action set `canOver` only when `to - bet[j]` is at least that. `play/betting.ts` already has the rule. Add a test.

### R-2 (major, misleading): the second turn forgets the chips of his first call
`overcallSkip` and `checksDown` (`TourneyRun.tsx`) count his bet as `blind + toCall`. On the second turn it is `paid[hero] + toCall`.
- Turns that can be graded are refused with a false reason. 828 of 3,268 second turns (25 %) are refused only because of this.
  - Run: UTG 8.9 shoves, hero UTG+1 10bb calls, BTN all-in 14.2. He needs 1.1bb, his last chips, for a pot of 30.4bb. Screen: "không chấm: sau khi call, bạn và người khác còn nhiều chip để đánh tiếp ở side pot". He has none. Folding at a price of 3 % gets no grade.
  - Exercise: 0.2bb to call into 36.4bb; he folded; "không chấm" with the same reason.
- "Sau khi call, nếu còn người khác có chip thì ván đánh tiếp cho side pot" shows where no side pot can follow: 704 of 1,023 times (311 his own last chips, 393 nobody else has any). After the answer "Điểm này tính như không ai cược thêm sau flop" appears for the same reason.
- Fix: use `turn.paid?.[hero] ?? blind[hero]` in both places. Test: second turn, call is his last chip, gives `overcallSkip` null.

### R-3 (minor, wrong sentence): order of the calls in the second question
The prompt always puts "bạn call" right after the shove. Exercise: CO called before the hero in the SB, the log says "CO call → Bạn (SB) call", the question says "UTG shove 10.6bb, bạn call, CO call, BB all-in lại".
- Fix: put "bạn call" at the hero's place in the order of seats.

### R-4 (major, missing and not said; probably older than this branch): smaller raise over a short shove
Hero 11bb behind a 3bb shove may raise to 5bb or more. The app has only all-in, and the sentence about it needs a graded turn with somebody already in (`s.over && canOver && others.length`).
- A raise smaller than all-in existed on 35,345 first answers to a shove; on 22,711 nobody had called, so nothing is said. It is also missing on ungraded turns (seen in the R-1 hand).
- Fix: show "Raise nhỏ hơn all-in, bàn thật có khi được, ở đây chưa có." whenever `canOver` and such a raise is legal.

## Checked and right
- **Own referee** (`r14-realism-referee.mts`): 14,250 hands in the final version (9-max GG ante, 6-max BB ante, 8-max classic ante), random legal answers of the hero. Order, nobody passed over, price, pot, chips in front, side pots, split pots, chip total: no error except R-1. 12,450 hands without ante in an earlier version of the script: the only other flags were an SB against a BB all-in for less than the small blind, where there is nothing to decide. Ante and blind follow the app's own posting order.
- **Places:** 1,141 hands with two or more busts ranked by the stack after the ante, as TDA 22 says; equal ones tie.
- **Tie on screen:** two 6bb stacks out together at the final table: "đồng hạng", place 5, 34.41 buy-in = mean of 37.49 and 31.32. Out of the money the sentence is right too.
- **Second question at 390px:** buttons above the navigation, no sideways scroll; the same question after a reload and after leaving for Tra cứu and back. Fold keeps his call in the pot; both grades shown.
- **Side pot after a second call:** three hands played to the end, reload on the flop keeps the question.
- **Exercise:** 224 hands, no console error; one all-in over his call came up (fold answered), only the first answer is the exercise.

## Not checked
Calling at the second turn of the exercise; second turns under ICM on screen; PKO; satellites; the strength of the villains' ranges (poker-critic); a tie with busts at other tables hand for hand. No production check.

## Second look (HEAD c6d3ca6)

**Verdict: accepted. R-1 to R-4 are closed. One new minor finding, R-5.**

| Changed decision | Real table | App now | Verdict |
|---|---|---|---|
| Facing a shove, nobody called | fold, call, any legal raise, all-in | fold, call, all-in; "Bàn thật còn raise nhỏ hơn all-in, ở đây chưa có." | OK (said) |
| Second turn, full raise over his call, somebody has chips | fold, call, raise | fold, call, all-in; smaller raise said when legal | OK |
| Second turn, less than a full raise | fold, call | fold, call | OK |

- **R-1 closed.** Referee: 14,550 hands, 74 second turns, no illegal all-in, no missing one, no other error. Screen (HJ 11bb, CO all-in 4.2 over 3): Fold / Call 1.2bb. Of 3,178 second turns in `r14-realism-behind.mts`, 126 offer an all-in, none of them after an under-raise.
- **R-2 closed.** No refusal for a side pot that cannot exist, and the sentence about it never appears wrongly (319 times, all true). A call of his last 1bb at 3 % is graded on screen.
- **R-3 closed.** "HJ shove 9bb, CO call, bạn call, SB all-in lại 12bb"; "CO shove 5.6bb, BTN call, bạn call, BB all-in lại 18bb, BTN fold".
- **R-4 closed.** Shown on the first and the second turn. The flag agreed with my own rule on all 3,178 second turns; absent on screen where only 1bb is left above the shove.
- **Second turns without a grade: 462 of 3,178 (15 %)**, counted with the solution's ranges, before they are settled for the table: 404 because the ranges are wider or thinner than players have (`realRanges`), 58 because real side-pot betting is left.
- **Exercise, second turn called:** prompt, grades of both turns, log and "Câu tiếp" are right. It did not come up in 140 normal hands, so for this check the served script was changed in the browser to let more hands go all-in behind a call (`WIDE=1`, `r14-realism-drill.cjs`); one such hand in 32. This checks the screen, not the ranges.
- No console error; the second question survives a reload in all four hands.

### R-5 (minor, wording; from the code, not seen on screen): vague reason for the 404
When `realRanges` refuses, `gradeTwice` says "chưa có số liệu cho lượt này". The real reason is that the ranges are not ones players have.
- Fix: say "range của lời giải ở đây khác xa người thật nên không chấm".

Not checked: ICM, PKO and satellites on the second turn; the new defending ranges behind an all-in (`DEFEND`, poker-critic); production.
