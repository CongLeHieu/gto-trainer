# Verification of the fixes, round realism-10 (2027-01-01)

Build of 08b0e0a in `dist/`, port 4177, signed out. Played on screen: 6 hands of Chơi cả giải (bubble, 30bb), about 16 answers in Gặp shove và call, 12 hands of Đấu bot plus 2 replays from Hôm nay. Some of these were clicked by small scripts that print every question (`qa/scripts/r10-verify-*.cjs`); the numbers were checked in the engine.
"Read" = seen in the code or a unit test only, not on screen.

**Verdict:** the main findings are fixed, and every stack and pot I followed was right. Not ready to ship: one visible regression (N-1), and one pair of numbers that contradict each other in "Gặp shove và call" (N-2).

## New findings

### N-1, major, regression: Đấu bot adds one more setup line with every hand
- **Steps:** Đấu bot, Chia bài, finish the hand, Space, repeat. After 1, 2, 3, 4 hands there are 2, 3, 4, 5 lines "Bot GTO · BTN – BB, 40bb · bạn ngồi … (đổi)". Old lines keep the old seat, so the page says "bạn ngồi BB" and "bạn ngồi UTG" at once. "Chơi lại ván này" adds one too. They go when you leave the page and return. `verify/n1-two-setup-panels.png`, `qa/scripts/r10-verify-panels.cjs`.
- **Cause:** `PlayBot.tsx` lines 69 and 87: `<details>` and `<HandTable>` are siblings with the same key `${view.seed} ${st.repeat}`.
- **Fix:** give the details its own key, e.g. `setup ${view.seed} ${st.repeat}`. Add a check that `.pb-setup` occurs once after three hands.

### N-2, medium: the required equity differs from the pot odds when players are still to act (Gặp shove và call)
- **Seen, chipEV:** QQ in the LJ: prompt "cần khoảng 29% equity nếu chỉ tính chip", feedback "call cần khoảng 23%". JJ in the CO: 31% and 28%. K8s in the SB: 29% and 26%.
- **Measured (169 chipEV spots):** median gap 1.0 point, 90th percentile 3.4, maximum 7.9. In 85 of 169 it is a full point or more. In a separate sample of 30 spots, all 13 in the BB matched the pot odds to 0.1 point; the gaps came from seats with players behind.
- **Cause:** `overcall.ts` counts the players who may still call: they make the pot bigger and the hero's share smaller. The EV and the verdict stay right. The screen does not explain it, and near the money it says "phần còn lại là ICM", which is then not true of the whole difference.
- **Fix:** with players behind, add "đã tính cả người sau bạn có thể call". Near the money, say "phần còn lại là ICM và người sau bạn".

### N-3, minor: the note on loose raises also appears for good hands
- **Measured:** bubble 30bb, KJo in the CO all-in (raise 2bb is 100%, fold loses 0.24bb); 98o in the BB all-in over a raise; final table, ATo in the BB all-in (fold loses 1.27bb). All meet the condition for "raise tay yếu mất ít hơn". The mistake there is the size, not a weak hand. Engine check of the same condition, not seen on screen.
- **Fix:** show it only when fold is the best option.

### N-4, minor, older: the all-in on the flop is not graded and the buttons do not say so (Chơi cả giải)
- **Seen:** 66 on the BTN, flop Q 2 2, All-in 28bb: afterwards "không chấm: cỡ bạn chọn không có trong lời giải". Beside the buttons only "Ở flop, cỡ tự nhập không được chấm", but this all-in is a normal button. The review also leaves it out of the options when another one was chosen.
- **Fix:** "Ở flop, all-in và cỡ tự nhập không được chấm" when the all-in is not in the solution; same on the setup page.

### N-5, minor: two different places for the same bust
- **Seen:** title "Bị loại ở hạng 151/1,000 (đồng hạng với 2 người ở bàn khác…)", hand line "bị loại (hạng 153)". I did not check whether this is older.
- **Fix:** use the shared place in both.

### N-6, minor: Soi hand at 768, "Các lựa chọn với …" is not aligned
One card has it at the left edge (x = 44), another in the middle (x = 401). `verify/hands-768.png`.

## Equity and required equity against an own calculation
`qa/scripts/r10-verify-over.mts`: own deals from the same ranges, own pots, same ICM function. All rows are in the BB with one caller. Percent; EV in bb.

