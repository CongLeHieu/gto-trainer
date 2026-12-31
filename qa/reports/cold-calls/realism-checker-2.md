# Realism check, round 2: cold calls, squeezes, BB overcalls

2026-12-26, build on port 4177 (grid 9c409b3253), Chromium 1280x800, 8-max, BB ante 1bb, open 2bb. 19 drill hands decided one by one with
`table.cjs` (15, 20, 25, 40, 60bb; 18 chipEV, 1 ICM), one more dealt by script until a premium hand came (`qa/scripts/rc2-prem.cjs`),
9 PokerStars hands pasted, 3 Study nodes read. Volume: the drill's own scorer over every dealt node at 15/20/25/40/60bb, 1342 nodes
(`qa/scripts/rc2-grades.mts`, `rc2-raiser.mts`).
Hands: T8o, J2s, 83o (BB overcall); A9o, KQo, AQs, AQo (open, squeeze); AKo (call, squeeze); T2s, A8s (vs open); 44, AKs, JTs, KK (vs 3-bet);
K2o, Q7s (SB limp, raise); 52o (BB vs limp); ATs (cold jam); 44 (squeeze, shove).

## Round 1 findings

| Finding | State | Evidence |
|---|---|---|
| R-1 aces squeezed small "Sai nặng", 59bb jam best | closed | Study 60bb, UTG open, UTG+1 call, BB, AA: Squeeze 10bb is "tốt nhất". Scorer, 15-60bb: AA/KK/QQ/AKs/AKo raised small lose 0 in all 60 BB spots printed from 25bb up |
| R-2 BB calls behind a caller graded as errors | closed for the grade | The calls listed in round 1 (22, 54s, 76s) now cost 0 at UTG + UTG+1; BB folds 60% there at 60bb (was 83%), 59% at 25bb (was 78%). T8o and J2s calls "Chuẩn". See the question below |
| R-3 no small 4-bet over a squeeze, not said | closed | Note beside the buttons in the drill and in Study at 60bb |
| R-4 import grades any own size | partly | Squeeze to 4 and 20bb, 3-bet to 4bb: "không chấm", with the usual size. The hero's 4-bet is still not checked: R2-3 |
| R-5 wrong import texts | closed, new slip | 4-bet over a squeeze: "Lời giải không có 4-bet nhỏ ở đây". Footer: R2-5 |
| R-6 note on middle-seat 3-bets | closed | "bàn thật họ còn call hoặc 4-bet nhỏ được" shown (BTN vs UTG, 25bb) |

## Decision table (what changed or was not covered in round 1)

| Decision | Real table | App | Verdict |
|---|---|---|---|
| BB behind open + call | fold, call, squeeze, all-in | all four; 15bb no small squeeze, said | good |
| Opener or caller vs squeeze, 60bb | fold, call, 4-bet, all-in | no small 4-bet, said | acceptable |
| Opener or caller vs squeeze, 20-25bb | fold, call, all-in | the same | options good; grade R2-1, R2-4 |
| Opener vs 3-bet, 60bb | fold, call, 4-bet, all-in | all four, one size | good; text R2-1 |
| SB limp vs BB raise, 60bb | fold, call, limp-raise, all-in | fold, call, all-in; nothing said; graded | missing (R2-2) |
| BB vs SB limp | check, raise, all-in | all three, no fold button | good |
| Cold all-in | fold, call | the same; who is behind is said | good |
| Imported 4-bet of any size | size matters | graded as the one size, no note | misleading (R2-3) |

Pot, price, all-in amount, order of play and dead blinds were right in every hand. Recounted: cold jam 25bb into the BB (24 behind) = 28.5bb,
23 to call, 45%: the chip that cannot be matched is left out. SB squeeze 10bb over UTG and HJ = 16bb, 8 to call.

## Findings

### R2-1 major: "gần như ngang nhau, chênh lệch nhỏ hơn sai số" is said of options several bb apart
- Seen: 20bb, HJ open, CO call, BTN squeeze 6.5bb, AKs, Call. "Ổn", loss 0.00, that sentence, and right under it Call +5.71bb, All-in +9.67bb.
  Also KK, UTG vs SB 3-bet at 60bb: 4-bet +12.85, Call +15.04. Study, 60bb, "Open, gặp squeeze", AKs: Call +8.61 "cũng ổn", All-in +11.75.
