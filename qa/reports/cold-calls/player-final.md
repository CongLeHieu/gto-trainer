# Player final check: release candidate, phone 390x844, http://localhost:4178

By hand: 5 Đấu bot hands (1 BTN – BB 40bb, 4 SB – BB 25bb; one after the bot's limp, one after mine), 8 hands of one Giải tay đôi match (bot "Fold quá nhiều", stopped after hand 8, 1,655–2,345), 6 Preflop drill hands at Cấp 4 (one after a cold call, one facing a squeeze), lookup BTN vs CO open at 40bb. No desktop pass, no volume script, no stack under 12.5bb reached.

Verdict: ship. No blocker; U-1 and U-2 first after release. Pots, stacks, chips and prices were right wherever I checked them. Missing sizes were named beside the buttons.

## Findings
- U-1 (content, medium) Drill, SB T9o limp, BB raises 3bb, 20bb: fold is "Sai −0.45bb", all-in is as good as call (+0.45), because T9o has 52% against the BB's raising range. No caveat. The bot screen refuses to grade that same raise because "mô hình raise cả tay rất yếu… khác xa người chơi thật". Against a real raising range the jam is a punt. Related to R-11, which covers only the bot side.
- U-2 (content, medium) Match hand 2, 75o in the BB after a limp: the screen says "Raise ở đây không được chấm", then Check is "Hơi lệch −0.29bb, tốt nhất là Raise 3.5bb", counted in the hand's EV loss. (32o check in hand 6 was "Chuẩn".)
- U-3 (content, medium) Lookup BTN vs CO, 40bb: 3-bet 6bb is "tốt nhất" 100% with 54o and 65o (+0.07) and 75% with 43o, while A5s only calls and 75s is a pure fold (3-bet −0.13). The hand panel only says the options are nearly equal. Earlier QA took these hands out of the drill; the lookup still shows them.
- U-4 (friction, medium) Drill AQs, SB vs UTG+1, 25bb, after Call: "tốt nhất là 3-bet 8bb", next line "RNG 54 → All-in 25bb", table All-in 84% / 3-bet 16%. Two different answers, and a loss given as both 0.29 and 0.52bb. Shot: /tmp/pl-final/b.png (not kept in the repo).
- U-5 (content, low) Đấu bot AJo, SB 25bb: note says "Limp hay raise gần ngang nhau"; the solver plays All-in 98%, Limp 2% (marked "tốt nhất"), Raise 0%. The note does not mention all-in.
- U-6 (content, low) SB 25bb: limping 95o costs 0.15bb, limping 32o 0.13bb. The worse hand should not lose less.
