# realism-2: replay after the fixes (realism-checker)

Frozen build at http://localhost:4182 (commit 21f249f), phone 390x844, 2026-12-25. Played with `table.cjs`; shots in `replay/`.

**Played**
- Push/fold drill: 12 hands (Cấp 1-4, one timeout at Cấp 4) and 1 hand from the builder (SB 12bb, Q4o).
- Preflop drill: 20 hands, 13 of them at 30-50bb. The rest came at 15, 20 and 60bb.
- Chơi cả giải: bubble 10bb (5 hands, 124th); final table 10bb (18 hands, won); final-table bubble 15bb (4 hands, 8th); final table 15bb (18 hands, then I left). In that last run I pressed all-in on hands 16-18 without reading them first.
- Import: 11 pasted hands (hero opens, then a 3-bet). Lookup pages and settings as asked.

## Options at each decision

| Decision | Real table | App now | Verdict |
|---|---|---|---|
| Push/fold first in | fold, limp, min-raise, all-in | shove, fold; note under the buttons | ok (said) |
| Push/fold SB first in | fold, limp, raise, all-in | shove / không shove; note | ok (said), see N-3 |
| Facing a shove, players behind | fold, call, re-shove | call, fold; note | ok (said) |
| Timeout | fold | fold | ok |
| Preflop open | fold, limp, raise, all-in | all but limp; note | ok (said) |
| BB vs open, 15bb | fold, call, 3-bet, all-in | all but small 3-bet; note | ok (said) |
| BB raises a limp, SB jams 30-60bb | rare; call very tight | dealt and graded, no note | **misleading** (N-1) |
| Run, first in and vs shove | as above | note first in; vs shove only the side-pot note | ok, small gap (N-6) |
| Import, BB 3-bets | fold, call, 4-bet, all-in | graded | ok, but N-4 |

## Earlier findings

| Finding | State | What the screen said |
|---|---|---|
| D-1 timeout | fixed | K7s: "hết giờ, tự fold", "Hết giờ thì tự fold như ở bàn thật, và chấm ít nhất Hơi lệch." |
| D-2 players behind | fixed | "Bàn thật bạn còn all-in lại được để đuổi người sau; ở đây call và all-in lại tính như nhau." AKo fold (0.90bb): "Hơi lệch" |
| D-3 SB "Không shove" | fixed for small losses | Q4o, 0.15bb: "Ổn". QTs, 3.04bb: still "Sai nặng" (N-3) |
| D-4 deep jams | **partly** | 3-bet jams over 30bb and KJs-type hands are no longer in the drill's rules, but the limp-raise jam is (N-1), and import still says all-in (N-4) |
| D-5 name the usual play | fixed | QQ 40bb: "3-bet 8bb 92% ★", "All-in ≈ ngang EV" |
| D-6 import, 3-bet | fixed | KQo fold graded; ungraded rows show "fold" and "Gặp 3-bet 13bb của BB". One old sentence left (N-5) |
| D-7 price first in | fixed | "Pot 2.5bb." only; the SB with a limp keeps its price |
| D-8 limp note | fixed | "Bàn thật bạn còn limp được; lời giải chỉ có fold, raise hoặc all-in." |
| D-9 small 3-bet at 15-20bb | fixed | "Bàn thật bạn còn 3-bet nhỏ được; ở stack này lời giải chỉ có 3-bet all-in." |
| D-10 bounty wording | fixed | "đối thủ shove rộng hơn vì bounty trên đầu LJ" |
| D-11 66 vs 3-bet | not met | In the code only. Same look elsewhere: AJo vs a 4-bet jam, "Call 88%" with "Fold là lựa chọn tốt nhất" (0.06bb) |
| D-12 AA flat | not met | New sentence read in the code; "thì raise hơn" should be "thì raise tốt hơn" |
| D-14 builder | **partly** | The menu says "shove hay không"; the summary line still says "SB 12bb: shove hay fold" (N-7). Resteal not built |
| D-15 why only the BB | fixed | The sentence is at the top of the drill |
| D-16 101% | fixed | Every push/fold row I saw adds to 100 |
| run R-1 note first in | fixed | Note under the buttons on graded first-in turns |
| run R-2 15/20bb | fixed (warning) | "Ở 15bb phần lớn lượt của bạn sẽ không được chấm" |
| run R-3 summary | fixed, but N-2 | "chưa đủ tay để tính accuracy", list "Lượt không chấm (9)" with price and equity |
| run R-4 milestones | fixed | "Vào tiền: còn 144 người, bạn chắc chắn nhận ít nhất 0.91 buy-in"; "Bàn cuối: còn 8 người" |
| run R-5 price | fixed | Every call shows it: "cần khoảng 45% equity nếu chỉ tính chip" |
| run R-6 effective stack | fixed | "stack của bạn 26.1bb (hiệu dụng 12.6bb)" |
| run R-7 walks | fixed | "Ván 4: fold tới Bạn (BB), BB ăn blind." above the next hand |
| run R-8 second call | not met | In the code only |
| run R-9 bust board | fixed | Board and hand line are in the result box |
| lookup R-1 suited hands | labelled, not solved | Amber note by the chart from 25bb. CO 40bb still folds 98s 100%; root is B-49 |
| lookup R-2 12bb limit | fixed | Same limit on three pages; one link opens the wrong spot (N-8) |
| lookup R-3 SB 30bb AA | fixed | Limp ★, raise and all-in "≈ ngang EV" |
| lookup R-4 PKO min-cash | fixed | "min-cash ≈ 0.90× buy-in (không tính bounty)" |
| lookup R-5 board | fixed | "Board phải có 3, 4 hoặc 5 lá (hoặc để trống)" |
| lookup R-8 range text | fixed | `A♠K♠`, `10s9s` read; "KK+, JJ, T9s"; 20% explained. Four texts read back unchanged |

