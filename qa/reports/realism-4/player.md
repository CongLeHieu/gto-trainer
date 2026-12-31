# Realism 4, player: unnamed opponent, bots with a weakness, Giải tay đôi, Hôm nay

Production, 2026-12-31, desktop 1280x800; "tomorrow's plan" and the scripted finals at 390x844. Not logged in.

**Played by hand** (`table.cjs`, one look and one decision at a time): 42 hands and 30 drill decisions.
Unnamed opponent 10 (9 in the session I guessed, 1 in the next one), Hay bluff 5, float 3, call 3-bet nhẹ 3, fold quá nhiều 5, call quá rộng 4, Giải tay đôi 12 (4 players: lost the semi-final after 8 hands; 8 players: won the quarter-final, lost the semi-final). Hôm nay: both tasks, 15/15 and 15/15.
**By script afterwards:** `player-exploit.cjs` (30 hands against each of 4 bots), `player-mini-final.cjs` (110 hands, 13 tournaments, 8 of them to the end of the final), `player-tomorrow.cjs` (tomorrow's plan, with the clock moved 26 h).

Not proved here: I judged the numbers as a player, I did not recompute them. The causes marked "guess" need the poker critic.

## Critical

**P-1. The "best exploit" is sometimes the opposite of what beats that opponent, and it is taught as the worst mistake.**
| Spot | I did | App says (exploit) | Real table |
|---|---|---|---|
| Call 3-bet nhẹ, 40bb, KK in the BB. 3-bet pot, J♥6♠5♦, pot 19.5 | bet 6.4 (solver: 99%) | **Sai nặng, −4.74bb (24% pot), check is best** | He calls 3-bets with junk: bet KK for value |
| Hay bluff, tournament hand 3, A♠7♠ on K♣7♣3♥6♥T♣. River: he bets 12.2, pot 28.4 | call | **Sai, −2.65bb, best is All-in 26.4** | A pair of sevens only beats bluffs, and bluffs fold to the shove. Call |
| Call quá rộng, tournament hand 2, Q♦3♦ on A♦T♦2♦J♣, pot 15 | bet 15 | **Sai, −2.14bb, check is best** | A station calls: bet big (he called with J♦6♦) |

- The same A♠7♠ river is "GTO không chấm: bot hiếm khi đi nhánh này nên EV kém chính xác", yet the exploit grade is given on the same node.
- The tournament summary then lists the A♠7♠ call as the second most costly decision ("Call 12.2bb, tốt nhất là All-in 26.4bb"). See `player/mini-bust.png`.
- Script: KK against the light 3-bet caller came up again, "check is best", 17% pot. Small sample. Against Hay bluff "check" was best in 10 of 11 strong decisions, all out of position; that is sensible.
- Guess: the bot's junk hands and rare raises sit in the solve with almost no weight, so their answers are unfinished and the best response feeds on them.
- Fix: poker critic recomputes these three spots. Until then, do not grade the exploit where the GTO grade is withheld (**cheap**), and cap or hide exploit losses when the best action goes against the bot's named weakness.

## Major

**P-2. The reason under the exploit grade is one fixed sentence and is often false.** "Chơi chậm ở đây lời hơn vì bot sẽ mắc lỗi nhiều hơn khi ván đi tiếp" appears:
- on the **river**, where nothing follows (Hay bluff, SB–BB 25bb, A♦3♥ on K♣Q♥8♠A♣5♥, bet 4.5);
- for a **12% equity draw** (Hay bluff, tournament hand 2, J♣6♠ on A♥T♠9♣7♣, bet 6 graded Sai nặng, −3.41bb). That is not slow-playing.
- Fix (**cheap**): choose the sentence by street and equity. River: "check để bot tự bluff". Weak hand: "check, bot hay bet tay yếu, lúc đó mới raise hoặc fold".

**P-3. The calling station calls all-in with nothing.** SB–BB 25bb, I hold 9♠4♦, board A♥T♦4♣7♠. I shove over his bet; he calls 12.3bb more with **K♠2♦**: no pair, no draw. Review: "Call 55% (solver 0%)". A real station calls with any pair or draw, not king-high for his stack. The player learns a wrong picture of the type. Fix: need a pair or draw to call a turn or river all-in, or lower that share for big bets. The flaw numbers are in the flop files, so this needs a rebuild.

**P-4. A decision is graded as a mistake although the solver plays it 13% of the time.** Hay bluff, CO–BB 30bb, K♠T♠ on 8♣6♥4♣: check, bet 4.4, I raise 11.8, he shoves, I call 15. Review: "Fold 87%, Call 13%", GTO **Sai, −4.59bb (10% pot)**. A mixed action cannot lose 10% pot, so the branch is unfinished. A similar river (Q♣6♠: Call 73%, −1.73bb) was "Không chấm", but still prints "Fold (tốt nhất)" and the −1.73bb. Fix (**cheap**): no grade when an action with 10% or more frequency shows a large loss; no EVs on ungraded rows.

**P-5. A normal open leaves the flop without a grade.** BTN 40bb, 5♦4♦: "Fold 100%", then both flop decisions are "Không chấm". 5♣J♥ against Fold quá nhiều is worse: opening is called the best exploit, then the flop c-bet it leads to is not graded. The bot game is meant for exactly this steal. Fix: solve the player's hands that the exploit opens with a tiny weight, as is already done for the turn.

**P-6. "Hôm nay" never sends the player to a table.** Both days are 15 push/fold plus 15 preflop decisions. At level 1 I got only "folded to you on the BTN/SB" (15 of 15; 8 were trash like 82o) and first-in or BB-against-an-open spots. When it is done it says "Ngày mai có kế hoạch mới" and gives no next step. The goal is learning to play hands. Fix (**cheap**): add "Chơi 5 ván với bot" to the plan, or at least a button at the end.

## Minor
- **P-7. "EV mất 0.29bb" is a cap, not the loss.** Preflop drill, AA in the BB, 25bb, call: text 0.29bb, table +4.37 against +9.91. 99 against LJ: 0.29 against 0.36 in the table. Đấu bot shows −0.29 for calling with KK, AK and KQs alike, with no explanation there. Say "tính tối đa 0.29bb". **Cheap.** The text also says that calling is normal in real life and still marks it Hơi lệch.
- **P-8. Unnamed opponent, after the guess:** "Các ván đã chơi nghiêng về 'Bot GTO' hơn (27%)", while the right answer also has 27%. Say that the hands cannot separate the types. `player/hid-answer.png`. **Cheap.**
- **P-9. Float bot folds more than the solver, unexplained.** 8♥K♦ on K♣6♠5♥5♦T♠ against my 30bb bet: "Fold 100% (solver 60%)". Add "đường bài hiếm" to such rows.
- **P-10. Changing the opponent during a hand** changes the header at once. The header said "Hay bluff · CO – BB, 30bb" while I was playing the unnamed bot at BTN – BB, 40bb. Keep the old header until the next deal. **Cheap.**
- **P-11. The drill intro says "rồi bấm Bắt đầu drill"**, and no such button exists (both drills); the hand is already dealt. The history box also offers "Chơi tay đầu tiên" next to a live hand. **Cheap.**
- **P-12. Desktop: the first hand opened from the plan has Shove/Fold below the screen** at 1280x800 (`player/pf-1.png`). On the phone it scrolls to the hand.
- **P-13. Giải tay đôi rules say "dưới 12.5bb chỉ còn all-in hoặc fold"**; at 12.3bb (736 chips, 30/60) I had limp and raise 2.2bb. The buttons are better than the text. **Cheap.**
- **P-14. "Bot thắng (−19.4bb)"** reads as if the bot lost chips. Write "Bot thắng, bạn −19.4bb". **Cheap.**
- **P-15. To check by the poker critic:** K♥2♣ on K♦7♣3♣, BTN 40bb, "Check 99%" (a small bet is standard); K♠5♠ (full house) on K♣6♠5♥5♦T♠ after four checks, river "Check 99%", 75% bet −0.68bb.

## What matched a real table
- Order of play on every street, heads-up (button acts first before the flop, last after it) and at the 9-handed spots. No automatic action.
- Pot, price and stack in every hand I played by hand, including the ante, uncalled bets and all-ins with unequal stacks. Script: chips add up to 4,000 after all 110 tournament hands.
- Winner and hand names in every showdown, including kickers on the board, two flushes and a straight against two pair.
- Own sizes work on every street; the flop note about grading is beside the buttons. Turn 10bb into 32.3 and river 30bb into 5.9 were graded.
- Good exploit advice: raise the floater's turn stab with Q♠5♣; lead K♥6♥ into the over-folder; check top pair to the bluffer.
- Plan: progress counts, "Xong" shows, and the KK I folded came back the next day as "Ôn 1 tay từng sai" with the same spot.

## Personas
| | Goal | Reached | Score | Top frustration |
|---|---|---|---|---|
| Rec player | do today's plan | yes | 7 | only drills, trash hands, no hand to play after |
| Grinder | read the unnamed opponent, then exploit | partly | 6 | 9 hands could not separate the types (the page asks for 20); false reasons (P-2) |
| Pro | trust the exploit grade | no | 4 | P-1 and P-4 |

## Most useful next, in order
1. P-1: check the three spots; withhold the exploit grade where the GTO one is withheld.
2. P-2: true reasons.
3. P-4: no grade on unfinished branches.
4. P-6: a bot task in the plan.
5. P-3: a station that needs a pair or a draw.
