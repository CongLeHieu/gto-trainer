# Realism check, round 4: a stack per seat after the fixes (B-48)

2026-12-31, preview on port 4177, HEAD d420e2d, Chromium 1280x800 and 390x844, played with `table.cjs`. Stacks in seat order UTG to BB.
Tables on screen: 3 players 30/30/2; 4 players 18/30/3/30 and 3/30/30/30; 6 players 60/60/60/60/60/4 (chipEV, ICM); PKO on the phone: 9 players
25/60/18/5/33/22/28/3/40, 6 players 2/9/30/24/28/40 and the same with BB 140. Soi hand: 22 constructed hands and the three fixture files.
Engine scripts: `qa/scripts/rc4-*.mts`.

**Verdict: not ready.** The first-in and call-the-price errors of round 3 are repaired. The same kind of artefact is still there one decision later: facing an open
with a 2-4bb stack behind, the app recommends shoving 40-60bb, and the import turns such errors into "Chuẩn" (R4-1).

## Decision table

| Decision | Real table | App | Verdict |
|---|---|---|---|
| First in, short stack behind | fold, limp, any raise, all-in | fold, raise (from 8bb), all-in; limp only SB | trash shoves gone; at 2bb behind the small raise still disappears (R4-3) |
| Facing an open, 2-4bb stack behind | fold, call, 3-bet, all-in | the same four | options right, **advice wrong (R4-1)** |
| Facing a short all-in, others behind | fold, call the price, re-shove | the same | good |
| Opener facing a 3-bet or shove, BB has 2bb | fold, call, 4-bet, all-in | nothing; a false reason | **missing (R4-2)** |
| BB whose blind and ante took his stack | no decision | one action in the engine; import skips it | good, but see R4-4 |
| PKO, a stack over 100bb | bounties count | box and ICM off, reason given | acceptable, said |
| Imported hand | as played | grid, errors solved again at real stacks | **misleading (R4-1)** |

Positions, seat stacks, all-in sizes and head counts were right in every table entered.

## Findings

### R4-1 critical: with a 2-4bb stack behind, the answer to an open is all-in for 40-60bb
- **Steps:** 6-max final table, 6 left, `60, 60, 4, 60, 60, 60`, button 1; Stack từng ghế, Gặp open raise, BTN against CO, chipEV.
  Screen: **Call 15.8%, All-in 12.0%**, small 3-bet 0%. KJs, KTs, ATo, A8s and 55 go all-in for 60bb, KJs "★ tốt nhất" (+1.39, call +0.80). AA: all-in +16.89, 3-bet +12.10.
- With equal 60bb stacks the BTN 3-bets small 13.1% and shoves 0.0%.
- **Size**, small 3-bet % / all-in %, 40bb deep, by the short stack:

| Spot | 2 | 3 | 4 | 5 | 6 | 8 | equal |
|---|---|---|---|---|---|---|---|
| BTN vs CO, short SB | 0/17.8 | 0/14.0 | 4.5/7.3 | 9.2/2.5 | 10.3/0.4 | 10.4/0.1 | 8.8/0 |
| SB vs BTN, short BB | 4.7/26.8 | 4.8/27.8 | 0/23.4 | 0/17.6 | 4.9/12.6 | 11.4/6.7 | 10.1/7.3 |
| CO vs HJ, short BTN | 0/12.6 | 5.2/3.6 | 8.4/0 | 8.1/0 | 8.1/0 | 8.0/0 | 5.2/0 |
| HJ vs UTG, short CO | 0/8.2 | 4.9/0 | 4.1/0 | 3.8/0 | 3.1/0 | 3.1/0 | 2.2/0 |

- **Likely cause (from the code, not isolated by a test):** once the short stack is all-in the deep players cannot bet any more (`cold3bet`, `vsCall` end in a showdown), so a call or a small 3-bet
  is checked down and only a shove wins the deep money. PREFLOP.md §12 puts this at 0.05-0.3bb, but that is for open shoves. Here it is 4.8bb for AA at 60bb with BB 4, and 20bb with BB 2.
- **Import, read on the screen**, BTN against a CO open:

| Hand | Grid grade | Shown ("stack thật") |
|---|---|---|
| KJs all-in 60bb, BB 4 | Sai nặng, 1.04 | **Chuẩn** |
| ATo all-in 60bb, BB 4 | Sai nặng, 1.34 | **Chuẩn** |
| A5s all-in 60bb, BB 4 | Sai nặng, 1.06 | **Ổn** |
| A5s all-in 40bb, BB 2 | Sai, 0.39 | **Chuẩn** |
| 44 all-in 40bb, BB 2 | Hơi lệch, 0.26 | **Chuẩn** |
| AQo fold, BB 4 | Sai nặng 1.63, nên Call | Sai nặng **4.42, "nên All-in"** 60bb |

- The yellow note on the page says small 3-bets with AA, KK, QQ, AK are standard. It does not say the all-ins with KJs or 55 are wrong, nor name the short stack.
- ICM on the same table is sane: call 16.8%, 3-bet 7.9%, all-in 0%.
- **Smallest honest fix:** facing an open or an open and a call, when a seat still to act has about 6bb or less and the pair is 20bb or deeper: (a) import keeps the grid grade and its
  "mọi stack bằng nhau" note; (b) Study says above the grid "Có stack rất ngắn phía sau: mô hình không bet tiếp được nên all-in quá nhiều; ngoài đời 3-bet nhỏ hoặc call" and gives an all-in no star.
  The real repair is to value the deep pair's side pot as a played pot. Correct §12 as well.

