# CLR-1 verify: realism-checker

I checked branch `feat/CLR-1-clear-verdicts`, worktree `/home/user/wt-clr1`, at HEAD 0059107.
- **Build.** `dist/` was older than f2c6c26, so I ran `npm run build` again. I served it with `npx vite preview --bypass-lock --port 4177` and stopped the server afterwards.
- **Hands played by hand** with `qa/scripts/table.cjs` (`TABLE_PORT=9377`), 12 in total:
  - **Chơi cả giải, 6 hands:**
    - Q5o SB fold vs a BTN shove.
    - J8o iso-jam over a shove.
    - Q2o SB shove.
    - Q6o fold vs a shove and a call.
    - AQs call vs a 33.8bb shove, with a 3-way side pot.
    - 33 iso-jam over a 1.2bb shove and a call.
  - **Preflop 15–60bb, 2 hands:** QQ slow-play call vs a CO open, and A9o call.
  - **Push/fold Cấp 4, 4 hands:**
    - KJo call (timebank ran out).
    - 73o shove.
    - ATo shove.
    - 77 call vs a shove.
  - I then opened the session report.
- **Volume.**
  - New script `qa/scripts/CLR-1/realism-verify-pfd.cjs` played 550 preflop-drill hands in the browser with random buttons (two runs, 150 + 400 hands). It collected every verdict where the chosen button has the highest EV in the shown table: 132 verdicts.
  - I re-ran `qa/scripts/CLR-1/realism-header.test.ts` for R-1 and R-2.

## Decision table (changed screens)

| Decision / screen | Real table | App now | Verdict |
|---|---|---|---|
| Preflop drill, the player picks the top-EV action | the higher-EV play is never "wrong"; a mixed hand is fine either way | "Chuẩn · All-in 29bb là lựa chọn tốt nhất với AKo (ngang 3-bet 8bb: EV chênh dưới 0.01bb)", with ✓ on both buttons. No "tốt nhất là", "EV mất" or "0.00bb" in 132 top-EV picks | **fixed** (R-3) |
| Preflop drill, the pick is 0.005–0.015bb below best | both fine | "Ổn · Bạn chọn All-in 19bb; tốt nhất là Call — EV mất 0.01bb", while the table shows "+0.41bb / +0.41bb". Seen 2 times in 550 hands | minor leftover (R-3b) |
| Preflop drill, slow-playing a strong hand | calling QQ is a normal line | "Hơi lệch … EV mất 0.29bb", with a note saying the loss is capped; the table shows 3-bet +6.75 and call +3.68 | misleading number (R-8, not from this diff) |
| Push/fold verdict | — | "Shove là lựa chọn tốt nhất với ATo". A loss reads "mất 0.18bb tương đương (ICM)" | OK |
| Push/fold $EV row | the $EV difference beside the two values | "call 47.63 buy-in (4.76% pool) · fold 47.87 buy-in (4.79% pool) · call − fold -0.24 buy-in" | **fixed** (R-4). Sign style is mixed (R-4b, minor) |
| Push/fold drill pot line, facing a shove with players behind | the pot is everything in the middle (17bb) | "BTN shove 14.5bb … Pot 13bb, call thêm 10bb" (effective pot) | wording (R-9, not from this diff) |
| Session report, worst mistakes | — | "0.18bb (0.02% pool)" | **fixed** (R-5) |
| Chơi cả giải setup and header | one number style | "1,000 người · 150 giải thưởng"; "Blind đi theo lịch 1,000/2,000, 1,250/2,500 …"; "còn 9/1,000 người" | **fixed** (R-5) |
| Chơi cả giải verdict and price note | — | "lệch dưới 0.3bb"; "EV mất 1.28bb (2.91 buy-in)"; "ICM: 0.29% pool = 2.91 buy-in" | **fixed** (R-5) |
| Chơi cả giải chips | uncalled bet returned, side pots | All 6 hands summed to 90bb (±0.1 display rounding). AQs side pot 8.1 + 19.6 → 27.7bb, as shown. Uncalled iso-jam returned, 27.7 → 23.7 | OK |
| Push/fold FT header | "6-handed" | "Bàn cuối (final table) · 6-max / 4-max / 3-max" | open (R-6 → B-124) |
| Satellite random tables | 11 left at 8-max = 6 + 5 | still "Bubble · 8-max · còn 11/100, 10 trả" (16/25 draws), and "ITM (vừa vào tiền) … 1 trả" in 14 cases | open (R-1, R-2 → B-122) |
| Chơi cả giải hero bust on the bubble | hand-for-hand ties | `tourneyRun.ts` not changed | open (R-7 → B-123) |