- Size: 674 hand-and-action cases at dealt nodes have a gap over 1bb, 368 over 2bb, 75 over 5bb (vs 3-bet 112 / 49 / 6, opener vs squeeze
  362 / 200 / 49, caller vs squeeze 200 / 119 / 20). Largest: AA calling a squeeze at 20bb, 8.96bb.
- Cause: the premium-hand rule in `modelDoubt` gives loss 0 whatever the gap, and shares `BLUR_NOTE` with the real near-ties.
- Not claimed: that these grades should be "Sai". Slow-playing AA or KK is normal. Flatting AK for a third of a 20bb stack is less so.
- Fix: a separate sentence for this rule ("Mô hình thích X hơn; ngoài đời cả hai đều là cách chơi bình thường với tay này nên tính là ổn").
  For AK at 20-25bb facing a squeeze or 3-bet, consider "Hơi lệch" for the call.

### R2-2 major: no small limp-reraise for the SB, and nothing says so
- Steps: drill, "SB limp, gặp raise", 60bb. I had Q7s: Fold, Call, All-in 60bb. No note. The Study node has none beside it either; only the
  folded text "Vì sao xấp xỉ?" mentions it. The hand is graded.
- Real table: after limping, the SB re-raises small (about 8-10bb) with strong hands and bluffs. The model puts 13% of the limps all-in for 60bb.
- Fix: the same kind of note as for the squeeze, from the depth where such a raise fits, in the drill and in Study.

### R2-3 major: the import grades any own 4-bet size as the standard one
- Steps: 60bb, UTG AKs opens 2bb, BB 3-bets to 8bb. 4-bet to 14bb (the minimum), 18bb and 34bb (57% of the stack) all give "Ổn", 0.00bb, no size note.
- The size check added for R-4 sits after the branch for re-raised pots returns (`src/lib/hhAnalysis.ts`), so it never sees a 4-bet.
- Fix: the same 30% rule against the solution's 4-bet size.

### R2-4 minor: at 20-25bb all-in over a squeeze is marked "Sai" on very thin squeezing ranges
- Seen: 20bb, LJ open, HJ call, SB squeeze 6.5bb, AQs, All-in: "Sai", 0.97bb; best Call. Many players shove here without thinking.
- The filter that keeps pots out when the 3-bettor has too few hands (`after3bet`, `min3bet`) does not cover squeezes. Squeezing range in the dealt
  nodes: median 2.1% at 20bb (4 nodes), 3.5% at 25bb (25 nodes), where 1 and 5 nodes are under the 1.5% used for 3-bets. At 40 and 60bb,
  6 and 11 of 56 are under the 4% used there.
- "Sai" or worse for the all-in at 25bb: AQo in 19 of 23 opener nodes, AQs 7 of 25, 99 11 of 24. Against such a tight range that can be right, so
  this is a question for poker-critic, not a proven error.
- Fix: apply `min3bet` to the squeezer's range in the four squeeze kinds.

### R2-5 minor: import texts
- 15bb, BB KK 3-bets to 5bb: "Lời giải không có 3-bet ở đây". It has one, all-in. Say "không có 3-bet nhỏ".
- The footer lists "4-bet trở lên" as not graded, while the 4-bet above is graded.

## For poker-critic
- The seat of the caller still moves the BB more than the price does. 25bb, UTG open: BB folds 32% with no caller, 59% behind UTG+1, 45% behind the BTN,
  0% behind the SB. Behind an SB caller he folds 0-3% at 15bb. The BB has position on the SB, which explains part of it. No outside solver used.
- 40bb: BB squeezes 44, SB who only called shoves: calling 29bb more is "tốt nhất" by 2.79bb (39% equity, 36% needed).

## Not checked
SB first in (not dealt to me), 30 and 50bb, 4-bet and 5-bet kinds by hand, "Gặp open shove", levels 1-4, phone width, 6-max, 9-max, heads-up, other antes and
opens, Study in ICM, GGPoker files, signed-in history. "Đấu bot" and "Giải tay đôi" excluded. Only one ICM hand.
