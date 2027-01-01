# Realism 13: push/fold under about 6bb with several callers (B-136)

**Verdict: not fit to ship.** R-1 breaks a whole screen and R-2 marks normal shoves as "Sai". The other findings can follow. At 2-5bb the new numbers hold up: answers look like a real table, and the chart, Study and the drill agree within about 0.3bb.

Build at http://localhost:4173, commit 54a61f2. Played on screen: 29 drill hands (chipEV, ICM, PKO, bubble, final table, set stacks) plus 25 instant folds, 2 imported hands, 4 hands of "Chơi cả giải", Study at 4, 7 and 8bb, the Nash chart.

## Decisions

| Decision | At a real table | In the app | Verdict |
|---|---|---|---|
| First in, UTG to BTN, 2-7bb | fold, limp, small raise, all-in | fold, all-in; the note says limp and small raise are missing | ok, but R-2 at 6-7bb, R-8 at 2bb |
| Facing a shove, hero has less | fold, call all-in | same | ok |
| Facing a shove, hero has more, players behind | fold, call, all-in | all three; the note says call and all-in are graded alike | ok |
| Call with players behind | others can still come in, side pots | counted under about 6bb; otherwise the note says they are not | numbers ok, card text R-3, R-6 |
| BB or SB closing the action | fold, call | same; price and blinds already in are right | ok |
| ICM / PKO | prize money, bounties of everybody covered | both counted | ok, text R-6 |
| Push/fold table | look up a range | the screen crashes | R-1 |
| Hand review, call of a shove of 4bb or less, players behind | fold, call | not graded, with a wrong reason | R-5 |
| "Chơi cả giải", 4-6bb table | fold, call, all-in, side pot later | all offered; side pot checked and bet on the river after the hero was all-in; pots right | ok |

## Findings

### R-1 BLOCKER: the push/fold table crashes at every stack tried
Steps: Tra cứu > Bảng push/fold > "Nhiều người" > "Giải" with the default 10bb. The view is replaced by "Đã xảy ra lỗi: Cannot read properties of undefined (reading '0')". Same at 7bb (twice) and 5bb (`qa/scripts/rc13-table.cjs`).
Cause: the solver returns n-1 push rows (the BB never opens). `realStrategy` loops to n and adds an `undefined` row; `worker.ts` now returns those rows, and `MultiPushFold.tsx:162` maps over them (`qa/scripts/rc13-rows.mts`: 7 rows in, 8 out, last one undefined). `origin/main` returned the solver's own rows, so this is new.
Fix: keep the solver's row count in `realStrategy` or the worker. Add a test on the row count, and let `smoke.cjs` press "Giải": it opens this view but never solves.

### R-2 MAJOR: at 6-7bb early seats are graded too tight, and the drill contradicts the chart
Steps: custom drill, 8-max, chipEV, everybody 7bb, UTG, hand A7o, press Shove (link from `rc13-noise.mts`). The card says "Sai, mất 0.36bb". The Nash chart (8-max, BB ante) says shove A7o up to 7.5bb. Study says -0.36bb at 7bb and -0.06bb at 8bb: the shorter stack is told to fold the better shove.

| UTG, 8-max, BB ante | 5bb | 6bb | 7bb | 7.5bb | 8bb |
|---|---|---|---|---|---|
| Hands the drill calls a good shove | 20% | 17% | 15% | 22% | 20% |
| Shove range the app gives UTG | 25% | 24% | 23% | 21% | 20% |
| A7o, shove - fold (bb) | -0.03 | -0.13 | -0.35 | +0.02 | -0.05 |

- The callers' ranges are too wide for this spot: UTG+1 to BTN call 14-17% against UTG at 7bb. When all seats answer each other (loop of `short-balance.mts`) they settle at 10-14%, and UTG shoves about 21%.
- A7o at 7bb, 100,000 deals: -0.24bb against the cut ranges, -0.08bb against the settled ones. A5o -0.34 and -0.14. KTo -0.21 and -0.07. None of them is a "Sai".
- Noise adds about 0.1bb here (R-4).
- Calls clash too: A4s in UTG+1 against UTG at 7bb is "Sai, mất 0.71bb" in the drill, but the range behind the chart calls it. Here the drill is right (-0.54bb settled) and the chart is too wide.

