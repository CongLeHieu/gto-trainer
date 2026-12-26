# Realism check: cold calls, squeezes, BB overcalls (B-47, B-49)

2026-12-26, branch build on port 4177, Chromium 1280x800 (one hand at 390x844). 76 drill hands read in the browser (72 chipEV, 4 ICM; 8-max,
BB ante 1bb, open 2bb), 9 PokerStars hands imported, about 10 Study nodes read. The drill hands were stepped by a script that prints the
screen and presses a random button (`qa/scripts/pfd-hands.cjs`): what the screen said was read hand by hand, the answers were not my own play.
Tables of the shipped grid: `qa/scripts/pfd-overcall.mts`, `qa/scripts/pfd-table.mts`; they use the app's own scoring functions.

## Options, decision by decision

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in | fold, limp, raise, all-in | no limp except SB; said on the screen | acceptable |
| Facing an open, any seat | fold, call, 3-bet, all-in | all four, one 3-bet size; at 15bb from the blinds all-in only, said | good |
| BB behind open + call | fold, call, squeeze, all-in | all four (15bb: no small squeeze, said) | options good; grading R-1, R-2 |
| Other seat behind open + call | the same | no call; Study says so; drill does not deal it; import does not grade it | acceptable |
| Behind open + 3-bet | fold, call, 4-bet, all-in | fold, all-in; Study says so; not dealt, not graded | acceptable |
| Opener or caller vs squeeze, 50-60bb | fold, call, 4-bet, all-in | fold, call, all-in; nothing said; graded | missing (R-3) |
| Opener or caller vs squeeze, 15-40bb | fold, call, all-in (a small 4-bet is about half the stack) | the same | good |
| Facing an all-in (squeeze, cold, over a squeeze) | fold, call | fold, call; who is still behind is said | good |
| Raise size | free | one size, no text beside the buttons | known limit |
| Imported squeeze or 3-bet of any size | size matters | graded as the model's one size, silently | misleading (R-4) |

Rules and numbers: in the hands read, pot, price, all-in amount, dead blinds, BB ante, who folded, who is still to act and the order after a
squeeze (opener first, then the caller) were right. Examples recounted: UTG+1 open, LJ call, SB squeeze 10 = 16bb; SB calling a 15bb shove
after a CO open = 19.5bb, 14.5 to call; BB jam 24 over an open and a call = 29.5bb. Postflop from preflop: LJ open 2.2, BTN call = 6.9bb,
SB call = 6.4bb, right player in position.

## Findings

### R-1 critical: squeezing aces small is graded "Sai nặng", and all-in for 59bb is taught as best
BB behind an open and a call at 60bb. Loss of the small squeeze (10bb), with the drill's scorer:

| Spot, 60bb | AA | KK | QQ | AKs | AKo |
|---|---|---|---|---|---|
| UTG open, UTG+1 call | 1.07 Sai nặng | 0.32 Sai | 1.74 Sai nặng | 0.98 Sai | 1.09 Sai nặng |
| UTG, SB call | 1.62 Sai nặng | ok | 0.74 Sai | 0.79 Sai | 0.78 Sai |
| UTG, BTN call | 0.87 Sai | 0.77 Sai | 0.40 Sai | ok | 0.49 Sai |
| UTG+1, LJ call | 1.74 Sai nặng | ok | 1.04 Sai nặng | 0.60 Sai | 0.86 Sai |
| UTG+1, SB call | 1.03 Sai nặng | ok | ok | 0.60 Sai | 0.63 Sai |

Also UTG+1 / BTN and LJ / HJ callers (AA 0.45, 0.43), 40bb UTG / UTG+1 (AA 0.47, QQ 0.36, AKo 0.32). All these nodes and hands pass the
drill's deal filters; one of the hands I was dealt came from the first spot (QJo).
- Steps: Tra cứu > Lời giải > Preflop 15–60bb > 60 > Có người thứ ba > Gặp open và call, BB, open UTG, call UTG+1, tap AA:
  Squeeze +11.91bb at 0%, All-in 59bb +12.99bb at 100%, "tốt nhất".
- The note above that table says call and small 3-bet differ by "khoảng 0–0,3bb" and that 3-betting AA, KK, AK is standard. Here the gap is
  1.08bb and the drill punishes the standard play.
