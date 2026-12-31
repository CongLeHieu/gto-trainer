# cycle-2026-12-31: player dogfood (production)

Site: https://gto-trainer-hazel.vercel.app, 2026-12-31. Driven by hand with `qa/scripts/table.cjs` (desktop 1280x800 on port 9344, phone 390x844 on port 9345). Screenshots: `qa/reports/cycle-2026-12-31/player/`. Helper scripts: `qa/scripts/player-c1231-*.cjs`.

## Modes played (rotation: least recently played first)
Earlier reports covered Đấu bot with named bots, Giải tay đôi and Chơi cả giải (realism-1, realism-2), and push/fold Cấp 1, 2, 4 plus preflop Cấp 1-4 with chipEV (realism-2). Not played until now: the hidden opponent, push/fold Cấp 3, the preflop drill with ICM, and the ICM, Equity and GGPoker-import screens. This cycle covered exactly those.

| Mode | Screen | Hands decided by me |
|---|---|---|
| Đấu bot, Đối thủ ẩn danh (CO vs BB 30bb, me in BB), guessed the type at the end | desktop | 5 (+1 vs Bot GTO before the switch took effect, +1 on phone) |
| Push/fold drill, Cấp 3, Bàn ngẫu nhiên, ICM, plus the session report | phone | 10 |
| Preflop 15-60bb drill, Tự chọn, all 12 spot types, ICM mid, then PKO + Bubble | desktop | 19 (+2 blind folds to skip pre-dealt hands, not counted) |
| Tra cứu: ICM (8 custom stacks), Equity (AhKh vs QQ+,AK) | desktop | n/a |
| Soi hand: GGPoker Bounty Hunters hand, pasted | desktop | 1 graded decision |

All 36 counted decisions were made one at a time from the screen. I played some odd lines on purpose: a 3-bet light with K5o, a donk lead with QJ on K42, a delayed probe with T7, a 49bb jam over a limp with Q2o, and an isolation raise with J5s.

Not played this cycle: Giải tay đôi, Chơi cả giải, the named bots, push/fold Cấp 1/2/4, the drill builder ("Bài drill của tôi"), the Lời giải, Bảng push/fold, Range and EV views, the PokerStars import, the Hôm nay plan beyond the first screen, and sign-in.

## Personas

### 1. Rec MTT player: "stop punting short-stacked at ICM" (push/fold Cấp 3, phone)
- Achieved: yes. Satisfaction: 8/10.
- 10 hands. The feedback is fast (each deal under 1s), the reasons are clear (equity needed vs equity held, bubble factor), and the session report pointed straight at my leak (calling shoves from the BTN, 0.79bb). "Drill lại 2 lỗi này" (re-drill these two mistakes) is exactly what I want.
- Frustrations: the stage label on a 5-max table with 9 left is wrong (U-3); "27.888 buy-in" reads as 27 thousand (U-4); I can't jam over a short shove to isolate (U-5); in the SB, limping is not offered.

### 2. Serious grinder: "drill ICM bubble preflop spots at 20-40bb" (preflop drill, desktop)
- Achieved: partly. Satisfaction: 5/10.
- Changing the stage to Bubble in Thiết lập giải did nothing until I reloaded the page (U-1). Before that, every spot said "Giữa giải (mid)".
- Of the first 7 spots, 5 were BB vs SB limp, although all 12 types were on (U-6).
- One verdict contradicted its own table (U-2). The model recommends limp-then-jam 40bb with Q2s on the bubble, and shows deep jams as almost free (U-7).
- Stacks are always equal around the table, and PKO bounties are ignored. The app says both honestly, but that isn't a real bubble.

