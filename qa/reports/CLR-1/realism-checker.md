# CLR-1 — realism-checker

Branch `feat/CLR-1-clear-verdicts`, worktree `/home/user/wt-clr1`, HEAD 55eac29. I checked the build on preview port 4177 (the server is stopped now).
- I played by hand with `qa/scripts/table.cjs` (`TABLE_PORT=9377`), 35 hands in total:
  - 12 Preflop 15–60bb drill hands (Cấp 1 and Cấp 4), including deep jams (UTG 99 40bb, BB AQo 60bb, SB K4s 30bb, BB Q4o 25bb).
  - 9 push/fold drill hands (Cấp 1 and Cấp 4), followed by the session report.
  - 9 hands of Chơi cả giải: one run from "Gần bubble" (165 left) and one from "Bubble bàn cuối" (9 left).
  - 5 hands of Giải tay đôi up to the summary, including a flop lead, a 167% turn overbet and a deep jam.
- Volume: `qa/scripts/CLR-1/realism-header.test.ts` writes `/tmp/realism-header.txt`. It covers sites GG and Stars, freezeout / PKO / satellite / SNG, 6-, 8- and 9-max, fields 9 to 1,000, and every stage plus the FT bubble, with 25 seeded `generateDrillSpot` draws each. Each spot header is built from the same `spotStageLabel` and `spotTableLabel` that `DrillRun.tsx:627` renders.
- Expectations were written before I looked at the screens: `qa/reports/CLR-1/realism/expect.md`.

## Decision table (screens in scope)

| Decision / screen | Real table | App (CLR-1 build) | Verdict |
|---|---|---|---|
| Push/fold drill, unopened pot ≤ 20bb | fold, limp, min-raise or a free size, all-in | Shove / Fold. The note beside the buttons says min-raise and limp are missing, but the hand is still graded | missing (not changed by CLR-1, see "Not in this diff") |
| Push/fold drill, facing a shove | fold, call; re-jam to isolate when players are behind | Call / Fold. The note beside the buttons says the re-jam is missing and scored like a call; graded | missing, documented; B-97 / R-4 |
| Push/fold verdict line (B-107) | the loss in bb; $EV is the ground truth under ICM | bb first, then "(tương đương)", then one muted $EV row | OK. The $EV row often shows equal values (R-4) |
| Push/fold stage header (B-95) | 9 left at 8-max = tables of 5 and 4; FT bubble = seats + 1 | "Bubble bàn cuối · bàn 5 người (giải 8-max) · còn 9" is correct. **Satellite spots are wrong**: "Bubble · 8-max · còn 11/100" (a full table that balancing cannot produce) and "ITM (vừa vào tiền) · còn 11/100, 10 trả" (the bubble, called ITM) | impossible / misleading (R-1, R-2) |
| Push/fold FT with fewer than seats | "3-handed final table of a 9-max event" | "Bàn cuối · 3-max · còn 3" | wording (R-6, = poker-critic P-4) |
| Preflop drill verdict when best ≠ top EV (B-94) | the higher-EV action is never "wrong"; a mixed hand is fine either way | After picking the top-EV action: badge "Chuẩn" + "Bạn chọn Call; tốt nhất là Fold — EV mất 0.00bb (Call có EV cao nhất bảng…)", with "✓ tốt nhất" on the Fold button. Also "hơn 3-bet 9bb 0.00bb" | misleading (R-3, = poker-critic P-1 / P-2) |
| Preflop drill, the options themselves | fold, limp/call, raise or 3-bet to a free size, all-in | fixed sizes (open 2bb, 3-bet 9bb, SB 3bb); a note beside the buttons names only the missing limp or small 3-bet | missing (not changed by CLR-1) |
| Push/fold session report | stage group = the header the player saw | "Bàn cuối (final table)" and "Giữa giải" match the headers of my hands. EV column "7.08bb (0.8042% pool)" | numbers OK, format R-5 |
| Chơi cả giải setup and header | one number convention | "1,000/2,000" in the header, but the setup line says "Blind đi theo lịch 1.000/2.000, 1.250/2.500…" and the header says "còn 165/1000 người" | inconsistent (R-5) |
| Chơi cả giải decisions | call / re-jam / fold, side pots, uncalled bet returned | Call / All-in lại / Fold. Prices checked on 6 spots, including the multiway "thắng được tối đa 25.5bb" and the dead BB ante | OK |
| Chơi cả giải verdict | one decimal convention | "lệch dưới 0,3bb" (decimal comma); "EV mất 3.97bb (1.684 buy-in)" uses 3 decimals where the drill uses 2 | wording (R-5) |
| Chơi cả giải places | TDA: two busts in one hand at one table → the bigger stack places higher; hand-for-hand on the bubble → busts at different tables in the same hand tie and split | Same table: bigger stack higher (`bustPlaces`), correct. When the hero busts, no other table busts that hand, so a hero bust at 151 left with 150 paid is always 151st, 0 prize | wrong rule on the bubble (R-7, not in this diff) |
| Giải tay đôi summary | places 3–4 shared by the semifinal losers; chips constant | "hạng 3–4"; chips sum to 4,000 every hand; dead ante handled correctly when all-in (2,090 → 230); total EV loss 4.9 = 3.40 + 1.51 | OK |
| Giải tay đôi decisions | free size pre- and postflop, 4-bet small | Preflop has fixed sizes, with the gap said beside the buttons. After the flop a free size is allowed; at the turn it is re-solved and graded | documented gap preflop (not changed by CLR-1) |