Fix: narrow `CALL_OF_SHOVE` at 6-8bb to the settled widths, or use the played-out node only where the solver's shove range was really cut (`off`), and blend into the solver's EVs between 6 and 8bb. Until then do not grade worse than "Hơi lệch" there. Check: no hand's EV should jump between 7 and 7.5bb (`qa/scripts/rc13-steps.mts`).

### R-3 MAJOR: the answer card of a short call gives no reason
Steps: drill, "Gặp shove", 4bb each, e.g. 77 in LJ against UTG. Before the answer: "cần khoảng 38% equity". After it, in chipEV, only three EV lines: no equity of the hand, no equity needed, nothing about players behind. Above 6bb the card still says "Equity của tay này ... cần ≈ ...". The short stacks, where the answer surprises most, lost the lesson.
Cause: `breakEven` is NaN for these nodes and `explainDecision` then drops the whole line, though `equity` is there.
Fix: show the hand's equity, e.g. "Equity trung bình ≈ x%, đã tính người sau có thể vào thêm; riêng với range shove của UTG ≈ y%".

### R-4 MINOR: "Sai số khoảng 0.05bb" is too small a number
16 seeds at the shipped 12,000 deals (`rc13-noise.mts`): standard deviation 0.03-0.06bb at 3bb, 0.04-0.10bb at 5bb, 0.05-0.15bb at 7bb. The shipped seed is up to 0.14, 0.25 and 0.26bb off on single hands. The grade limits are 0.05, 0.3 and 1bb.
Fix: more deals from 5bb up, or say "0.05-0.15bb" and widen the tie limit with the stack.

### R-5 MINOR: hand review refuses a spot the drill grades, with a reason that is not true
Steps: Soi hand, 8 players with 4bb each, UTG shoves, hero folds QJo in LJ. Result: "Có stack rất ngắn xen giữa: mô hình push/fold không cho người ngồi sau hành động tiếp nên không chấm". No stack is shorter than the others, and the model now does let players behind act. Drill and Study grade this spot.
Cause: `pushFoldBlind` in `hhAnalysis.ts` still refuses every call of a shove of 4bb or less with players behind.
Fix: grade it when the report has `many`, or correct the reason.

### R-6 MINOR: texts that forget the players behind
- "bạn thắng được tối đa 6bb" (HJ 3.5bb facing LJ 8bb, four players behind): each further caller adds up to 3.5bb. Fix: "nếu không ai vào thêm".
- PKO, BTN 5bb against CO 5bb with a 3bb BB behind: the Bounty line names only CO. The EV counts the BB's bounty too.

### R-7 MINOR: numbers credited to a solver that did not make them
- On played-out nodes "Solver call 87% / fold 13%" (K7o, +0.07bb) is a straight line through the EV gap (0.5 + gap / 0.2bb), not how often a solver calls. The RNG mode uses the same number. Study's legend says "% call của solver".
- Study still shows "Đã hội tụ: exploitability 0.0002 bb", which belongs to the one-caller solution. Only the folded list of assumptions says the node was played out.

Fix: with `many`, write "gần hoà EV" instead of a frequency, and replace the exploitability line with "chơi thử 12.000 ván".

### R-8 NIT: at 2bb "Bàn thật còn raise nhỏ (min-raise)" is not possible
A raise to 2bb is all-in there. Only the limp is missing. Steps: HJ first in with 2bb.