### 3. High-stakes pro: "read an unknown opponent, check ICM numbers, grade my GG hands"
- Achieved: partly. Satisfaction: 6/10.
- The hidden opponent is the best part of this cycle. After 5 hands I guessed "Hay bluff" correctly, and the answer screen gives the probability of each type and honestly says 5 hands is partly luck.
- The ICM table is monotone and sensible. Equity is correct (41.7%, in 0.6s). The GG hand parsed correctly (CO, 15.5bb, ante 12.5%).
- Frustrations: the GG import grades a bounty tournament with chipEV and offers no way to give payouts or stage (U-8). The end-of-hand stacks and pot in Đấu bot show stale numbers (U-9). The bot is labeled "All-in" while it keeps 1bb (U-10). The T7o defend graded -0.15bb looks doubtful.

## Findings

### U-1: Changing Thiết lập giải does not reach the running preflop drill until a reload
- Type: bug. Severity: high.
- Steps:
  1. Open Preflop 15-60bb, choose Tự chọn and ICM, and press Bắt đầu drill.
  2. Open Thiết lập giải, set Giai đoạn = Bubble and Loại giải = PKO, then press Lưu.
  3. The header now reads "PKO", but the next 5+ spots (including after Tiếp) still say "Giữa giải (mid) · còn 500/1.000 người".
  4. After a page reload: "Bubble · còn 151/1.000 người" plus the PKO note. The reload also wiped the session stats.
- Expected: the next hand uses the saved setup, or the app says "applies from the next session".
- Screenshot: `player/setup.png` (dialog), `player/preflop-bubble.png` (after the reload).

### U-2: The verdict names Call as best while the table shows All-in with higher EV
- Type: bug. Severity: medium.
- Steps:
  1. In the preflop drill (ICM, Bubble, 40bb), deal "SB limp, gặp BB raise 3bb" with Q2s.
  2. Fold.
- Screen: "Hơi lệch: Bạn chọn Fold; tốt nhất là Call — EV mất 0.18bb". The table shows Call 4% +0.18bb and All-in 96% +0.20bb.
- Expected: the best action is the highest-EV one (All-in), or the app explains why jams are excluded from "best".
- Screenshot: `player/preflop-limpjam.png` (the next spot of the same type, T8o, where the verdict is consistent).

### U-3: The push/fold drill labels a 5-max table with 9 left as "Bubble bàn cuối"
- Type: content. Severity: medium.
- Steps: push/fold, Cấp 3, Bàn ngẫu nhiên, and I got "Bubble bàn cuối · 5-max · còn 9/1.000 người" twice.
- Expected: per the setup dialog, the final-table bubble is "còn 1 bàn + 1 người" (one table plus one player), so 6 left for 5-max. The session report then files those hands under "Bàn cuối", a different label for the same hands.
- Screenshot: `player/pf-phone-1.png`.

### U-4: Number format mixes Vietnamese and English separators
- Type: content. Severity: medium.
- Steps: in the push/fold feedback, see "EV shove 2.789% pool = 27.888 buy-in" next to "còn 9/1.000 người". The header and ICM tab show "1,000 người" and "1,000 entry", and the Equity tab shows "100,000 mẫu".
- Expected: one convention. In vi-VN, "27.888" reads as 27,888 buy-ins.
- Screenshot: `player/pf-phone-1.png`, `player/icm.png`.

### U-5: Facing a short shove with players behind, there is no jam-over option
- Type: missing-feature. Severity: medium.
- Steps: push/fold, HJ shoves 6.5bb, I'm on the BTN with 10bb and K9o, and the SB and BB are still to act. The buttons are only Call and Fold.
- Expected: a real player chooses between flatting 6.5bb and jamming 10bb to isolate. At minimum, the app should say beside the buttons that "Call" stands for both and that the players behind are treated as folding.

### U-6: The preflop drill deals BB vs SB limp far more than other spots
- Type: friction. Severity: medium.
- Steps: Tự chọn with all 12 types on, Tự nhiên dealing. Spots 1, 2, 5, 6 and 7 were "BB vs SB limp", and spots 4 and 9 were "SB limp, gặp BB shove". So 7 of the first 9 were limp pots.
- Expected: a mix close to how often each spot happens, or a visible weighting.

