# Realism check, round 3: a stack per seat (B-48), regraded imports, round 2 findings

2026-12-26, build on port 4177 (HEAD 2dea715), Chromium 1280x800 and 390x844, played with `table.cjs`. Settings typed into the dialog: a freezeout final
table with 6 (22/8/50/35/12/3, UTG to BB) and 4 players (18/30/3/30 and 30/30/30/2), a PKO final table with 6 on the phone (2/9/30/24/28/40), chipEV and ICM.
16 imported hands pasted on the screen (two files). Drill: 4 hands (JJ, QQ, 66, 43o). Scripts: `qa/scripts/rc3-*.mts`.

**Verdict: not ready.** With one short stack at the table, which is what the feature is for, solved ranges and import grades are wrong.
Root cause: two rules that do no harm with equal stacks. (a) The first call of an all-in ends the hand. (b) "Call" of an all-in puts in the whole stack, not the price.
poker-critic found the same independently (PB-1, PB-2 in `poker-critic-b48.md`).

## Decision table (uneven stacks)

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, a short stack behind | fold, limp, any raise, all-in | fold, raise (from 8bb), all-in; limp only SB | options acceptable, said; **advice wrong (R3-1)** |
| Facing an all-in of a short stack, others behind | fold, call the price, re-raise; those behind may call or shove | fold, "call"; nobody behind acts | **impossible / missing (R3-1)** |
| Open, short all-in, then me with a deep stack | fold, call the price and play on, raise | fold, or "call" for the whole stack | **wrong price (R3-2)** |
| Opener or caller when a short stack shoves over a 3-bet or a call | call the difference, side pot plays on | fold, or "call" for the whole stack | **wrong price (R3-2)** |
| BB whose blind and ante took his whole stack | no decision | fold or all-in 1bb | impossible (R3-4) |
| 2bb stack first in | fold, all-in (or limp) | fold, all-in | good; strategy R3-1 |
| Short stack facing an open | fold, call, all-in | under 4bb: fold, all-in | acceptable, said in the list |
| PKO | a bounty only for whoever covers | the same, by position, with a switch | good (sizes: see poker-critic) |
| Imported hand | as played | regraded at the real stacks, others say so | **misleading (R3-3)** |

Seat order, positions, all-in amounts per seat and the ICM head count were right in every table entered. A 1bb stack is refused with a clear message.

## Findings

### R3-1 critical: a short stack that calls shuts everybody else out, so deep stacks shove any two
- **Steps:** Tra cứu > Lời giải > Preflop 15-60bb > Sửa stack; Bàn cuối, 4 left, stacks `30, 3, 30, 18`, button 1; "Stack từng ghế", BTN, Open, chipEV.
  The screen says **All-in 82.4%, Raise 7.3%, Fold 10.2%**: 92o, J2o and T4o go all-in for 30bb, while AA, KK, AKs raise small. ICM: all-in 36.8%.
- **Steps, phone:** PKO, stacks `28, 40, 2, 9, 30, 24`, button 6; "Gặp open shove", hero HJ (9bb) against UTG's 2bb. The screen says **Call 100%**, 72o +0.80bb "tốt nhất",
  with four players still behind, one with 40bb.
- **Size**, first in, 6-max, everyone else at the depth named; small raise % / all-in %:

| Spot | short 2 | 3 | 4 | 6 | 8 | 10 | 15 | equal |
|---|---|---|---|---|---|---|---|---|
| 30bb BTN, short SB | 6/92 | 7/82 | 1/55 | 12/31 | 15/27 | 20/22 | 34/9 | 46/1 |
| 30bb CO, short BTN | 6/94 | 6/43 | 21/18 | 29/7 | 29/6 | 32/2 | 33/0 | 36/0 |
| 50bb UTG, short HJ | 4/96 | 24/0 | 24/0 | 23/0 | 23/0 | 22/0 | 22/0 | 23/0 |
| 50bb BTN, short SB | 6/92 | 7/83 | 12/39 | 30/15 | 35/7 | 38/3 | 44/0 | 54/0 |