## Findings

### R-1 (major, impossible): satellite random-table spots are dealt at a full table that balancing cannot produce, and the header shows it as "8-max · còn 11"
- **Steps.** Run `npx vitest run qa/scripts/CLR-1/realism-header.test.ts` with GG or Stars, satellite, 100 runners (10 seats), stage Bubble, 8- or 9-max, seed `rng(11)`. 16 of 25 draws read "Bubble · 8-max · còn 11/100, 10 trả", with an 8-handed table. At 9-max: "Bubble · 9-max · còn 11/100", 13 of 25 draws.
- **Why it is impossible.** 11 players left at 8-max are balanced as 6 + 5, and at 9-max as 6 + 5, so a full 8- or 9-handed table cannot exist. The cause is `satSeats` (`drill.ts:345`), which seats a full table whatever the players left.
- **Effect.** The ICM field has 3 players "at the other table" where real balancing would put 5 or 6 there. B-95 promises "a drawn table size and 'còn N người' always agree", and the new `spotTableLabel` cannot say it because seats = tableSize.
- **Fix.**
  - Smallest honest fix: deal the satellite bubble with `drillSeats`, so 11 left gives a 6-handed table labelled "bàn 6 người (giải 8-max)". Then re-check the satellite lessons (docs/TRAINER.md B-60).
  - Otherwise, show beside the header "bàn đủ 8 người: mô hình, giải thật lúc này chia 6 + 5", and do not grade the hand until the table is real.

### R-2 (major, misleading): a satellite "ITM (vừa vào tiền)" spot is the bubble
- **Steps.** Same sweep, satellite, stage ITM. Examples:
  - "ITM (vừa vào tiền) · bàn 6 người (giải 9-max) · còn 11/100, 10 trả"
  - "ITM · bàn 4 người (giải 6-max) · còn 8/18, 2 trả"
  - "ITM · 9-max · còn 9/9, 1 trả"
  - 25 of 25 draws in every satellite ITM case.
- **Why it is wrong.** A satellite ends when everyone left has a seat (`equalSeats`), so `playersLeftRange` (`drill.ts:363`) forces seats + 1. That is the stone bubble, yet the header and the session report call it "vừa vào tiền".
- **Fix.** For a satellite, disable the ITM stage in the stage select (as `seatedStages` already does for all-seated stages), or label it with the Bubble label.

### R-3 (major, misleading): the preflop verdict calls another action best when the player picked the top-EV action
This is the same as poker-critic P-1 / P-2, which I reproduced by hand.
- **Case 1, UTG+1 vs BB 3-bet shove, 25bb, ATo, Call.** The screen shows "Chuẩn" + "Bạn chọn Call; tốt nhất là **Fold** — EV mất 0.00bb (Call có EV cao nhất bảng, hơn Fold 0.03bb — mô hình coi là ngang nhau nên không tính mất)". The "✓ tốt nhất" mark sits on Fold.
- **Case 2, BB vs SB open 3bb, 60bb, AQo, All-in.** The screen shows "Bạn chọn All-in 59bb; tốt nhất là 3-bet 9bb — EV mất 0.00bb (All-in 59bb có EV cao nhất bảng, hơn 3-bet 9bb 0.00bb …)".
- **Why it matters.** At a real table the higher-EV play is never the mistake. The bold word and the button mark teach the opposite, and "hơn … 0.00bb" claims a difference the screen cannot show.
- **Fix.**
  - When `lossBb === 0`, use the "X là lựa chọn tốt nhất với H" template, and mark both tied buttons "✓".
  - Drop the note when the gap rounds to 0.00.
  - Say "đặt cả stack" only when the deep-stack rule picked the best action (P-2).

### R-4 (minor, misleading): the ICM $EV row shows push and fold as equal when the verdict states a loss
This is the same as poker-critic P-3, seen by hand.
- **Case 1, FT, 3 left, BB 5.5bb, 84s, call.** "Hơi lệch … mất 0.05bb", while the row reads "$EV call 66.16 buy-in (6.62% pool) · fold 66.25 buy-in (6.62% pool)".
- **Case 2, mid, T2o.** The row reads "shove 0.46 buy-in (0.05% pool) · fold 0.5 buy-in (0.05% pool)". The decimals also differ ("0.5" next to "0.46").
- **Fix.** Add the difference to the same row: "chênh −0.09 buy-in". Use fixed decimals within the row.

