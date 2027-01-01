# Realism check, round 5: a stack per seat after the played-on side pot (B-48)

2026-12-31, preview on port 4177, HEAD 8838fdc, Chromium 1280x900 and 390x844. Scripts: `qa/scripts/rc5-*`.
Solved in the engine: 3, 4, 5, 6, 7, 8 and 9 players, 25-60bb deep, one short stack of 2-8bb (6-max at 40bb: also 10-15bb), chipEV; five short-stack tables with ICM.
Read on screen: `30/30/2`, `30/30/8`, `40x5/8`, `40x5/4` (chipEV, ICM), `60x4/2/60`; on the phone two PKO tables. Soi hand: 9 constructed hands on screen, about 90 more through the same grader.

**Verdict: not ready.** The round 4 fault is repaired: over an open, 60bb shoves are gone and the small 3-bet is back in most spots. Two other errors still reach the grades:
an open shove of 40-50bb with KJs, ATo or A5s is "Ổn" (R5-1), and with a 2bb SB the button is told to cold call K2o, while folding A9o is "Sai nặng" (R5-2).

## Decision table

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, 2-3bb stack behind | fold, limp (SB), any raise, all-in | fold, raise, all-in; limp SB | good; from 30bb almost no shoves |
| First in, 4-10bb stack behind | the same | the same | **advice wrong: too many shoves (R5-1)** |
| Facing an open, SB has 2bb | fold, call, 3-bet, all-in | the same | **advice wrong: calls far too wide (R5-2)** |
| Facing an open, BB has 2-4bb | the same | the same | sane; almost no 3-bets with 4bb (R5-3) |
| Opener facing a 3-bet beside a short all-in | fold, call, 4-bet, all-in | the same (no small 4-bet at 30bb: said) | good, with a note |
| Short stack's own answer | fold, call, all-in | the same | options right; BB 5-10bb never folds (R5-4) |
| Import, hero under about 10bb facing a raise | as played | "chưa có mô hình", not graded | good, honest |

## Findings

### R5-1 critical: open shoves of 25-50bb with a 4-10bb stack behind
**Steps:** 6-max, `40,40,40,40,40,8`, Open (RFI), BTN, chipEV. Screen: Raise 33.7%, **All-in 6.8%**, no warning. With equal stacks: all-in 0.0%.
KJs: raise +1.05 (star), all-in +1.03 "cũng ổn". Three players `30,30,8`: **All-in 20.3%, Raise 17.0%**; AKs shoves 100% while the star is on Raise at 0.0%.

First-in BTN, small raise % / all-in %:

| Deep stacks | equal | SB 4 | SB 8 | BB 4 | BB 6 | BB 8 |
|---|---|---|---|---|---|---|
| 25bb, 5 players | 41/3 | 17/25 | 17/23 | 50/0 | 14/24 | 8/28 |
| 30bb, 3 players | 47/0 | 28/16 | 26/15 | 51/0 | 29/12 | 17/20 |
| 40bb, 4 players | 50/0 | 45/4 | 38/4 | 55/0 | 41/3 | 34/7 |
| 50bb, 3 players | 54/0 | 52/0 | 43/0 | 55/0 | 45/0 | 39/2 |

**Import** (BTN first in, all-in; the 40bb KJs and A5s and the 50bb ATo rows with BB 8 were read on screen):

| Table | Grid grade | Shown |
|---|---|---|
| 40bb, BB 8 or SB 4: KJs, ATo, A5s, 55, AKo, AQo, KTs, JTs | Sai, 0.37-0.71 | **Ổn, 0.00**, "All-in hoặc Raise" |
| 50bb, BB 8: KJs, ATo, A5s, KTs, AKo | Sai or Sai nặng, 0.63-1.18 | **Ổn, 0.00** |
| 25bb, BB 8: AKs | Sai, 0.62 | **Chuẩn**, best All-in |
| 60bb, SB 6: KJs, ATo, A5s | Sai nặng | Hơi lệch; only AKo is "Ổn" |

**Cause, partly tested.** In `flop()` (`preflop.ts`) `behind = Math.min(...deep)`: when a 4bb SB calls 2bb and keeps 2bb, the two deep players are valued as if they also had 2bb left.
In a scratch copy I gave each pair its own SPR. Open shoves at 40bb with SB 4 fell from 3.7% to 0.7%, and the 60bb open with SB 6 rose from 38.8% to 47.6%.
With BB 8 it helps little (40bb: 6.8% to 5.5%; 30bb: 20.3% to 17.7%). There the raise and the shove are within 0.05bb and I did not find the cause.
**Fix:** (a) SPR per pair; (b) import: for a first-in all-in of 25bb or more with a seat of about 10bb or less behind, keep the grid grade;
(c) Study, same condition: "Có stack ngắn phía sau: mô hình all-in quá nhiều; ngoài đời raise nhỏ là cách chơi bình thường", and no "cũng ổn" on the all-in.

### R5-2 critical: SB has 2bb: K2o is a cold call for 60bb stacks, folding A9o is a blunder
**Steps:** `60,60,60,60,2,60`, Gặp open raise, BTN against CO. Screen: **Call 43.7%**, 3-bet 15.5%, fold 40.8%. K2o "★ Call" +0.14, J2s +0.09, T5s +0.08. No warning.
With equal stacks he calls 19.3%; with SB 4, 21.0%; with BB 2 (SB 60), 21.3%. The same at 40bb (39.3% against 22.1%) and 25bb (37.2% against 9.0%).