- The other nodes follow: against that BTN (30bb, SB 2) the BB folds 86% to a min-raise, against 8% with equal stacks. "Exploitability 0.0004" stands under it.
- Not all of the shoving is this error: some extra pressure on a 6-12bb stack is real. The 2-4bb columns cannot be.
- Nothing on the screen says it, "Vì sao xấp xỉ?" included.
- **Fix:** after a call of an all-in by a shorter stack, the seats behind still act (fold, call, at least one overcall). Until then, say so above the grid and do not
  show the solution when a seat behind the opener is much shorter than he is. At 30bb the distortion is visible up to about 12bb.
- **Older code too:** the push/fold solver has the same rule. BTN 15bb, BB 15bb: shoves 36% with SB 15bb, 54% with 5bb, 89% with 3bb, 98% with 2bb (`rc3-pf.mts`).
  It feeds Study push/fold and the import; I did not check which drills and the tournament run deal such tables.

### R3-2 critical: calling a short all-in costs the whole stack
- **Example** (`rc3-short3bet.mts`): 60bb stacks, BB 4bb. CO opens 2, BTN 3-bets to 6, BB is all-in for 3. The CO needs 4bb more, and the BB's all-in does not even
  reach the 3-bet. The model offers "fold" or "call", and that call plays for 60bb: AA +29.9bb, 87s -5.2bb.
- BTN opens 30bb, SB (2bb) is all-in for no more than the raise. The BB should pay 1bb to see a flop. He can only fold or "call" for 29bb, and folds 90%.
- After a cold call the same: CO, BTN call, BB all-in for 3: the CO's "call" is 60bb.
- Study reaches these nodes under "Có cold call, squeeze"; they also bend the first decisions of everyone else.
- **Fix:** a call matches the all-in and no more; play goes on (or the pot is valued as called, with the side pot) between the others. An all-in that does not raise must not
  close or reopen the action.

### R3-3 critical: the import turns real errors into "Chuẩn", and right plays into errors
Six-handed, BB 30bb, everyone 30bb but SB 3bb unless said. The last column was read on the screen ("stack thật"), the grid grade comes from `rc3-hh.mts`:

| Hand | Grid grade | Grade shown |
|---|---|---|
| BTN J4o all-in 30bb | Sai nặng, 1.51 | **Chuẩn**, 0.00 |
| BTN T5o all-in 30bb | Sai nặng, 1.66 | **Chuẩn** |
| BTN A9o fold | Sai, 0.69 (best: Raise) | Sai nặng, 1.86, **"nên All-in"** 30bb |
| SB 2bb: BB QTo folds to a BTN min-raise | Sai nặng, 1.28 | **Chuẩn** |
| BTN 14bb, SB 2bb: T5o all-in | Sai, 0.92 | **Chuẩn** |
| UTG 2bb all-in, HJ 30bb calls 72o, 4 behind | (push/fold, real stacks) | **Chuẩn** |

- **Fix:** repair R3-1 and R3-2. Until then keep the grid's grade, with its note "mọi stack bằng nhau", when any other seat from the opener on is short (12bb or less; at 50bb the
  table above allows less). For the push/fold path: "không chấm" when a player much shorter than the rest shoves or calls ahead of players still to act.

### R3-4 minor: a BB with 2bb is offered "Fold"
- Stacks `30, 30, 2, 30`, button 1; Gặp open raise, BB: "All-in 1bb" or "Fold", 72o +1.03bb "tốt nhất". Blind and ante already took both chips: there is nothing to decide.
- **Fix:** treat him as a forced caller (`forcedCaller` in `chips.ts`) and say "BB đã all-in vì blind và ante".

### R3-5 minor: wrong sentences with own stacks
- UTG 2bb, HJ facing his "open raise": "UTG không có 3-bet nhỏ ở 2bb (3-bet > 1/3 stack)", with a link to "Gặp 3-bet shove". UTG is the opener. Say
  "UTG chỉ còn 2bb nên chỉ all-in hoặc fold" and link to "Gặp open shove" (`missingNodeText` has no case for `vsRaise`).