### R-5 (minor, wording): B-96 is not complete on the screens in scope
- `TourneyRun.tsx:340` hard-codes "Blind đi theo lịch 1.000/2.000, 1.250/2.500, 1.500/3.000, 2.000/4.000". The header two lines below says "1,000/2,000".
- `TourneyRun.tsx:364` reads "còn 165/1000 người" (the field size is not grouped), and `:304` reads "1000 người · 150 giải thưởng".
- `TourneyRun.tsx:490` writes "lệch dưới 0,3bb" with a decimal comma.
- `TourneyRun.tsx:487` and `:572` show buy-ins with `toFixed(3)` ("1.684 buy-in"), while the drill verdict uses `fmtBuyIns` with at most 2 decimals.
- The push/fold session report keeps "0.8042% pool" (4 decimals) in the EV column, which is what B-107 removed from the verdict.
- The grep guard misses all of these: it only matches `toLocaleString`. `IcmTab.tsx` is excluded on purpose (UX-3a).
- **Fix.**
  - Use `chipText`, `fmtInt` and `fmtBuyIns` in those places.
  - Write "0.3bb".
  - Use `pctShare` in `SessionReport`.
  - Add a test that the run setup text contains no `\d\.\d{3}`.

### R-6 (minor, wording): "3-max" / "6-max" for a short-handed final table
This is the same as poker-critic P-4.
- **Steps.** Push/fold Cấp 4, GG 8-max, 1,000 runners. The headers read "Bàn cuối (final table) · 6-max · còn 6/1,000" and "· 3-max · còn 3/1,000".
- **Why it is wrong.** "N-max" names the table format, and the event is 8-max. A player calls this "6-handed".
- **Fix.** When seats < tableSize, `spotTableLabel` should give "bàn 6 người (giải 8-max)".

### R-7 (major, wrong rule; not introduced by CLR-1): Chơi cả giải never lets another table bust in the hand the hero busts
- **Cause.** In `finishHand` (`tourneyRun.ts:584`), if the hero busts, the function returns before the field busts are drawn. The hero's place is therefore `left − i` at his own table only.
- **What happens.** At 10bb average, the model's own bust rate is 0.42 per table per hand: about 8 busts per hand over 19 tables. I saw this: 165 → 154, then 154 → 147 crossing the 150-paid bubble in one hand.
- **The real rule.** On the money bubble play is hand-for-hand (TDA, the rule on simultaneous eliminations). With about 8 other busts that hand, a hero who busts at 151 left would tie with them and share the prizes of the paid places among them.
- **What the app shows.** "hạng 151", prize 0.
- **Fix.**
  - Draw the field busts for the hand first, including the hand the hero busts.
  - During hand-for-hand (left > paid and left − busts ≤ paid), treat busts from different tables as tied and split the prizes of the places they span. Same-table busts keep the stack order.
  - Add a regression test with a seeded bubble hand.

## Closed by this diff (checked)
- B-95 for real fields (100 / 1,000 runners, freezeout and PKO, 6-, 8- and 9-max):
  - "Bubble bàn cuối" appears only when left = tableSize + 1.
  - "Bàn cuối" appears only when left ≤ seats.
  - The table split matches real balancing (9 → 5 + 4 at 8-max).
  - The Chơi cả giải FT-bubble start deals a 5-handed table at 9 left.
- The session report files hands under the label the header showed (my 8 hands: 1 mid, 7 FT). `tests/clr1.test.ts` passes (16).
- B-108: "Accuracy N/100" and "EV mất /100 QĐ" appear on the drill, the report and the run.
- B-107: the verdict is bb first ("mất 0.78bb (tương đương)").
- Pots, prices, uncalled bets and dead antes were correct in every spot I checked by hand (16 spots).

## Not in this diff (gaps that remain, for the backlog)
- Push/fold drill and run: min-raise / limp are not offered at 9–12bb, and the hands are still graded. The note is beside the buttons, but under the rule above a gap is acceptable only when it is said beside the buttons **and** not graded.
- Facing a shove, the re-jam is graded as a call (B-97 / R-4).
- Preflop drill: no free raise size, and no non-all-in 4-bet at 30bb.
- The model assumes everyone behind folds, even when the BB has 0.4bb left (Chơi cả giải, FT bubble, hand 1).

## Not checked
- The Preflop Study layout (B-105): tester's scope.
- The preflop drill session report.
- PKO and satellite in the browser. Satellite R-1 and R-2 come from the engine sweep with the header functions, not from a screen.
- IcmTab number format (UX-3a).
- Mobile layout.
- A full Chơi cả giải run to its finish screen: I read the finish text in code (`accuracy N/100`) but did not see it on screen.
- Giải tay đôi with the GTO bot or with 8 players.