| BTN against a CO open, read on screen | Grid | Shown |
|---|---|---|
| calls K2o | Sai 0.40, nên Fold | **Chuẩn** |
| folds A8o | Hơi lệch 0.16 | **Sai 0.97** |
| folds A9o | Hơi lệch 0.29 | **Sai nặng 1.10** |

T5s, J2s, K5o and Q8o called are "Chuẩn" in the grader too.
**Cause (read in the code, not isolated by a test):** in `vsCall` an all-in no bigger than the open goes straight to the showdown (`own && live[i] <= open`). After CO open, BTN call, SB all-in, the 60bb **BB never acts**:
he is folded for free and his blind and ante are dead money. The SB goes all-in there with 87% of hands, so the caller almost never meets a squeeze. At a table the BB calls 1bb more or squeezes.
**Fix:** let the seats behind such an all-in answer the call. Until then: import keeps the grid grade for calls and folds against an open when a seat between hero and the BB has no more than the open;
Study says "Khi SB all-in, mô hình không cho BB hành động nữa nên call quá rộng".

### R5-3 major: BB has 4bb: the button never 3-bets KK, and the note that explains it is missing
- **Steps:** `40,40,40,40,40,4`, Gặp open raise, BTN against CO, chipEV. Call 31.3%, **3-bet 1.1%** (equal stacks: 8.7%). KK, QQ call 100%, AA calls 61%.
  EV call / 3-bet: KK 7.77 / 7.53, AA 9.75 / 9.71. The 3-bet is "cũng ổn", so the grade is right; the advice is not what players do.
- The existing sentence ("Ngoài đời 3-bet… với AA, KK, QQ, AK là cách chơi chuẩn") only shows below 1%. At 1.1% the page says nothing.
- ICM, same table: 3-bet 0.0%, AA calls 100% (3-bet 1.14bb worse on screen). There the note shows. With equal stacks ICM 3-bets 4.3%, AA level.
- PREFLOP.md §12 says small 3-bets are 3-18% and shoves under 1% at 40-60bb. Measured: 1.1% here, first-in shoves up to 6.8%.
- **Fix:** show the note with own stacks below about 4%, or whenever KK or AA mostly calls. Correct §12.

### R5-4 minor: a 5-10bb BB never folds to a 2bb open
40bb BTN open, call minus fold for 72o, by BB stack: 5bb +0.67, 8bb **+0.66** (read on screen), 10bb +0.42, 12bb +0.13, 15bb -0.09, 20bb -0.09.
The price is good, but calling this wide with the very worst hands looks too loose. Imports do not grade these spots. **Fix:** extend `FOLDS_LITTLE_TEXT` (now 40bb and up) to a short BB with own stacks.

### R5-5 minor: a forced all-in shown as advice with an odd base
`30,30,2`, Gặp open raise, BB: "All-in 1bb 100% +0.00 ★ tốt nhất", EV "so với **check**". He has no check. **Fix:** "BB đã all-in vì blind và ante: không có quyết định."

## Round 4 findings

| Finding | State | Evidence |
|---|---|---|
| R4-1 shoves over an open | **closed in Study; import closed for the listed hands but one** | BTN vs CO, 60bb, BB 4: all-in 12.0% to 0.0%; AA 3-bets. KJs, ATo, 44 all-in 60bb: Sai; A5s: Hơi lệch. AQo fold: nên Call. KJs, A5s 40bb with BB 2: Hơi lệch. Remaining: 55 all-in 40bb with BB 4 is "Ổn" (grid: Hơi lệch 0.19) |
| R4-2 missing opener's answer | closed | `30,30,2`: Gặp 3-bet BTN vs SB has a table and the "đã nằm trong pot" note; the shove is "tình huống hiếm" (0.00%). Links: 277 missing spots, 0 dead |
| R4-3 min-raise said not to exist | closed at 2-3bb behind, **open at 4-10bb** | `30,30,2`: Raise 46.8%, all-in 0%. See R5-1 |
| R4-4 wrong stack in the rare text | closed | "BTN gần như không open shove với stack 30bb" |
| R4-5 bounty reason | closed | phone: "BB có 140bb: chỉ tính được ICM và bounty khi mọi stack ≤ 100bb", beside the box |
| R3-3 / PB-3 imports | **open** | R5-1, R5-2 |

## Seen, not part of this change
The shipped equal-stack grid also accepts big blind re-shoves of 40bb over a BTN open with KJs, ATo, A5s and 55 as "Ổn" (at 60bb only 55 of these). If the rule "no 40-60bb shove with these hands is fine" is meant generally, the grid breaks it too.

## Not checked
Two short stacks at once; 10-15bb stacks outside 6-max at 40bb; ICM with bounties; PKO answers (only that the box works; BTN 40bb against BB 8bb raises 95% and never folds, not judged); FGS, satellites, classic antes;
a real multi-hand file; another solver's EVs. "What a strong player does" is my judgement, no published solution of these tables was compared. Đấu bot and Giải tay đôi were excluded.
