# Player: Đấu bot, Tra cứu, Luyện tập (http://localhost:4178)

**Played by hand:** 13 hands. H1-H8 on the phone (390x844), H9-H13 on desktop (1280x800). GTO bot H1-H4, "Call quá rộng" H5-H7, unnamed opponent H8-H13, both seats, all four tables. H11 was played to the turn; its grade was lost (see Limits).
**Also:** lookups, scripted with `qa/scripts/player-bots-lookup.cjs`; 3 drill hands by hand at Cấp 2 (coordinator cut the original 6 to 3).
Screenshots: `player-bots/`.

## Findings

**P-1 (bug, high) Bot game and lookup price the same call differently.**
SB – BB 25bb, 66: limp, bot raises to 3bb, I call 2bb.
- Bot review: Fold -2.73, Call **-0.29** ("Hơi lệch"), All-in best.
- Lookup on the bot's setup (9-max, open 2.2bb, SB raise 3.2bb, 25bb, "SB limp, gặp raise", 66): Fold 0, Call +1.25, All-in +2.73, so the call costs **1.48bb**.
Fold and all-in agree; only the call differs, by about 1.2bb. Control: A6s, BB vs CO 30bb agrees (3-bet costs 0.26 vs 0.27). Cause not investigated.

**P-2 (content, high) Turn graded in full on a line whose flop is "không chấm".**
Same hand, A♥Q♦5♦ A♣. Flop check and call: "Không chấm: preflop solver không chơi tay này như vậy". Then turn check -0.47bb and folding to 5.8bb into 11.6bb "Sai, -3.43bb (20% pot)", with no caveat. H4 (73o, 9♠6♥3♠6♣) does the same. The fold may be a real mistake (bot had 8♣3♦), but the player cannot tell how far to trust the number.

**P-3 (missing feature, high) Preflop choices a table has are absent.**
No own raise size preflop, and no limp on BTN/CO. The bot game says only "Preflop bot chỉ biết các cỡ ở trên". The drill, in the same spot, says "Bàn thật bạn còn limp được", so the bot game does not even name the missing limp.

**P-4 (friction, medium) An ungraded punt reads as a clean hand.**
H9, 92s on 7♠5♠2♥: typed all-in 36.8bb over a 4.4bb bet. Headline: "EV mất 0.00bb trong 2 quyết định được chấm". "Không chấm" appears only in the review below. Add "1 quyết định không chấm" to the headline.

**P-5 (content, medium; my judgement, not checked against another solver) A3o SB vs UTG+1 open, 20bb.**
Drill, 8-max: folding is "Hơi lệch, 0.19bb"; solver calls 100%, and calls 24% of all hands from the SB. Offsuit weak aces out of position against an early open look too loose. Worth a poker-critic check.

**P-6 (text, medium) Limits text does not match the buttons.**
"pot limp 50%", but SB limp / BB check on 9♠6♥3♠ (pot 3bb) offers 33% and 77%. `06-limp-pot-sizes.png`

**P-7 (visual, medium) Desktop 1280x800: action buttons touch the bottom edge and "Cỡ khác" is off screen** on flop and turn, with empty space above. `09-desktop.png`

**P-8 (friction, medium) Lookup defaults differ from the bot game:** 8-max, open 2bb, SB 3bb against 9-max, 2.2bb, 3.2bb. No link from a bot decision to its solution; settings must be changed by hand.

**P-9 (content, low) "tốt nhất" on the rare action.** AA on 7♦3♠3♦: Check 74% (-0.02), Bet 1.9bb 26% "tốt nhất". Within error, but confusing.

**P-10 (content, low) "Call quá rộng" folded J3o in the BB (97%).** The flaw is postflop only; the description says so, the name does not.

**P-11 (friction, low) Uneven stacks are one comma list,** first number = seat 1, no position names while typing. My 3bb landed on UTG, which I saw only after saving. `12-stacks.png`

**P-12 (text, low) "Lựa chọn mới dùng từ ván sau"** stays after the new hand already uses the choice.

## What worked
- Pots, stacks and results added up in every hand I checked.
- Other postflop grades were fair (T6o call-down, K5o fold, JTo value bet vs the caller). Two scores against the weak bot are useful.
- Typed 9bb overbet on the turn: solved and graded.
- Uneven stacks (3, 32, 27, 22, 50, 30, 40, 25, 18): solved in 0.3-1.4 s. For UTG 3bb it offers only all-in or fold and explains why.
- The reveal admits luck: "lần này có phần may" after 2 hands.

## Speed (machine busy)
Most actions 0.8-1.0 s including the tool; first turn solve 3.8 s, typed overbet 5.1 s.

## Limits of this run
- My browser hung twice. It was idle (0% CPU) and the first time came just after a machine restart; I put it down to tooling, but did not prove it. The same settings change worked in a fresh browser.
- Early on, a shared file name (/tmp/t.sh) was replaced by another agent's script. One "Check (C)" and one "see" of mine went to the browser on port 9381. That agent's BB hand K♥9♣ on K♦7♣3♣ has a flop check it did not make. My file may also have replaced its script before that.
