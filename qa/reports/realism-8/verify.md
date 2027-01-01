# Realism round 8: check of the fixes

Checked 2027-01-01 on d631c38, build on :4173. `src/` unchanged. Vietnamese texts are quoted from the screen or the source.

**Verdict: the false bounty note, the bounty price and the settings bug are fixed. No wrong pot or price in 356 replayed questions. Still open: one stale text, one missing note, and Fold is still rarely right where a bounty is open.**

## Findings

| Id | Status | What I ran |
|---|---|---|
| R-1 false note facing a 3-bet | fixed | `uneven-vs3bet.mts`: note shown at 4,451 of 8,937 nodes, 0 of them with a 3-bettor who covers the hero (was 3,509) |
| R-2 / P-5 Fold never right | partly | Clear folds are dealt (T4o, 92o, K5o). Fold is best in 18 of 147 questions with an open bounty, against 70 of 152 in the others |
| R-3 call of a shove with players behind | mostly | Seed 604 BTN defends 44% (was 100%), seed 603 SB 41% (was 100%), seed 107 LJ 20% (was 61%). At 12 seats of 3 tables the app folds as often as the bounty solver or more, or at most 5 points less. A call is still graded as heads-up; only the fold is softened, and no note says so before the answer |
| R-4 / P-2 hero is covered | partly | Note and soft grade appear in open pots. Nothing when the hero faces the all-in of a player who covers him (V-2) |
| R-5 missing raises | fixed | "raise nhỏ hơn" seen at freezeout seed 5. The small 4-bet note comes from 40bb up, called directly |
| R-6 satellite bubble stops | fixed by text | No question after 16.9s, then a message that names the cause and what to change. Nothing warns before the start |
| R-7 "1x = 0bb" | fixed | Every seat shows its bounty in bb; 4 players left: 1x 0.05-0.1bb, seats 0.35-1.25bb. The exercise is not offered heads-up |
| R-8 settings in a running push/fold drill | fixed | `uneven-b93b.cjs`: the next hand is Bubble, the current hand stays |
| R-9 no decision | fixed | Seeds 603 and 604 now fold 34-77%. The limit is 97% |
| R-10 / P-7 limits of the draw | fixed by text | Line in the exercise's description (read in the source) |
| R-11 price with the bounty | fixed in chipEV | "cần khoảng 45% ... Tính cả bounty của SB: cần 39%": 12.5 / 32.5 = 38.5%, right. ICM has no second number |
| R-12 phone | mostly | iPhone 13: cards, Fold, Call and 3-bet are on the first screen, notes below. The fourth button (All-in) is almost hidden behind the bottom bar |
| P-1 bounty price | fixed | `poker-uneven-bounty.mts` against the critic's price: mid 0 combos flip, bubble under 1%, final table 5%, none by more than 0.5bb |
| P-3 SB flats | fixed to 25bb | SB 11bb against CO: folding the 184 disputed combos costs 0. The range line still shows Call 30.7%. SB 30bb not covered |
| P-4 BB over-folds | fixed to 15bb | Calls within 0.5bb cost nothing. Small charges stay on 65o, 64o, 54o, 53o, 43o (0.13-0.47bb, which looks like the rags exception). The range line still shows Fold 38.5% |
| P-6 few re-shoves | fixed | Hero at 14bb or less facing an open: 186 of 3,000 in mid (was 98), 265 at the bubble |
| P-8 short stacks | fixed near the money | Seats under 10bb: bubble 11%, final table 9%, mid still 4% |

Fold band (`uneven-foldband.mts` chipEV, 5 tables from seed 40): beyond the limits the solver with bounties also folds 99.6% (facing an open) and 100% (first in).

## The new bounty value in the other views
Push/fold, stacks 16/11/20/14/9/12/25/8bb, GG 1,000 players, 50% PKO (`uneven-pfcheck.mts`; "shove" = UTG, then BTN):

| Stage | 1x bounty | chipEV shove, no bounty / bounty | ICM shove, no bounty / bounty |
|---|---|---|---|
| Early (average 80bb) | 20.0bb | 14, 42% / 100, 63% | 14, 41% / 98, 61% |
| Mid (average 40bb) | 5.8bb | 14, 42% / 38, 56% | 14, 41% / 22, 51% |
| Bubble (average 28bb) | 1.5bb (ICM 1.1) | 14, 42% / 18, 46% | 14, 33% / 12, 22% |
| Final table, 8 left | 0.08bb, average 11.2x | 14, 42% / 15, 42% | 13, 37% / 12, 32% |
| Heads-up | 0 | 67% / 67% (SB) | 68% / 68% (SB) |

- Bubble and final table chipEV move slightly and in the right direction. Heads-up 0 is right: the winner takes both bounties.
- Mid chipEV is very wide from some seats (HJ 14bb shoves 83%). I had no published chart to compare with.
- ICM near the money: a bounty makes openers shove **tighter**. The old value did the same, and more strongly (BTN 25% without, 20% now, 15% before, `uneven-pfold.mts`), so this is not new. It is B-128, and no text beside these ranges says so.
- Push/fold drill at the final table (14 hands, 3-7 left): 1x 0.09-0.25bb, and the one amount quoted in an answer agrees.
- Study and Bảng push/fold with seat stacks: "Bounty TB ≈ 1.83 bb (11.18× ...)", which matches the engine.

## New or still open
- **V-1 (medium, stale text)** `src/lib/glossary.ts:53` still says "app tính phần này bằng 50% giá trị vì chỉ nhận về sau". That part now counts 0. Fix: use the sentence from `MultiPushFold.tsx`. The only stale text I found in `src`.
- **V-2 (medium, rest of P-2)** PKO seed 604: LJ 13bb opened, BTN 29bb shoves, A6s, no note. At a real table BTN shoves wider for the hero's bounty. `heroHunted` leaves out calls of an all-in. Fix: one note and the soft grade for a fold there.
- **V-3 (medium, rest of R-2 / P-5)** Fold is best in 12% of the open-bounty questions against 46% elsewhere. Fix: deal more clear folds there.
- **V-4 (low, new)** Heads-up, Study and Bảng push/fold show "Bounty TB ≈ 0 bb (22.36× bounty khởi điểm) ≈ 0×" with no reason, which looks like a bug. Fix: "Heads-up: người thắng lấy cả hai bounty, nên bounty không đổi lời giải".
- **V-5 (low, rest of R-12)** All-in button behind the bar on iPhone 13 with four options.
- **V-6 (low, rest of R-3)** With players behind a shove, say before the answer that the call is counted heads-up.
- B-128 should also cover the push/fold views. B-129 stays open.

## Not checked
- KO events in the browser, early stage in the browser, 6- and 9-max, classic ante, saved mistakes, the ICM tab, the tournament run, custom drills.
- The soft grades were checked through the unit tests (24 passed in `uneven-stacks` and `b3-fix`) and the code, not by clicking each case.
- Study's "So sánh có ↔ không bounty" panel was not opened. GTO Wizard pages were not reopened; the reference is the critic's price.