- SB 3bb facing a BTN open: "SB chơi trước open của vị trí sớm… A2o, A9o fold cũng được". The BTN is not an early seat and the SB has 3bb
  (`sbLoose` counts seats from the front, so at four players it takes the BTN for UTG+1).
- "Vì sao xấp xỉ?": "Chưa tính bounty" stands beside the paragraph that says bounties count. The intro above the tabs also says "chưa tính bounty".
- Import footer: "từ 13bb dùng lời giải… mọi stack bằng nhau" no longer holds for regraded hands. It should also say that a play graded right is not checked again.
- Import, AKs 4-bet: "xem cột EV". Soi hand has no such column.

### R3-6 minor: saving the stacks does not show them
- "Nhập stack từng ghế" > Lưu returns to "Mọi người cùng stack" at 25bb, 8-max, with 6 players left. The player must still find the radio button.
- **Fix:** switch to "Stack từng ghế" when the dialog was opened from that link and stacks were saved.

## Round 2 findings

"Scorer" = the drill's own grading over the dealt nodes, 8-max, 15-60bb (`rc3-round2.mts`, `rc3-qq.mts`).

| Finding | State | Evidence |
|---|---|---|
| R2-1 "gần như ngang nhau" bb apart | closed | Study 60bb, AKs call against a squeeze: new sentence. AK flats against squeezes at 15-25bb mostly "Hơi lệch" |
| R2-2 no limp-reraise, not said | closed | Note in Study at 60bb, SB limp facing a raise (drill not dealt to me) |
| R2-3 import accepts any 4-bet size | closed | 34bb: "không chấm", usual size named. 14bb: size note |
| R2-4 all-in over very tight squeezes | closed as asked | Tight nodes are no longer dealt; AQs at 25bb wrong in 2 of 40. AQo 15 and 99 14 of 40 still wrong: the open question to poker-critic |
| R2-5 import texts | closed | "không có 3-bet nhỏ", "gặp 4-bet trở lên" |
| P2-1 BB vs SB trash | closed | 43o, 32o, 53o, 72o not dealt; 32s fold "Hơi lệch"; no fold under 42% equity graded wrong at 40-60bb, both SB settings |
| P2-2 trash 3-bets, A5s | closed | 54o, 43o, 32o not dealt outside the BB; A5s and A4s 3-bets and the A5s 4-bet never worse than "Hơi lệch". But see the note below |
| P2-3 AK flat of a 3-bet | closed | never free when far behind: 20 of 37 AKs nodes "Hơi lệch" |
| P2-4 "chỉ hơn call một chút" BB vs SB | closed | sentence left out when the SB opens (read in the code, `jamsALotText`) |
| P2-5 QQ small 4-bet | **partly** | Still wrong in 20 of 63 nodes. The cap starts at the HJ (`hero >= n - 5`), the finding asked for LJ: LJ vs BB 0.33 at 50bb and 2.24 at 60bb, LJ vs SB 1.05. Fix: `n - 6` |
| P2-6 22 on the BTN at 25bb | closed | raise "Hơi lệch" |
| P2-7 SB loose, one sentence | closed, but R3-5 | seen in Study |
| P2-9 text beside a low call | closed | new text without "bài mạnh" (read in the code) |
| P2-8 numbers in PREFLOP.md | not checked | |

Left over from P2-2 (minor): the filter starts at 40bb. At 25-30bb 43o is still dealt against a UTG open, and a small 3-bet with it is "Ổn" (LJ at 25bb: -0.22bb;
fold is best). Fix: the same filter from 25bb (`rc3-rag.mts`).

In the 4 drill hands (3 answered, the 15-second clock of level 4 ran out on 43o) pot, price, needed equity and stacks were right (12bb / 6bb / 33%; 22.5 / 10 / 31%).

## Not checked
Satellites, KO, bubble, classic antes with own stacks, 9 seats, 3 players, FGS; EVs of ICM and bounties against another source; GGPoker files at real stacks; signed-in
history; levels 1-3; Đấu bot and Giải tay đôi (excluded).
