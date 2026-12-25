# Player review: realism-1 (experienced MTT player, no docs read first)

Local build, port 4174, 25/12/2026. Desktop 1280x800, quick phone pass 390x844.

**Played.** Đấu bot: about 50 logged hands on all 4 tables, both seats, bots GTO / Hay bluff / Call quá rộng / Call 3-bet nhẹ (plus a 16-hand screenshot run). Giải tay đôi: 3 runs (1, 9 and 18 hands, all lost). Chơi cả giải: 2 full runs (14th after 90 hands, 53rd after 38) plus 20 hands of a third.
Drills: 10 push/fold (level 3), 14 preflop (level 4). Hands tab: `hand-mau.txt`, 8 hands.
Hands were clicked by scripts with a rough policy; I read the logs decision by decision. Hidden opponent and the ICM / Equity tabs were not played.

**Goal:** play poker as at a real table and learn from it. **Achieved:** partly. **Satisfaction:** 5/10.
Biggest frustrations: the app goes all-in for me in "Chơi cả giải"; I cannot re-raise after the flop; one bet size on the flop; button strategy that folds 87s.

**What was right.** Pot + stacks stayed constant at every logged Đấu bot decision (80.5 / 60.5 / 50.0 / 40.5bb, ±0.1 rounding). Heads-up order, blinds, BB ante, uncalled chips returned, split pot and bust-out places looked right. No duplicate cards seen. No page errors or sideways scroll. Bot answers in under 2 s.

## Findings (best first)

| # | Sev | Screen | Real option missing or wrong |
|---|---|---|---|
| U-1 | critical | Chơi cả giải | App moves all-in or calls all-in for the player |
| U-2 | major | Đấu bot | No re-raise or all-in when my bet is raised (flop, turn) |
| U-3 | major | Study / Preflop drill | BTN 50bb folds 87s, 76s, 65s, 97s but opens K5o, Q8o, Q5s |
| U-4 | major | Đấu bot, Giải tay đôi | One flop size; no free size on any street |
| U-5 | major | Chơi cả giải | Everybody only shoves or folds, up to 49bb deep |
| U-6 | major | Preflop drill | No flat call outside the big blind |
| U-7 | major | Đấu bot, Giải tay đôi | Flatting ATo / ATs in BB is "Sai nặng", 1.0–1.4bb |
| U-8 | major | Push/fold drill | 18.5bb UTG shove; folding 87o to it is "Sai" |
| U-9 | major | Hands | 3-bet spots and limped pots not graded; preflop only |
| U-10 | major | Đấu bot | Showdown does not say why I lost (same hand name twice) |
| U-11 | major | Đấu bot | Same flops come back; text hidden in a fold-out |
| U-12 | major | Chơi cả giải | Blinds jump about ×1.5–2 per level; setup says ×1.25 |
| U-13 | major | Giải tay đôi | Under 12.5bb only all-in or fold |
| U-14 | minor | Chơi cả giải, drills, Đấu bot | Pot, blinds, dead money not shown |
| U-15 | minor | Đấu bot | Preflop: one open, one 3-bet size; only blind-versus-opener tables |

### U-1 critical: the app risks my tournament life for me
- Steps: Chơi cả giải, default settings, Bắt đầu giải, press Ván tiếp.
- App: "Tay này mô hình chơi thay bạn: shove". Seen: A9s HJ 15bb, AJo UTG+1 15bb, T9s LJ 15bb, QTo CO 17.9bb. K6s was jammed for 30.9bb from CO into a 15.3bb BB with A7s, and lost half the stack. AK in BB was made to call a 22.3bb shove.
- In the 90-hand run (default settings) I decided 13 hands and the app played 11 for me. In my first try I had 0 decisions in 20 hands and two automatic all-ins. Turning off "Tự fold tay rác" does not stop it (16 mine, 5 automatic).
- Real: nobody moves my chips. At 15–30bb I min-raise, fold, or shove by choice.
- Smallest honest fix: always ask. Offer Fold / All-in (and Call) and say the hand is not graded; add a min-raise later. State on the setup screen that this is push/fold only. Flops: no.
- Shots: `player/tour-1.png`, `player/phone-tour.png`.