- Real table: AA, KK and AK squeeze small. Nobody shoves 59bb into 6.5bb with aces.
- Cause (from the code, not proven): the small squeeze is almost never played there, so opponents are tuned to never seeing it;
  `modelDoubt` forgives it only within 0.3bb.
- Fix: where the node hardly squeezes small at 40bb or deeper, never grade the small squeeze worse than the best action for hands whose
  best action is a call or an all-in and which beat folding with it; or do not deal those hands. Correct the note.

### R-2 major: the BB folds far too much behind an early open and an early call, and calls are graded as errors
8-max, 1bb to call into 6.5bb (13%). UTG open, UTG+1 call: BB folds 78% at 15bb, 78% at 25bb, 81% at 40bb, 83% at 60bb.
- Calls marked down: 22 at 40bb (0.25, Hơi lệch), 54s 0.34 and 76s 0.36 at 60bb (Sai), 65s 0.24 at 60bb, T9o 0.32 at 40bb (Sai).
- Sense check: 22 flops a set 11.8% of the time; the model gives the call 0.75bb back out of a 7.5bb pot, 10%, so it counts almost nothing
  beyond the set itself. A regular calls small pairs and suited connectors here without thinking.
- The seat of the caller moves the answer more than the price does. UTG open at 25bb: BB folds 32% with no caller, 66% with a BTN caller,
  21% with an SB caller. At 15bb: 47%, 68%, 22%. This points at the three-player share, not at strategy; for poker-critic to judge.
- No screen warns that these calls are too tight. I had no outside solver to compare with.
- Fix: until the three-way value is checked, do not grade a BB call behind a caller worse than "Ổn" for pairs and suited hands within about
  0.4bb, and say beside the node that the model is tight there.

### R-3 major: no small 4-bet over a squeeze at 60bb, and nothing says so
- Steps: drill, "Open, gặp squeeze" or "Call open, gặp squeeze", 60bb. Example: UTG open, CO call, SB squeeze 10bb, AKs: Fold, Call, All-in 60bb.
  LJ with A5s against 8bb: the solver column shows All-in 60bb 22%.
- Real table: 4-bet to about 18–24bb is the normal raise. `pfdNotes` has no line for these kinds and the Study node shows none either.
  The hand is graded. The same applies at 50bb (from the tree in docs/PREFLOP.md section 11; not played).
- Fix: "Bàn thật bạn còn 4-bet nhỏ được; lời giải chỉ có all-in" beside the buttons, in the drill and in Study. Do not call an all-in
  "Sai" for hands that would 4-bet small.

### R-4 major: the hand import grades any squeeze or 3-bet size as the standard one
- Steps: import, 40bb, UTG open 2bb, CO call. BB KK squeezes to 4bb: "Chuẩn". BB AK squeezes to 20bb, half the stack: "Chuẩn". BTN AA
  3-bets a 2bb open to 4bb: "Chuẩn". No note about size.
- Real table: 4bb gives both players a call for 2bb more; it is the mistake a review should find. The model priced 10bb.
- An opponent's 3-bet or squeeze is already checked against `THREEBET_SNAP`; the hero's own is not.
- Fix: the same check for the hero: a note when the size differs, "không chấm" beyond 30%.

### R-5 minor: wrong text in the import
- A 4-bet over a squeeze is refused with "Mô hình không có 3-bet ở đây". It is a 4-bet (`actionLabel` names only `vs3bet` so).
- The footer still says pots with a caller and 3-bets not from the BB are not graded. They are now.

### R-6 minor: the note on 3-bets from a middle seat
"Nếu bạn 3-bet, họ còn all-in hoặc call cú all-in của bạn được" does not say that the players behind cannot call or 4-bet small over a small
3-bet, which real players can. Add it.

## What works
- Two callers, a seat other than the BB calling behind a caller, and a cold call of a 3-bet are refused in the import with a clear reason.
- A changed drill configuration is not used until "Áp dụng & chia lại", and the screen says so.
- ICM hands show the stage, players left and stacks, and warn that ICM needs more equity.

## Not checked
50bb by hand; 4-bet, 5-bet and most limp kinds; 6-max, 9-max, heads-up, other antes and opens in the drill; levels 3 and 4 (RNG, timebank);
drill replay; signed-in history; range import beyond its code (it offers first decisions only); GGPoker files; "Đấu bot" and "Giải tay đôi"
(excluded). No comparison with an outside solver.