## Status of the CLR-1 findings

| ID | Status |
|---|---|
| R-1 satellite full table | **open**, deferred B-122. The sweep output is unchanged |
| R-2 satellite "ITM" = the bubble | **open**, deferred B-122 |
| R-3 verdict after picking the top-EV action | **fixed**. 0 bad verdicts in 132 top-EV picks. Ties get ✓ on both buttons. "đặt cả stack" now appears only with the deep rule. One leftover (R-3b) |
| R-4 $EV row with no difference | **fixed**. The row shows "call − fold -0.24 buy-in", with fixed 2 decimals. Below 0.01 it shows "0.0054 buy-in" |
| R-5 number formats | **fixed** on every place I listed (TourneyRun setup and header, "0.3bb", `fmtBuyIns`, session-report `pctShare`) |
| R-6 "3-max" FT | **open**, deferred B-124 |
| R-7 bubble busts and hand-for-hand | **open**, deferred B-123 |

## New or leftover findings

### R-3b (minor, misleading): equal-looking EVs graded "Ổn … tốt nhất là X — EV mất 0.01bb"
- **Seen.** "Bạn chọn All-in 29bb; tốt nhất là 3-bet 8bb — EV mất 0.01bb", while the table reads 3-bet 8bb "79% +3.08bb" and All-in "21% +3.08bb". This happened 2 times in 550 random hands.
- **Cause.** The "even" threshold is `TOP_NOTE_BB` = 0.005, while the table rounds to 0.01. So a gap of 0.005–0.015 shows as equal in the table but as a 0.01bb loss in the verdict.
- **Real table.** Both plays are fine: this is a mixed hand at equal EV.
- **Fix.** Pick one of these:
  - Treat a gap that rounds to 0.00 in the table as even (`< 0.015`, or compare the rounded values).
  - Show the table to 3 decimals when the gap is below 0.02.

### R-4b (minor, wording): mixed sign style in the $EV row
- **Seen.** The bb row reads "−0.68bb" and "+0.38bb" (Unicode minus, explicit plus). The $EV row reads "call − fold -0.85 buy-in" and "shove − fold 0.46 buy-in" (ASCII hyphen, no plus).
- **Fix.** Use `signed()` for the $EV difference.

### R-8 (major, misleading; not from this diff): a capped loss is shown as "EV mất"
- **Steps.** Preflop 15–60bb, Cấp 1. BB vs CO open 2bb, 30bb, QQ, press Call.
- **Seen.**
  - The verdict: "Hơi lệch · EV mất 0.29bb".
  - `CALL_LOW_NOTE` beside it, which says the loss is capped at Hơi lệch.
  - The table: 3-bet 8bb +6.75bb, call +3.68bb.
- **Why it misleads.** The number shown as "EV mất" is the cap, not the model's gap of 3.07bb. Calling QQ there is a fine real-table line, so softening the grade is right. But the number reads as a measured EV loss, and the session's "EV mất" total adds it as one.
- **Fix.** Write "mô hình: kém 3.07bb; tính 0.29bb vì …" (show both numbers), or label the tally "điểm trừ".

### R-9 (minor, wording; not from this diff): the push/fold drill "Pot" is the effective pot
- **Seen.** "BTN shove 14.5bb. Bạn ở SB với 10.5bb … Pot 13bb, call thêm 10bb", with BB 65bb still to act. The chips in the middle are 14.5 + 0.5 + 2 = 17bb.
- **Correct parts.** The price (43%) is right. Chơi cả giải already writes this case well: "Pot 36.3bb (bạn thắng được tối đa 14.5bb)".
- **Fix.** Use the same wording in the drill.

### Seen, not a finding
- Cấp 4 timebank. The timer ran out while I typed, and the app auto-folded with "Hết giờ thì tự fold như ở bàn thật". That is real-table behaviour on a level that turns on the timebank.
- Chơi cả giải verdict casing. It writes "Chuẩn fold là lựa chọn tốt nhất với Q5o" in lowercase, while the drill capitalises. This is cosmetic.

## Not checked
- Giải tay đôi and Đấu bot: the `PlayMini.tsx` diff is a rename only.
- The Preflop Study first screen (B-126).
- IcmTab numbers.
- Mobile layout.
- A Chơi cả giải run to its finish screen.
- The replay table size (reviewer R-2): tester's scope.
- I did not see the "đặt cả stack" deep-rule note on screen for a top-EV pick. It is covered by `tests/clr1-fix.test.ts`.