## Checked and fine
- **Prices and pots:** pot, price, blinds, antes, effective stack and "all-in" labels were right in every hand read.
- **Agreement:** outside UTG and UTG+1, chart and drill widths at 2-6bb differ by 0-9 points (most by 0-4); the largest clash on one hand is 0.33bb.
- **Study and drill:** same numbers for the same spot (A7o UTG 7bb: -0.36bb, called 75.6%, equity 31.7%).
- **Waits:** 0.05-0.07 s for the next hand at a normal pace. Answering at once, 25 hands at 2-5bb under ICM: 0.01-2.8 s, about 1 s on average.
- **Console:** no errors apart from R-1.

## Not checked
- Phone layout, RNG and speed modes, classic ante on screen.
- Push/fold table contents (R-1), including ICM.
- "Chơi cả giải" beyond four hands.
- No published solver (HRC, ICMIZER) was consulted: the reference for R-2 is the project's own balance loop.
- That `origin/main` does not crash was read from the code, not run.

# Second look (commit 33771f4)

**Verdict: fit to ship.** The blocker is gone and no answer checked is worse than on production. Three points stay open as follow-ups, R-9 first. The one thing that got worse is the wait (R-10).

| Finding | State |
|---|---|
| R-1 table crash | **closed**: 3, 5, 7, 10bb, ICM at 5bb, PKO and bubble ICM with stacks per seat all solve, no errors |
| R-2 6-7bb too tight | **closed for shoves**: A7o UTG 7bb is "Hơi lệch 0.11bb" (was "Sai 0.36"); good UTG shoves 25 / 23 / 20 / 22 / 20% at 5 / 6 / 7 / 7.5 / 8bb. Calls from 7.5bb: R-9 |
| R-3 no reason on call cards | **mostly closed**: both equities are shown; the two texts now disagree, R-11 |
| R-4 stated error | **closed**: see the Study text and docs; single hands still move about 0.1bb between runs |
| R-5 hand review | **closed**: QJo in LJ against a 4bb shove is graded "Chuẩn" |
| R-6 players behind | **closed**: "lúc này bạn tranh được", bounty line names CO and BB |
| R-7 solver credit | **partly**: R-12 |
| R-8 min-raise at 2bb | **closed**: only the limp is named |

Table widths: UTG 29% at 3bb, 25% at 5bb, 22% at 7bb, 17% at 10bb. Phone 390: answer card and ranges fit, no sideways scroll.

## Open

### R-9 MAJOR (already on production): calls behind a 7.5-8bb shove are graded in the wrong direction
UTG+1 facing an UTG shove, 8-max, BB ante, even stacks, chipEV (`qa/scripts/rc13-eight.mts`; "played" = settled ranges, 100,000 deals):

| Hand | 7bb graded / played | 7.5bb graded / played | 8bb graded / played |
|---|---|---|---|
| A9o | -0.47 / -0.63 | **+0.59 / -0.72** | **+0.37 / -0.74** |
| 44 | -0.30 / -0.20 | **+0.64 / -0.39** | **+0.53 / -0.45** |
| ATo | +0.22 / +0.28 | +1.32 / +0.10 | +1.16 / +0.08 |

Half a blind more turns a clear fold into a clear call. The chart folds 44 and A9o at 7.5bb and 44 at 8bb. The note beside the buttons admits that players behind are taken to fold, but the call is still graded best.
Cause: the node is played out only when the ranges are too wide or two callers are common; from 7.5bb neither holds, though 5-6 players behind still cost the caller about 1bb.
Fix: play out every call with players behind up to about 10bb (check where the two numbers meet), or do not grade where they differ in sign.

### R-10 MINOR: waits grew
- Answering at once, 16 hands at 2-5bb, ICM: 4.7 s on average, 12.3 s at most (first look: about 1 s, at most 2.8 s). With about 2 s of reading per hand: 0.1-5 s, once 9 s.
- Push/fold table: 11-12 s at 3-7bb, 15 s with ICM, 19 s with PKO and stacks per seat. Progress is shown, but it runs to 62% and starts again at 0%.
- Measured in a shared container (load 2-3); a phone was not measured.

Fix: settle the next hand while the player reads, show UTG's row first in the table, one progress bar.

