# Cross-check of the two poker-critic reports, on the real screens

Local build, port 4174, desktop 1280x800, 25/12/2026. The hands were clicked by scripts; I read the logs and screenshots.
**Played:** Đấu bot 116 hands plus two hidden-opponent sessions of 10, and 119 quick BB hands to find AA/KK/QQ. Giải tay đôi 5 runs (64 hands). Chơi cả giải 8 runs. Drills 32 hands plus 15 through the training plan.
Two tournament hands (drills P-1, P-3) were opened from a stored run I prepared, because they are rare. The app itself dealt and played them.
Shots: `crosscheck/`. Scripts: `qa/scripts/player-cross*`.

## Verdicts: poker-critic-play

| # | Verdict | What the player sees |
|---|---|---|
| P-1 no re-raise after the flop | **Confirmed** | All 10 times the bot raised my flop or turn bet without being all-in, I had only Fold / Call (7 flop, 3 turn). My 22 flop raises got 14 calls, 8 folds, no re-raise. The other 19 Fold / Call screens came after a bot all-in and are correct. `bot-sb25-gto-flop-facing-NOREraise.png` |
| P-2 no all-in, flop and turn | Flop **confirmed**, turn **overstated** | Flop: 0 of 75 decisions had an all-in, even with 20bb behind in a 19.5bb pot. Turn: 28 of the 53 decisions where it was possible did have one; it is missing when stacks are deeper. Raise to 11.8bb leaving 5bb is real. The limits text says "có thêm all-in khi stack ngắn so với pot", which is **false on the flop**. `bot-co30-station-flop.png`, `bot-btn20-bluffer-turn-facing.png` |
| P-3 no free size | **Confirmed** | One flop size. Sizes are listed only in the closed fold-out. |
| P-4 3-bet all-in only under 28bb; heads-up all-in only under 12.5bb | **Confirmed** | 20bb: Fold / Call / All-in. Giải tay đôi states both limits; Đấu bot states neither. |
| P-6 board all at once | **Confirmed** | All 13 preflop all-ins I sampled went from 0 to 5 cards in one step. |
| P-7 all-in shows the shorter stack | **Confirmed** | "All-in 29bb" with 49.5bb in front of me. `mini-shortjam.png` |
| P-8 automatic all-in at 2bb | **Confirmed**, minor | Seen once in 64 hands. The screen explains it. With exactly 2bb in the SB I was asked. |
| P-9 bot's folded cards shown | **Confirmed** | Also in Đối thủ ẩn danh. `hidden-notes2.png` |
| P-10 odd chip totals | **Confirmed, more visible than stated** | The chip bar read "Bạn 2.498 / Bot 1.502" at blinds 25/50 after one hand. `mini-unasked.png` |
| P-11 no dealer button | **Confirmed** | Only "SB" / "BB" labels. |

## Verdicts: poker-critic-drills

| # | Verdict | What the player sees |
|---|---|---|
| P-1 (checked as well) blind all-in loses without a showdown | **Confirmed, critical** | I hold A♣A♥, all-in for 1.5bb in the BB. BTN shoves A7s, SB calls QQ, board T 8 9 5 3. My aces win, yet the screen says "Bị loại ở hạng 165/1000". `run-p1-1.png` |
| P-2 app plays for you | **Confirmed** | Four all-ins made for me in 39 hands. In another run it called a 28bb shove with QQ, lost to KK and ended my tournament: "Bạn tự quyết định 0 tay". `run-p3-1.png` |
| P-3 no choice after shove + call | **Confirmed, worse than stated** | With KK in the BB the hand is never shown. The log says "CO shove 14bb → SB call"; it does not say I had KK or folded. |
| P-4 no call outside the BB | **Confirmed** | Cấp 2 dealt SB vs BTN 30bb as Fold / 3-bet / All-in. Study, BTN vs UTG 40bb: 77 is 100 % 3-bet (+0.44bb). The Study note admits the limit. |
| P-5 blind jumps | **Confirmed** | Steps seen: ×1.28 to ×1.64, and ×2.67 at a final table (7.5bb became 3bb). The header counts hands to the next level but never gives its size. `run-blind.png` |
| P-6 "ITM" before the money | **Confirmed, one exception** | Drill: "ITM (vừa vào tiền) … còn 10/45 người, 7 giải được trả". SNG: 8 left, 3 paid. Settings and ICM tab say nothing. The custom drill builder does warn: "Còn 8 người, 3 giải: chưa vào tiền". `drill-45-itm.png` |
| P-7 no pot, no price | **Confirmed** | Push/fold drill, preflop drill and tournament. `pf3-q1.png` |
| P-8 import: 3-bet "no solution" | **Confirmed** | AQs folded to a 3-bet: "chưa có lời giải (đang làm cây 4-bet / 5-bet)", while Study has "Gặp 3-bet". `hands-3bet.png` |
| P-9 PKO played without bounty | **Confirmed, fairly disclosed** | Clear line on the setup screen and at the end; none next to the grade. |