| Spot | Pot odds | App: equity / needed / EV | Own: equity / needed / EV |
|---|---|---|---|
| chipEV, ATo, call 4.63 | 25.9 | 26.6 / 25.9 / +0.12 | 26.2 / 25.9 / +0.05 |
| chipEV, 93o, call 8.60 | 28.4 | 20.3 / 28.4 / −2.45 | 20.3 / 28.4 / −2.44 |
| chipEV, T9o, call 7.03 | 27.5 | 27.7 / 27.5 / +0.05 | 27.6 / 27.5 / +0.02 |
| chipEV, Q8s, call 6.83 | 27.3 | 28.6 / 27.3 / +0.33 | 28.2 / 27.3 / +0.22 |
| bubble, AQo, call 7.47 | 27.8 | 31.0 / 30.4 / +0.10 | 31.0 / 30.6 / +0.13 |
| bubble, 98o, call 2.40 | 21.4 | 25.9 / 39.9 / −1.62 | 24.9 / 40.1 / −1.69 |
| near bubble, 55, call 2.90 | 22.0 | 28.4 / 35.2 / −0.83 | 28.2 / 35.3 / −0.85 |

With a side pot the app's "equity" is the share of all chips the hero can win, not the chance to win (JTo: 35.3 against 28.3). The verdict is right, but the Equity page would show another number.

## Findings of realism-checker.md

| | Result |
|---|---|
| R-1 | Fixed. 83o opened, check flop, bet turn: every solved option has its EV, and the sentence for hands outside the range is there |
| R-2 | Fixed on the setup page (all-in on the flop still missing, N-4) |
| R-3 | Fixed. 92o in a 3-bet pot: no percentages, reason given |
| R-4 | Fixed in the code (read); the case did not come up |
| R-5 | Fixed in the code (read) |
| R-6 | Fixed in the code (read); the case did not come up in 12 hands |
| R-7 | Fixed: "Bạn raise, CO raise" |

## Findings of player.md

| | Result |
|---|---|
| U-1 | Answered in words: both the exercise and the review box say that these mistakes do not come back as cards. Still a gap: no review cards |
| U-2 | Answered with a note under the grade (32o-type opens near the money); too wide, N-3 |
| U-3 | Answered in words with a link to the settings (read; no leak was imported). The drill still uses another tournament |
| U-4 | Fixed, numbers right; see N-2 |
| U-5 | Partly: a costly bot hand can be played again from Hôm nay with the same cards, flop, turn and river, and is not counted. Still no list of all hands, and imported hands cannot be opened |
| U-6 | Fixed: 32.5, 36, 39.5bb after won pots; 116.6bb for the villain after a showdown |
| U-7 | Fixed by unit test (read); on screen only without a bet pending |
| U-8 | The change meant for it caused N-1. Phone not tried |
| U-9 | Fixed: no note for a hero who is all-in with the call |
| U-10 | Fixed |
| U-11 | Fixed: "ICM và bounty" and the sentence on flops seen; beginner text read |

## Findings of ux-critic.md

| | Result |
|---|---|
| D-1, D-2 | Fixed at 1280 and on a phone (`r10-fixes.cjs`, all 12 checks pass) |
| D-3 | Fixed: detail beside the grid at 1280 |
| D-4 | Fixed: cards at 768, nothing cut; see N-6 |
| D-5 | Fixed: 30 of 30 flops add up to 100 |
| D-6 | Changed (read), not looked at |
| D-7 | Partly: few-flop rows and folded seats changed (contrast not measured). I found no change for the blue diamonds |
| D-8 | Changed (read) |
| D-9 | Changed (read): a call has its own class and colour |
| D-10 | Fixed: "dưới 1% pot" |
| D-11 | Fixed: SRP and "5.9bb" seen, the rest read |
| D-12 | Fixed: two sizes show (2) and (3), B takes the smaller; links 40px on touch; focus on the confirmation line. Link in the plan read only |

## Decision types, screens that changed

| Decision | Verdict |
|---|---|
| Chơi cả giải, preflop and after the flop | options match; flop all-in ungraded without notice (N-4) |
| Gặp shove và call | options match; numbers right, explanation incomplete (N-2) |
| Đấu bot, before and after the flop | options match; page layout broken (N-1) |
| Soi hand | matches |

## Not checked
"Chơi lại ván này" while another hand is in play, or after the flop set changes; signed in; PKO and satellite; the unnamed opponent; Giải tay đôi; an ICM solve to its end; phone beyond `r10-fixes.cjs` and the lookup page.