Nothing got worse. Skipped as told: lookup R-6, R-7, R-9, D-13, D-17.

## New problems

**N-1 (major, misleading) The drill still deals 60bb limp-raise jams, while it says it does not.**
- Seen: 60bb, SB limps, I raise to 3bb, SB shoves 60bb, I hold 76s: "call thêm 56bb". The config page says "All-in quá sâu (trên 25–30bb) cũng không chia".
- The lookup for that spot stars KTs: "Call 100% +2.55bb". My solver run also calls QJs, K9s and A8s at 60bb.
- Real table: nobody calls 56bb more with KTs there. No note by the buttons or the chart.
- Fix: add `vsLimpRaise` to `JAM_DEALT_MAX` in `src/lib/drillPreflop.ts` (line 149). Show the chart note on this node too.

**N-2 (major, misleading) Unscored calls at a final table compare equity with the chip price only.**
- Final table, 5 left, JTs on the BTN against a 23.5bb shove: "JTs có khoảng 49% equity ..., giá call cần 46%." It reads as "you should have called".
- My ICM calculation with the app's payouts gives about 60%. Same for K7s (6 left): 58% shown against 46%, ICM about 62%.
- Fix: show the ICM price when the hand is in ICM mode. At the least add "(ICM đòi cao hơn)", as the drill does, in the sentence, in the price before acting and in the summary list.

**N-3 (minor, false sentence) "được chấm nhẹ đi một bậc" also appears when it was not.**
- AA folded to a shove with one player behind: "Sai nặng", then "Thật ra họ có thể có bài mạnh, nên fold được chấm nhẹ đi một bậc". QTs in the SB: the same with "Sai nặng". From the code, a fold that was already "Ổn" gets it too.
- Fix: show it only when the grade changed. For the SB, keep "Phần mất này là so với fold; limp chưa tính được."

**N-4 (major, misleading) Import still teaches the deep jam the drill refuses to deal.**
- BTN 50bb, KJs, BB 3-bets to 8bb, I call: "Nên chơi: All-in, 0.13bb, Hơi lệch".
- Real table: calling in position is normal. The drill drops this hand (`deepJam`); import does not use that rule.
- Fix: use the same rule in `hhAnalysis.ts`: grade the call as ổn, with a short reason.

**N-5 (minor, wrong text) Import footer:** "Chưa chấm: ... 3-bet trở lên", under rows where the BB's 3-bet is graded. Fix: "3-bet không phải từ BB, 4-bet trở lên".

**N-6 (minor) Run, wording around calls.**
- Facing a shove with players behind, nothing by the buttons says they are assumed to fold; the drill does say it.
- Heads-up for the title it says "ICM đòi cao hơn". With two players left ICM equals chips.
- The panel "Giải này" still shows "Accuracy 100.0/100" after 5 graded hands; only the final box hides it.

**N-7 (minor, bug) Builder summary never says "không".** `customDrill.ts` line 242 compares `hero === 'SB'`, but `hero` is "SB 12bb". Fix: compare `labels[f.hero]`.

**N-8 (minor) Lời giải push/fold, UTG 15bb, "Xem Preflop 15–60bb"** opens 25bb and another seat. The same link in Bảng push/fold opens UTG 15bb correctly.

**N-9 (minor) A 4-bet with AK is "Hơi lệch" for 0.06bb.** LJ 50bb, AKo vs a BB 3-bet: call +5.32, 4-bet +5.26, all-in +5.30. AKs all-in over a 4-bet at 60bb: the same 0.06bb. Both are standard plays, and the gap is far below the model's error. Fix: a wider tie in 3-bet and 4-bet pots.

## Language and phone
- The new sentences are short and natural, apart from the points above. In every shot I looked at, the action buttons were on the screen and the notes did not push them off.
- The "Lượt không chấm" table wraps "Tình huống" into 4-6 lines per row on a phone; readable, long.
- Pots, prices, side pots and stacks I recomputed by hand were right, within 0.1bb of rounding.

## Not checked
GGPoker import, ICM in the preflop drill, Freezeout min-cash, desktop width, 20bb run, saved ranges. D-11, D-12 and run R-8 did not come up in play.