No finding was wrong. One was overstated (play P-2, the turn part).

## New gaps

### X-1 (critical) Flatting a big pair costs "6.57bb"
- Steps: Đấu bot, BTN – BB 40bb, you in the BB, call a 2.2bb open with AA. Seen twice: "Sai nặng, mất 6.57bb". QQ: 3.79bb.
- Study shows the same. BB vs BTN 40bb, AA: Call +4.37bb, 3-bet +10.50bb. At 25bb: +4.38 against +9.85. SB limp-call with AA at 20bb: +4.75 against +9.31.
- Real poker: 3-betting is best, but slow-playing aces is a small loss, not six blinds. The call is valued at less than the 5.5–5.9bb pot, as if no more money ever went in after the flop.
- This probably explains the player's U-7 (ATo / ATs flat "Sai nặng"). It inflates the session's EV loss and the match's "Cơ hội mất". The fold-out only mentions "đôi tầm trung".
- Fix now: do not grade a preflop call by this EV for strong hands, or cap the loss and say "EV của call bị ước lượng thấp" beside the grade. Real fix: value called pots from the postflop solver. That changes ranges, so the flops need solving again. `aa-flat-A.png`

### X-2 (major) BB jams strong hands into a limp
- Study, 20bb, BB gặp SB limp: AA all-in 97 %, JTs all-in 100 %. After an open at 25bb, AA and QQ are all-in 98 %.
- Real: with aces against a limp you raise small or check. The Study note covers suited connectors and small pairs, not big pairs.
- Fix: add big pairs to the note, and do not copy this node into the bots with the limp work before checking it.

### X-3 (minor) Hidden opponent: 10 hands can carry no information
- Session 2: I guessed GTO, the answer was "Call 3-bet nhẹ", both at 18 %. The app was honest ("chưa phân biệt được"). Half the hands ended with the bot folding preflop, and that flaw shows only when I 3-bet.
- In session 1 my guess was fixed before play and happened to be right, so it proves nothing.
- The notes are useful but closed by default, and the "try 3-bet" hint is at the bottom.
- Fix: open the notes by default; let the player always sit in the BB, or say which seat shows which flaw.

### X-4 (minor) Range text is too narrow
- "random", "ATC", "100%", "15%" and "T9s-54s" are rejected in Ranges or Equity. "Hand against any two" or "against a 30 % range" is the everyday question. There is no grid to pick a range in Equity.
- Fix: accept "random" and "x%", and add "Lấy từ Ranges".

### X-5 (minor) ICM tab has no deal calculator
- Values are right (50/30/20 stacks give 38.39 / 32.75 / 28.86 %) but shown as % pool and buy-ins only. At a final table players want money amounts, ICM chop against chip chop.
- Fix: an optional prize pool amount and a chip-chop column.

### X-6 (minor) Custom drill builder is push/fold only
- It works, and errors are clear ("SB shove 21bb là quá sâu"). But no min-raise, 3-bet or limp spot can be built, and the form does not say so in its title.
- Fix: name it "Tạo tình huống push/fold".

### X-7 (minor) Glossary skips words the app uses
- Missing: limp, 3-bet, flat, SPR, donk bet, c-bet, float, squeeze, pot odds. The 26 entries I read are correct.

## Looked right
- SB strategy trend against the reference: 15bb limp 39 %, all-in 42.5 %; 20bb limp 57 %; 40bb limp 53 %, raise 29 %.
- Equity: AKs vs QQ 46.0 %; duplicate and invalid cards are caught with a clear message.
- Training plan: 15 hands counted, 7 errors queued for review, no false weakness claimed.
- No page errors in the scripted runs; no sideways scroll at 390px on the seven tabs.

## Suggested order
1. Drills P-1 and X-1: the app tells the player something false.
2. Drills P-2 and P-3: never decide for the player; show the hand.
3. Play P-1 and P-2 (flop) in the same flop rebuild as the donk bet. Decide X-1 first, since it changes the ranges.
4. Text only: the false all-in sentence, "ITM", next blind size, import message, chip rounding.

Not tested: signed-in features, PKO bounty entry by seat, FGS, phone play of these tabs beyond the scroll check.