### U-2 major: no re-raise after the flop
- Steps: Đấu bot, SB – BB 25bb, bet the flop until the bot raises. Example: board 9♠6♣4♠, I bet 3.7bb, bot raises to 11.1bb, I have 18.1bb. Offered: Fold, Call 7.4bb only.
- Also 40bb 3-bet pot: 44 on 5♦3♥2♣, bot raises to 22.6bb, 16.2bb to call with 23.6bb behind, no all-in. Turn: bet 2.7bb, raised to 10.8bb, 35.1bb behind, no re-raise. All 6 cases I met were Fold / Call.
- Real: all-in is always legal here, and is the main play with sets, two pair and big draws at this depth. The screen does not say it is missing; the limits text lists sizes but not this.
- Fix: add All-in facing a raise on every street. Flops: probably yes for the flop; turn and river are solved live.
- Shot: `player/bot-no-reraise.png`.

### U-3 major: button strategy a real player would reject
- Steps: Study, Preflop 15–60bb, 50bb, BTN, open. 87s, 76s, 65s fold 100%, 97s folds 98%. K5o, K6o, Q8o, A2o, Q5s, K2s raise 100%.
- The drill marks opening 87s on BTN 50bb "Hơi lệch" (−0.07bb), "Tay thuần".
- Real: these suited connectors are standard button opens at 50bb, ahead of K5o. This teaches the wrong habit.
- Fix: do not mark a deviation this small as a mistake, and warn that suited connectors are undervalued by the postflop estimate. Then correct the estimate. Flops: only if the preflop grid changes.
- Shots: `player/study-btn50.png`, `player/pre-a.png`.

### U-4 major: bet sizes are fixed
- Flop: Check or Bet 50% only (33% in 3-bet pots). Turn 50 / 100%, river 33 / 75 / 150%. One raise size. No all-in with a deep stack, no slider or typed amount.
- Real: any amount from 1bb to all-in; 25–33% is the most common flop c-bet in MTTs.
- Fix: add a 33% flop bet and an all-in; say beside the buttons "cỡ bet cố định để chấm được". Flops: yes.

### U-5 major: opponents shove 25–49bb
- Seen in Chơi cả giải: HJ shoves K4s for 49.1bb; UTG shoves 40.2bb with JTo; HJ 30.2bb ATo; UTG+1 25.3bb. Average stack is 15–25bb, so this is common.
- Real: these stacks min-raise. The field also collapses (165 to 99 players in 20 hands).
- The limit is only in a closed fold-out. Fix: say it on the setup screen, and cap opponents' stacks or start nearer 10bb average until small raises exist. Flops: no.

### U-6 major: only the big blind may call
- Drill: SB vs BTN open 40bb offers Fold / 3-bet 8bb / All-in. The app notes "chỉ BB được call open".
- It distorts later nodes: AQo calling a 60bb 5-bet shove is 78% with 37% equity.
- Real: BTN, CO and SB flat all the time at 30–60bb.
- Fix: keep the note, show it before the drill starts, and leave 4-bet / 5-bet spots built on it out of the default mix. Flops: no.

### U-7 major: a normal flat is "Sai nặng"
- Giải tay đôi, BB, about 40bb, bot raises 2.2bb: calling ATo −1.01bb "Sai nặng"; ATs at 34bb −1.41bb. Best is 3-bet 9bb.
- Real: 3-betting is fine, but calling is a normal play; a loss over 1bb is not believable. The fold-out itself says preflop EV is less reliable and favours 3-bets.
- After that call the flop decision is "Không chấm", so the hand teaches nothing.
- Fix: cap or soften preflop grades where the model is known to be weak, and put the warning next to the grade. Flops: no.

### U-8 major: push/fold drill grades spots that do not happen
- Level 3, ITM PKO: UTG shoves 18.5bb, I hold 87o on LJ with 18.5bb and five players behind. Fold is "Sai" (0.71bb), call is best. Equity shown 36.1% against 34.8% needed.
- Real: UTG min-raises at 18.5bb, so the shoving range is invented. Chơi cả giải itself says so for stacks over 12bb and does not grade it.
- Fix: use the same rule in both places: do not deal, or do not grade, early-position shoves over about 12bb. Flops: no.