### R-11 MINOR: price text and answer card contradict each other
A9o in LJ against a 3bb shove. Before: "cần khoảng 35% equity ... Sau bạn còn người chưa hành động, nên thực tế cần cao hơn mức này một chút". After: "trung bình bạn ăn 25.9% số chip mình tranh được → call có lời". A player reads 25.9% as less than 35%. With more callers the pot grows, so the share needed falls (here to about 24%); what must be higher is the equity against the shover alone.
Fix: give the share needed on the card ("cần ≈ 24%"), and before the answer say "equity với riêng người shove cần cao hơn".

### R-12 NIT: leftovers of R-7
- The drill grid and the Study legend of a played-out node still say "tần suất của solver" / "% call của solver".
- The table prints "Exploitability 0.0017 ... 266 ms" under settled ranges that took 12 s; both belong to the one-caller solution.

## Not checked this time
"Chơi cả giải", RNG and speed modes, classic ante, tables with FGS, a real phone.

# Third look (commit 77a64e9)

**Verdict: fit to ship.** No blocker and no major open.

- **R-9 closed up to 12bb.** UTG+1 behind an UTG shove, 8-max, BB ante, chipEV: A9o is now -0.63 / -1.03 / -0.98bb and 44 -0.30 / -0.46 / -0.34bb at 7 / 7.5 / 8bb. Grade and a separate play-out (100,000 deals) agree within 0.25bb at 7-12bb; the sign differs only for hands within 0.15bb of zero.
- **R-11 closed on chips.** 55 on the BTN against a 9bb UTG shove: "trung bình bạn ăn 41.2% ..., cần 39.2% để hoà vốn (nhiều người vào thì pot lớn hơn, nên cần ít hơn) → call có lời". The text before the answer now speaks of the equity against the player who bet. ICM and PKO: R-13.
- **R-12:** the drill grid is fixed ("tần suất ước lượng"). Study legend, table line and progress bar were not looked at again on screen.
- **"Chơi cả giải":** 15 hands in three runs, tables starting at 4-6bb up to 6-8bb. First question after 1.4-1.6 s, later ones at once; all had their grade when read 6 s after the answer. Pots, side pot (17.5 + 2bb), stacks left and places were right. Equity and need on the call cards fit the EV (AJs, 4bb: 51% against 35%, +1.8bb). Turns that cannot be graded say so beside the buttons. No console errors.

## Open

### R-13 MINOR: with ICM or PKO the call card still has no share needed
K9s in CO, 4bb, PKO, UTG+1 shoves 7bb. Before: "cần khoảng 38% equity ... (ICM đòi cao hơn)". After: "trung bình bạn ăn 25.8% số chip mình tranh được → call có lời", with no word on why 25.8% is enough.
Fix: always add "(nhiều người vào thì pot lớn hơn, nên cần ít hơn)", and the chip share needed marked "nếu chỉ tính chip".

### R-10 MINOR: waits are shorter, still felt
Same test as before, 2-5bb ICM. Answering at once: 3.3 s on average, 8.3 s at most (was 4.7 and 12.3). With 2 s of reading: 1.4 s on average, 4.5 s at most. First hand of a PKO drill: 10.5 s. Shared container; no phone measured.

### R-14 MINOR (not new): the same jump now sits at 12bb
Engine only, not seen on screen; random drills open early seats only up to 12bb (`OPEN_SHOVE_MAX_BB`), so it concerns Study, own tables and set stacks. UTG+1 behind an UTG shove (`qa/scripts/rc13-twelve.mts`), graded / played out: AJo +0.28 / +0.25 at 12bb, +0.75 / -0.42 at 12.5bb; 77 +0.30 / +0.41 and +0.65 / -0.20. The play-out uses ranges settled at that stack. The note beside the buttons says players behind are taken to fold, but a call is graded best.
Fix: when players behind are not counted, do not grade a call that wins by less than about 1bb, or play out deeper calls too.

## Not checked this time
Push/fold table, Study and phone layout after this commit, RNG and speed modes, classic ante.
