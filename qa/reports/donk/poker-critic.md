# Poker critic: donk bets, two c-bet sizes, all-ins on the flop

Verdict: **the new flop tree is sound; no critical finding and nothing that needs flops solved again.** The odd-looking 17bb and 3-bet-pot
results come from the preflop ranges fed into the flops (B-49), not from the tree.

## What was measured
- Files read: btn40 srp 30/30, btn40 3bp 30/30, co30 3bp 30/30, hu40 3bp 30/30, sb25 limp 20 flops, hu17 srp 12/30 (all finished at the time).
- **Not checked** (no files yet): srp of co30, sb25, btn20, hu40, hu30, hu22; every raised-limp pot; hu17 srp 12-29, so the exact AdQs3c case below is explained from other flops.
- Not played in the browser; live turn and river solves were not run.
- Frequencies are weighted by combos with card removal. Losses are the ones stored in the files, in % of the pot at the decision unless noted.
- "Published" = GTO Wizard blog, 40bb BTN vs BB MTT aggregate reports (`flop-heuristics-for-defending-the-blinds-in-mtts`,
  `flop-heuristics-ip-c-betting-in-mtts`), fetched for this audit. Its charts are images: only numbers in the text could be compared.
  Anything marked *(experience)* is my own knowledge, not a fetched number.

## 1. Frequencies, BTN vs BB 40bb single-raised
| | Ours, mean of 30 flops | Published |
|---|---|---|
| Donk, all flops | 2.9 % | 2 % |
| Donk, flops where a straight is possible | 7.4 % (4 flops) | "barely 7 %" |
| C-bet, any size | 61.6 % (33 %: 31.1, 75 %: 30.4) | about 75 % |
| BB vs 33 %: fold / call / raise | 39 / 42 / 19 | chart only |
| BB vs 75 %: fold / call / raise | 54 / 35 / 11 | chart only; text: bigger bet, more folds, fewer raises. Same direction |
| BTN vs check-raise of a 33 % bet: fold / call / jam | 42 / 53 / 6 | - |
| BTN vs donk: fold / call / raise | 21 / 47 / 32 | - |

By texture the pattern is right: donks on 875 two-tone (21 %), 977 (12 %), A42 mono and QQ9 (7 %), 986 (6 %), 752 (5 %); at most 3.2 % on the
other 24 flops, under 1 % on A-K-6, A-Q-3, A-8-2. Paired boards get the small bet (58 % vs 8 % big), straight boards the big one (43 % vs 12 %).
Published text says the same (more polar and larger on connected flops, more betting on paired ones).

## 2. Which hands do it
Sensible throughout:
- **Donk on 8c7d5d**: made straights 64 %, weak top pairs 49 %, flush draws 41 %, open-enders 28 %; 8d6d 96 %. Sets, underpairs, ace-high check.
- **Donk ranges on flops where it is rare are not noise**: on all 30 flops at least 130 effective combos, equity 49-56 % against 39-49 % for the whole range,
  strong hands in it. So a player who leads anyway meets a bot with a reasonable idea of his range.
- **Check-raise on Qc9d4h (33 %)**: sets and two pair 100 %, Q with a good kicker 100 %, open-enders 72 %, gutshots 42 %, second pair 2 %. Textbook.
- **Jam over the check-raise**: AQ about 70 %, KQ about 25 %, K4s about 45-65 % as the bluff; sets call. Over the raise of a 75 % bet: overpairs 86 %, AQ 100 %, open-enders 76 %.
- **BTN raises a donk** with sets 88 %, overpairs 100 %, good top pairs 94 %; middle pairs call.
- **3-bet pot open jam** is mainly on T-9-7 two-tone (57 %): overpairs 83 %, top pair 98-99 %, 88 98 %. Fine at 1.5 pots behind.

## 3. Findings

### P-1 (major, existing model limit; no new solves) 17bb heads-up single-raised flops are real solver output, but for unreal ranges
**The BB folding about 70 % and almost never calling is not a bug in the flop solve.** The same picture is on several finished flops:

| hu17 flop | BB donk | BB after check vs 33 %: fold / call / raise |
|---|---|---|
| Tc4d2d | 34 % | 68 / 2 / 30 |
| 9c4d3c | 43 % | 64 / 1 / 35 |
| Tc9c3d | 65 % | 62 / 1 / 37 |
| 7c6d2d | 89 % | 64 / 4 / 32 |
| Kc8d2c | 0 % | 59 / 37 / 4 |
| QcJc6d | 42 % | 38 / 47 / 15 |

Why, on Tc4d2d:
- The BB leads 85 % of its weak top pairs, so what checks is 61 % air and 16 % king-high. Those fold.
- The pairs left raise 100 %. Calling costs them 7-10 % of the pot more, because the SB has no pair before the flop and mostly overcards: ending the hand now is worth a lot. The raise is to 6.3bb of 13.8bb, close to a stack-off.
- Exploitability is under 0.3 % of the pot and the played strategy loses 0.1 % at this node: it is an equilibrium of this game.

The cause is preflop. At 17bb our SB **limps AA, KK, QQ, TT and 77 100 %** and raises only 14 % of hands (mostly offsuit kings and big offsuit cards, no pairs). The BB jams 36 %,
all pairs and most good hands included, and calls with 427 combos without an ace or a pair.
- The BB leads 46 % on average (12 flops). Published: donking "remains minuscule at all stack sizes" (full table, raiser's range strong).
- A player who min-raises AA or KK at 17bb, a normal play, holds a hand that is not in the file at all (checked on Tc4d2d): no flop grade, and the bot's strategy assumes the SB never has it.

Reach: raise 14.0 % x call 34.7 % = about 5 % of deals at 17bb, for stacks of about 12.5-19bb.
**Fix now (text only):** say so in `PlayMini.tsx`, for example: "Ở stack dưới khoảng 20bb, mô hình cho small blind limp gần hết tay mạnh và hiếm khi raise nhỏ. Vì vậy sau một lần raise nhỏ, big blind
donk và fold ở flop nhiều hơn thực tế. Đừng học tần suất ở nhánh này."
**Real fix:** B-49 (preflop calibration). It changes the ranges and so forces a rebuild then. Solving hu17 again before it gives the same picture: not worth it.

### P-2 (major, existing model limit; no new solves) 3-bet pots: the BB bets least where it should bet most
btn40, BB bets 33 % on: A-K-4 14 %, A-Q-3 22 %, K-Q-8 22 %, K-J-5 31 %; but 9-6-2 87 %, 8-7-3 81 % (plus 17 % jam), T-6-2 83 %.
Usual strategy is nearer the reverse, a frequent small bet on ace- and king-high *(experience)*.
- Correct for the ranges given: BB equity is 39 % on A-K-4 and 59 % on 8-7-3. The BB 3-bets 55-88 100 % and many low suited hands (54s, 53s, J2s, Q2s), while the BTN
  jams AK and QQ+ and calls AJ, AT, KQ. So the BB has underpairs on A-K-4 (29 %) and overpairs on 8-7-3.
- hu40 (A-K-3 42 %, K-Q-6 2 %, 8-7-2 73 %) and co30 (A-K-8 4 %, 8-5-2 44 % plus 53 % jam) show the same.

**Fix now:** one sentence in the help: "Trong pot 3-bet, tần suất bet theo từng loại flop phụ thuộc nhiều vào range preflop xấp xỉ của mô hình." **Real fix:** B-49. No rebuild before it.

### P-3 (minor; no new solves) The split between the 33 % and the 75 % c-bet is not a lesson
- C-betting is 61.6 % against about 75 % published, and half of it is the big size. *(Experience: at 40bb the small bet is the main size.)*
- Part of the big-bet share is likely the tree: later streets have one 66 % bet and no raise. After a 75 % flop bet, 4.4 + 9.7 + 22.6 = 36.8bb, **exactly the stack**; after 33 % only about 23bb goes in.
- The size hardly matters: allowing only 33 % (or check) costs the BTN 0.00-0.58 % of the pot, only 75 % costs 0.00-0.70 %. Both sizes are therefore graded right for almost every hand: 98.5 % of hands betting 33 % and 95.5 % betting 75 % get "best" or "correct".

**Fix:** help text: "Hai cỡ 33% và 75% thường gần như ngang nhau; đừng học thuộc tỉ lệ giữa hai cỡ." More later sizes would pass the tree cap: not worth a rebuild.

### P-4 (minor; no new solves) A donk the solver almost never makes is graded "correct" without comment
Donking the whole BB range on btn40 costs 1.5 % of the pot on average: 85 % of hands get "best" or "correct", 15 % "inaccuracy", none worse. The grade is honest (the loss is small), but the
player does not learn that the solver leads 1 % there. **Fix:** when a graded choice is within the noise but its frequency is under about 5 %, add "Solver gần như không chơi cách này, nhưng EV mất rất ít."

### P-5 (minor; no new solves) In 3-bet pots "Raise 22.6bb" and "All-in 30bb" are the same decision
After the raise 7.4bb is left and the raiser calls a jam 99.9 %. The solver splits them at random (vs 33 %: 10.6 / 11.7 %) with equal losses, so grades are unaffected. It may confuse a player
who sees "Raise 11 %, All-in 12 %". **Fix:** show them as one line in the review, or note it. If the flops are ever rebuilt for another reason, drop the raise when it puts in over about 2/3 of the stack.

### Checked, no problem
- **BTN facing a donk is not graded on 24 of 30 btn40 flops** (the bot leads under 5 %, `THIN_SHARE`). Right: the solver's own play there still loses up to 2.6 % of the pot, and the bot's guard keeps it on good actions.
- `skewLead` (no extra bluff donks) is right as poker, and the hidden game files these spots under "other", so they count as no evidence.
- Folding to a jam in a 3-bet pot after raising is graded a blunder for 82 % of hands: right at that price.

## 4. Grades of sensible lines (btn40 srp)
| Line | Result |
|---|---|
| BB checks to the raiser | best 99.9 % |
| BTN bets 33 % | best or correct 98.5 %, mean loss 0.4 % |
| BTN checks back overpairs or sets on Q-9-4 | loses 15 % / 34 % of the pot: mistake / blunder |
| BB folds second pair to 33 % on Q-9-4 | loses about 42 % of the pot: blunder |
| BB calls second pair / weak top pair | loss 0 / 0.3 %: best or correct |
| BB folds ace-high to 33 % | loss under 2 %: right |

The strategy itself loses 0.0-0.2 % on average at the main nodes, so the 3 % noise limit is generous enough.

## 5. The Vietnamese help text (`PlayBot.tsx`)
- Sizes: match `flopConfig` / `liveConfig` and the files. True.
- "Ở phần lớn flop solver gần như luôn check chỗ này": true for btn40 (24 of 30 flops at most 3.2 %).
- "chỉ donk nhiều ở board thấp, liền nhau": right direction, too strong. The most is 21 %, 9-8-6 only 6 %, and 9-7-7 (12 %) and Q-Q-9 (7 %) are not low connected.
  Suggested: "donk nhiều hơn ở board thấp, liền nhau hoặc có đôi (nhiều nhất khoảng 1/5 số lần)". Check again when co30 and btn20 srp are done.
- The heads-up page says nothing about donk bets, and there the sentence would be **false** at 17bb (P-1).

## Rebuild needed?
**No.** Let the running build finish. P-1 and P-2 need better preflop ranges first; solving again without them changes nothing.

## Ideas (not bugs)
- B-49 is now the most valuable step for realism: it is behind both major findings.
- After a donk, show "Solver donk x % trên flop này" for the whole range, so the player learns which boards allow it.
- After the build, run the same frequency table over all srp and raised-limp files and flag flops with a donk over 25 %.

Scripts used: `/tmp/critic/*.mts` (tab, hands, grade, lead, size, rng, pre).