### R4-2 major: BB with 2bb, the opener's answer to a 3-bet or shove is missing, with a false reason
- **Steps:** 3 left, `30, 30, 2`, button 1; Gặp 3-bet, BTN against SB. "SB không có 3-bet nhỏ ở 30bb (3-bet > 1/3 stack)". The SB does have a small 3-bet in this solution (about 2%).
- The link leads to "Gặp 3-bet shove": "All-in của SB không lớn hơn cỡ open của bạn: bạn đã theo đủ". The SB shoves **30bb** over a 2bb open; at a table this is a 28bb decision.
- **Cause:** the forced BB is always in, so these answers sit in `vsCold4bet` and `vsColdCall`, not in `vs3bet` and `vsResponderJam`.
- **Links:** the script tried every spot on six short tables: 322 are missing and 57 of them link to another missing spot (`rc4-missing.mts`). 55 are on the two tables with a 2bb BB. The other two:
  18/30/3/30, hero SB (3bb) as the caller of a BTN open facing a squeeze or a squeeze shove, links to "Gặp open raise", which the script found missing; not followed on screen.
- **Fix:** when the BB is forced all-in, show the `vsCold4bet` / `vsColdCall` answer. Until then: "BB đã all-in vì blind và ante; mô hình chưa hiện tình huống này", linking to Open.

### R4-3 major: with 2bb behind, the min-raise is said not to exist
- Same table: BTN **All-in 38.4%, Raise 0.0%** for 30bb. 6-max with SB 2: 41% / 0%. Engine gap for AA: 0.32bb (SB 2), 0.45bb (BB 2, three players).
- SB against that open: no table, only "BTN gần như không open raise ở 30bb (0.00% tay)… Thử … stack sâu hơn". At a table the min-raise is the normal open. The only explanation is in the closed "Vì sao xấp xỉ?".
- KJs shows Raise 0.0%, +1.56 "★ tốt nhất" above All-in 100.0%, +1.75 "cũng ổn". The star contradicts both columns and the colour of the grid.
- The import is honest here: BB QTo facing that raise is "không chấm được".
- **Fix:** when a seat behind has about 4bb or less, one sentence above the grid: "Raise nhỏ vẫn là cách chơi bình thường; mô hình nghiêng về all-in vì có stack rất ngắn phía sau". Use it instead of the "gần như không" text.

### R4-4 minor: wrong stack in the rare-spot sentence
- Same table, BB against BTN: "BTN gần như không open raise ở **2bb**". The BTN has 30bb; 2bb is the BB. **Fix:** with own stacks name the opener's stack, and for this BB say he is already all-in.

### R4-5 minor: the reason for the disabled bounty box is far from it
- Phone, BB 140bb: "Tính bounty" is off with nothing beside it. The reason is in the yellow line at the top, about a screen higher, and names no seat ("Mỗi stack phải lớn hơn 0 và không quá 100bb").
- **Fix:** beside the box: "BB có 140bb: chỉ tính bounty khi mọi stack ≤ 100bb".

## Earlier findings

| Finding | State | Evidence |
|---|---|---|
| R3-1 / PB-1 | **closed for the first-in shoves** | BTN 30bb, SB 2: all-in 92% to 41%, 72o -2.75. SB 3 at four players: 82% to 27%, 92o -1.84. PKO, HJ 9bb vs UTG 2bb: 72o call -1.24, was +0.80. Rest: R4-1, R4-3 |
| R3-2 / PB-2 | closed | `rc4-price.mts`: BTN opens 30bb, SB 2 all-in: the BB folds 11% (was 90%); K7o call +1.75 (was -2.38); the BTN, already in for the price, is not asked again. SB 6: BB folds 71% (was 76%), BTN after a BB call folds 47% (was 84%). BB 4bb all-in after a cold call at 60bb: the CO calls 87s at +1.9 |
| R3-3 / PB-3 | **open** | The six round 3 hands are right or "không chấm" now; the new table in R4-1 is the same fault |
| R3-4 / PB-7 | closed | one action; import: no decision. Text: R4-4 |
| R3-5 | closed | "UTG còn quá ít chip…" links to "Gặp open shove"; the early-seat sentence is gone for SB 3bb; bounty text and import footer corrected. 4-bet "cột EV" sentence not retested |
| R3-6 | closed | saving switches to "Stack từng ghế" |
| PB-4 | closed as asked, read in the code | `bountyChase`; no bounty hand with that line was played |
| PB-5 | closed | the three texts are corrected |
| P2-5 (round 2) | closed, read in the code | `hero >= n - 6` |
| Bounty box over 100bb | closed | disabled, reason given; R4-5 |
| Missing spots name the short seat, link exists | **partly** | right with 3-4bb seats in most spots; R4-2 |
| Stacks under 2bb in imports | closed as far as seen | SB 0.8 and 1.4, BTN 1.5: parsed and graded. All three were right on the grid, so the second solve was not reached |

## Not checked
Satellites, KO, bubble, classic antes and FGS with own stacks; ICM with bounties together; UTG nine-handed solve time; EVs against another solver; a real multi-hand GGPoker file;
the push/fold tab (its one-caller rule was noted in round 3); signed-in history; Đấu bot and Giải tay đôi (excluded).
The fixture files hold one hand each: 1 of 4 decisions was graded (77 raise, "Chuẩn"), the others say why not.