### U-7: ICM model outputs a pro would not trust, shown without a warning
- Type: content. Severity: medium.
- The Q2s limp, then jam 40bb over a BB raise on the bubble, at 96%.
- A 59bb open-jam with Q6s over an UTG open costs only -0.16bb. A 60bb BTN open-jam with J9o costs only -0.29bb.
- A 49bb jam over a limp with Q2o costs -0.64bb, and the "Equity all-in 49%" shown is against the whole limp range, not against the hands that call.
- On the bubble with equal 40bb stacks, a 39bb jam with Q4s over an SB open is shown as +0.24bb.
- Expected: deep-jam EVs flagged as a model artifact, as the limp note already does, and equity shown against the calling range.

### U-8: Hand-history import grades bounty and ICM tournaments as chipEV with no override
- Type: missing-feature. Severity: medium.
- Steps: paste a GG "Bounty Hunters" hand into Soi hand.
- Screen: "Chấm theo chipEV vì lịch sử hand không có bảng trả thưởng (chưa tính ICM, bounty)" (graded chipEV because the hand history has no payout table).
- Expected: let me pick payouts, stage and bounties (for example, reuse Thiết lập giải) so the grade matches my tournament.
- Screenshot: `player/hh-gg.png`.

### U-9: Đấu bot end-of-hand stacks and pot show stale values
- Type: visual. Severity: low.
- Steps: as BB, 3-bet to 9bb, and the bot folds.
- Final screen: "Bạn còn 26.8bb", "Pot 5.9bb", which is neither my stack after the 3-bet nor after winning. Hand 1 was the same (won the pot, "còn 39bb").
- Expected: final stacks after the pot is awarded.

### U-10: The bot's "All-in 20bb" while it keeps 1bb
- Type: content. Severity: low.
- Steps: CO 30bb vs BB, 3-bet pot, flop check. The bot shows "All-in 20bb · còn 1bb".
- Expected: "Bet 20bb (bạn all-in)" (bet 20bb, puts you all-in), since the bot covers me.

### U-11: Selecting "Đối thủ ẩn danh" did not take effect at first
- Type: friction. Severity: low.
- Steps: on a fresh load, choose Đối thủ ẩn danh, then Chia bài. The hand was dealt against "Bot GTO".
- Note: clicking the option text may not have changed the dropdown, so this may be partly my tool. Also, when focus is on a dropdown, Space does not deal the next hand. Only "Ván tiếp" works.
- Screenshot: `player/hidden-1.png`.

### U-12: Phone details
- Type: visual. Severity: low.
- The setup button shows only "⚙..." on the phone.
- Phone buttons still say "(Space)", "(F)" and "(2)".
- On the phone bot table, there is a large empty gap between my cards and the action buttons.
- BTN vs BB in Đấu bot offers no limp; this is disclosed as "Preflop bot chỉ biết các cỡ ở trên" (the bot knows only the sizes above).
- Screenshot: `player/bot-phone.png`, `player/pf-phone-feedback.png`.

### Positive (observed)
- The hidden-opponent answer screen: probabilities per type, an honest luck caveat, and hints on which actions reveal a type. Screenshot: `player/hidden-answer.png`.
- The push/fold Cấp 3 feedback (ICM bubble factor, equity needed vs held) and the session report, with breakdowns by stage, position and stack plus a re-drill of the worst mistakes. Screenshot: `player/pf-phone-report.png`.
- Speed: drill deals under 1s, ICM preflop spots solved instantly (under 50ms wait), Equity in 0.6s, HH analysis about 4s.

## Top 5 to increase satisfaction
1. Make the tournament setup take effect on the next dealt hand in every drill, without a reload or lost stats (U-1).
2. Make the "best action" verdict agree with the EV table, and flag deep-jam and limp-jam outputs as model artifacts (U-2, U-7).
3. Fix stage labels and number formatting so ICM context and buy-in values read correctly in Vietnamese (U-3, U-4).
4. Offer the jam-over (isolation) option against short shoves, plus limp where real players have it, or label clearly that they are missing (U-5, U-12).
5. Let the hand-history import grade with ICM/PKO from a chosen setup (U-8), and balance the preflop drill's spot mix (U-6).