### U-9 major: Hands tab stops where I need it
- Import works: 8 hands, 9 decisions, 7 graded. Positions and stacks are right; 94o raise and A2o fold are fairly flagged.
- A5s facing a 3-bet: "chưa có lời giải (đang làm cây 4-bet / 5-bet)", yet the preflop drill grades 3-bet, 4-bet and 5-bet spots.
- QQ over a limper is not graded, and limpers are everywhere at low stakes. The K7s flop fold is not mentioned in the results.
- Fix: use the existing 3-bet solutions, or correct the message; add "chưa chấm sau flop" on hands that saw a flop. Flops: no.
- Shot: `player/hands-2.png`.

### U-10 major: showdown names do not explain the winner
- "Bot thắng. Bạn: Two pair Q và 5. Bot: Two pair Q và 5." (bot K kicker, me 9). Also "Pair 3, kicker A" against the same, "Two pair J và 6" against the same, "Pair T, kicker A" and "Pair 6, kicker A" against the same.
- Real: the dealer says "kicker K plays". This looks like a wrong result.
- Fix: when names are equal, print the deciding kicker or the best five cards. Flops: no.
- Shot: `player/bot-tie-names.png`.

### U-11 major: flops are not random
- On SB – BB 25bb I got 9♣6♠4♣ in two hands running, and the same pattern (9♠6♣4♠) again in a later session. The fold-out says 30 representative flops per pot type.
- Real: 22,100 flops. A player will notice and will learn those boards.
- Fix: do not repeat a flop within a session until the set is used up, and state "30 flop mẫu" by the table selector. Flops: no (more flops would need solving).

### U-12 major: blind jumps
- Setup says "×1.25 mỗi mức, và nhiều hơn nếu cần". Seen: ×1.96, ×3.51, ×6.11, ×9.17 of the first level, so steps of ×1.96, ×1.79, ×1.74, ×1.50. A ×1.96 step halves every stack at once.
- Real: most levels rise about 15–35%.
- Fix: show the next level's real jump, or slow the bust-out rate so ×1.25 holds. Flops: no.

### U-13 major: heads-up short stack is all-in or fold
- Giải tay đôi, SB with 8.4bb: Fold or All-in only; the rules apply this under 12.5bb. Limp is already being fixed; min-raise and BB's small raise are also missing.
- Real: heads-up at 8–12bb the button often min-raises.
- The setup screen says it clearly, which is good. Fix: offer min-raise, ungraded at first. Flops: only if new depths are needed.

### U-14 minor: table information
- Chơi cả giải and both drills show no pot; Chơi cả giải shows no blind amounts, only "blind ×1.96 mức đầu".
- Đấu bot BTN/CO tables: bets on screen are 2.2 + 1 = 3.2bb but the pot says 4.7bb; the folded SB's 0.5bb and the 1bb ante are not shown.
- Preflop drill: SB and BB stacks do not subtract the posted blind, Đấu bot's do.
- At 1280x800 the first decision's buttons are cut off at the bottom (`player/bot-h1.png`).
- Fix: a line "Pot 2.5bb = SB 0.5 + BB 1 + ante 1" on every table. Flops: no.

### U-15 minor: few preflop choices and seats
- Open 2.2bb only, 3-bet 9bb only, 4-bet all-in only at 40bb (AA cannot 4-bet small). At 25bb the only 3-bet is all-in.
- I never play as a 3-bettor in position, a cold caller, or in a 3-way pot; stacks are always equal.
- Choosing the "Call 3-bet nhẹ" bot locks my seat to BB.
- Fix: say "chỉ hai người, stack bằng nhau" by the table selector; add a small 4-bet at 40bb. Flops: yes for new pot types.

Seen, already being fixed, not counted: automatic check into the last aggressor also hides whole streets. When it is followed by a bot check, turn and river appear together.

## Top 5 for satisfaction
1. Never act for the player in Chơi cả giải (U-1).
2. All-in facing any raise after the flop (U-2).
3. Fix or stop grading button suited connectors and BB flats (U-3, U-7).
4. A small flop bet, then more sizes (U-4).
5. Show the deciding kicker and the pot breakdown (U-10, U-14); cheap, and they build trust.

Scripts: `qa/scripts/player-realism*.cjs`. Shots: `qa/reports/realism-1/player/`.
