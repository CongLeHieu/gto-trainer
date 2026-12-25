# Realism 1: cross-check of player.md (poker-critic)

Aim: try to refute U-3, U-5, U-6, U-7, U-8, U-9, U-10, U-13, then sample what nobody covered.
Everything was measured in the engine and the shipped grid, not in a browser. Only the first settings are used unless stated: 8-max, BB ante 1bb, open 2bb, chipEV.
References are the pages in research.md. I reopened three of them and took more detail than research.md has:
- PA-short = poker.academy short stack page (9-handed, BB ante 1bb, 2bb open)
- PA-HU = poker.academy heads-up page (0.25bb ante in total)
- GW-20 = GTO Wizard article on PokerNews (BTN 20bb)

Scripts: `qa/scripts/realism-cross-{pre,band,misc,play}.mts` (`npx vite-node <file>`).

## Verdicts

| # | Verdict | In one line |
|---|---|---|
| U-3 | confirmed for suited connectors, wrong for K5o / Q8o | Loss is 0.02-0.31bb, inside the model's error |
| U-5 | confirmed | 45 of 261 run hands had a shove over 25bb |
| U-6 | confirmed, wider than reported | It also bends most "gặp 3-bet" spots |
| U-7 | overstated | 3-betting ATo is right; only the size of the loss is unsupported |
| U-8 | confirmed | About 40% of the "gặp shove" spots |
| U-9 | half confirmed | 3-bet text is wrong; "preflop only" is stated on the page |
| U-10 | confirmed | Flush and quads have the same fault |
| U-13 | mostly wrong | The reference has no min-raise at 10bb; the missing play is the limp |

### U-3: confirmed for connectors
- **App, BTN 50bb, EV of raising against folding:** 98s +0.04, 97s -0.04, 87s -0.07, 76s -0.16, 65s -0.24, 54s -0.31.
- **Sourced proof:** PA-short has EP at 20bb raising JTs and T9s, and 98s part of the time. The app's UTG folds all three (-0.06, -0.17, -0.25).
- **Refuted part:** how many hands the BTN plays is right (20bb: 41.1%, GW-20 42.5%). K5o and Q8o as BTN opens are normal to my knowledge (no source in research.md). The mix is wrong, not the width.
- **Reach:** at CO / BTN 40-50bb, a suited hand or small pair with "fold" as best is 14-22% of the deals. Raising it is graded below "Ổn" in 8-13% of deals.
- **Not a constant to tweak:** raising the model's `suited` bonus from 0.04 to 0.15 only moves 87s to a tie; 65s stays a fold.
- **Fix:** do not deal, and do not grade in import, a first-in suited hand without an ace or king when fold is best and raising loses **under 0.35bb**. `limpArtefact` in `drillPreflop.ts` already does this kind of filter for limp spots. Leave small pairs in: folding 22-66 from EP at 20bb matches PA-short.

### U-5: confirmed
- Rerun of `realism-drill.mts run`: 45 of 261 hands had a villain shoving over 25bb, 24 of them from UTG-CO.
- PA-short: at 20bb nobody from EP to CO open-shoves.
- **Fix:** as the player says. Put the limit on the setup screen, and start stacks shorter until a small raise exists.

### U-6: confirmed, and wider
- BTN vs CO at 40bb (2.2bb open): 77, 55, KQs and JTs are never folded and can only 3-bet or shove. research.md treats the BTN cold call as a normal MTT line.
- **Share of a 1,500-deal sample:** Cấp 2 has 196 non-BB spots facing an open plus 133 later nodes where the 3-bettor is not the BB, 22% together. Cấp 3 has 148 + 252, 27%.
- **Refuted detail:** the AQo call of a 60bb 5-bet shove does no harm. HJ calls 77-78% against CO / BTN, with an EV within 0.03bb of folding, so both answers are graded "Ổn" or better.
- **Fix:** use the Cấp 1 rule (`basic: true`) at every level and for the plan's preflop focus drills. The other seats stay available under Tự chọn, with the note.

### U-7: overstated
- **Reproduced:** heads-up 40bb ATo call -1.01bb, ATs -1.28bb.
- **The direction is right.** PA-HU 3-bets "mostly strong aces, broadways and pairs from 66 up". The app's BB raises or shoves 24.8%; the reference is 23.6%.
- **It holds when the model is changed:** with five sets of realization constants, 3-bet stays best and ATo loses 0.80 to 1.20bb.
- **What is unsupported is the size.** No page gives an EV for the call, and ours rests on an estimate, not on solved flops. ATo at 8-max BB vs BTN 40bb loses only 0.02bb, so this is mainly heads-up and 25bb or less.
- **Fix:** in the BB, when calling beats folding and the best action is a raise or all-in, cap the grade of calling at "Hơi lệch" and say "nên 3-bet; số bb mất chỉ là ước lượng". Do not mark the call as good.

### U-8: confirmed
- **The rule exists only for opens.** `pushFoldSkip` leaves out UTG-CO opens over 12bb effective, but for calls it only checks that the shover has 20bb or less.
- **Reach:** a UTG-CO shove over 12bb effective is 38-42% of "gặp shove" spots at mid, bubble and ITM, and 28-32% at the final table.
- **Reference:** EP never open-shoves at 15bb and does at 10bb (10.8%). BTN shoves 19.7% at 15bb and about a quarter of a 42.5% range at 20bb.
- **One correction to player.md:** the tournament run has the same gap. It skips deep opens, not calls of deep shoves (`runSkip`).
- I did not reproduce the exact 87o spot. With eight equal 18.5bb stacks, folding 87o is right in PKO and in freezeout.
- **Fix:**
  - Opener UTG-CO over **12bb** effective: do not deal in the drill; in the run, ask without a grade.
  - Opener BTN / SB over **15bb** effective: ask without a grade.

### U-9: half confirmed
- **Confirmed with three made-up hands:** folding A5s to a 3-bet gives "chưa có lời giải (đang làm cây 4-bet / 5-bet)", and QQ over a limper is not graded.
- **Refuted:** the page says "quyết định preflop" in its intro and in its count, so preflop-only is not hidden.
- **Fix:** correct the 3-bet text. Then grade only 3-bets that come from the BB (7 of 28 seat pairs). The others carry the U-6 fault.

### U-10: confirmed
- `handText` never prints the two-pair kicker: K5 and 95 on QQ58 both read "Two pair Q và 5". A pair shows only its first kicker.
- Also: two flushes with the same top card read the same ("Flush tới A"), and quads show no kicker.
- **Fix:** when both names are equal but the hands are not, add the first card that differs, for example "kicker K ăn kicker 9".

### U-13: mostly wrong
- PA-HU at 10bb: limp 61.1%, all-in 28.8%, fold 10.1%, **no small raise in the tree**. The raise starts at 15bb.
- So "at 8-12bb the button often min-raises" is not supported, and all-in or fold misses the limp, which is already being built.
- True part: the BB's small raise over a limp is missing (15.2% at 10bb).
- **Fix:** ship the limp. A min-raise under 12.5bb is not needed.

## New findings

**X-1 (major) The push/fold drill teaches the SB to fold hands that should limp.**
- SB fold share, push/fold model against the references:

| Spot | App folds | Reference folds | Reference limps |
|---|---|---|---|
| Heads-up 10bb | 36.7% | 10.1% | 61.1% |
| Heads-up 15bb | 47.9% | 4.1% or less | 82.7% |
| 9-max 15bb | 35.1% | 16.3% | 52.3% |

- "Fold" is then graded "Chuẩn". I found no mention of limping in the drill components. Cấp 1 deals only BTN and SB opens, so beginners meet this most.
- **Fix:** do not deal SB first-in hands whose best answer is fold, and add "Thực tế SB thường limp; ở đây chỉ so shove với fold". BTN is fine: 36.3% shoved at 15bb, 38.0% played in the reference.

**X-2 (major) The BB folds too much in the preflop grid, and calling is graded as a slip.**

| Spot | App folds | Reference folds |
|---|---|---|
| vs BTN 15bb | 30.6% | 23.9% |
| vs BTN 20bb | 35.8% | small: GW-20 has 70.5% preferring a call, plus raises |
| Heads-up 20bb (0.25bb ante) | 32.6% | 19.0% |
| Heads-up 40bb (0.25bb ante) | 33.2% | 19.9% |

- The two heads-up rows are live solves with the SB limp on; the first two are the shipped grid.
- **Fix, from 20bb up:** when fold is best and calling loses **under 0.20bb**, do not deal it, and count a call as "Ổn". That covers 13-20% of all hands, about the size of the gap. At 15bb the present 0.05bb tie is enough.

**X-3 (minor) The heads-up SB also folds too much where the limp exists.**
- Shipped grid with 0.25bb ante: folds 17.7 / 15.1 / 15.3% at 15 / 20 / 40bb; the reference is 4.1% or less. Limping those hands loses 0.23bb at most and is mostly graded "Hơi lệch".
- At 10bb a live solve limps 36% and shoves 41%; the reference is 61% and 29%. Expect this in the new heads-up limp.
- **Fix:** do not grade a heads-up SB limp that loses under 0.25bb when fold is best.

**X-4 (minor) The unnamed opponent can hardly be read by a passive player.**
- 20-hand sessions on `btn40`, player opening, live solves capped at 40 iterations. The true type came out most likely in 73 of 98 sessions for a player who bets a lot, and in 31 of 95 for a passive one.
- The page already lists what is still missing.
- **Fix:** also say that with few bot decisions the guess is near chance.

**X-5 (minor) Range box rejects common notation.**
- Rejected with an error: `AT+`, `A2+`, `QJ+`, `T9s-65s`, `87s-54s`, `AhKh`, `20%`, `random`. `76s+` is accepted but gives only 76s.
- **Fix:** support `AT+` and `T9s-65s` first.

## Sampled and sound
- **Equity:** AA v KK 81.8, AKs v QQ 46.1, AKo v QQ 43.4, AA v random 85.3, 72o v random 34.6, AA / KK / QQ 67.0 / 17.6 / 15.3. One flop spot: 55.10 simulated, 55.05 counted exactly.
- **Evaluator:** all 2,598,960 five-card hands fall in the right category counts. On 60,000 seven-card hands, 0 differences from best-of-21. Wheel, steel wheel, two trips and three pairs are right.
- **ICM:** 50 / 30 / 20 gives .3839 / .3275 / .2886. Four equal stacks with three paid: bubble factor 1.875, which matches my hand calculation.
- **Satellite:** 10 seats, 11 left. The big stacks shove almost anything, and an 18-25bb stack folds AA to them (needs 96-100%). Right on the last bubble.
- **PKO:** the call price matches a hand calculation (0.213). A starting bounty counts as 0.75 starting stacks, 0.50 of it cash; the rest is the "half of the part on your own head" assumption. With a 1.41x bounty, a 20bb BTN shoves 100%. That follows from the assumption; I have no reference to test it.
- **FGS:** a 2bb UTG about to post shoves 33% with plain ICM, 73% with one hand ahead, 82% with two. Right direction. A 2.5bb SB goes from 77% to 36% with two hands, because his next BB lies beyond the horizon. The on-screen note says so.
- **SB limp at a full table, 15bb:** fold 18.5% (reference 16.3%), limp 39.0% (52.3%), all-in 42.5% (21.1%). Good on folds, shoves too much.
- **Leak labels:** directions follow from the action chosen and the best one. A sound player who opens connectors and flats the BB got no leak in 1,500 deals at Cấp 2 or 3.

Read in code only: custom drills (validation and stage-mismatch text look sensible) and the daily plan. Not tested: any browser behaviour, FGS at 6 or more seats, ICM preflop.

## Smallest set of changes, no new preflop grid
1. Push/fold: 12bb limit for UTG-CO shovers, 15bb for BTN / SB; no SB "fold" answers (U-8, X-1).
2. Preflop near-tie bands: 0.35bb connectors first in, 0.20bb BB calls from 20bb up, 0.25bb heads-up SB limps (U-3, X-2, X-3).
3. Calling in the BB instead of raising: at worst "Hơi lệch" (U-7).
4. `basic` spots at every level (U-6).
5. Text: kicker, 3-bet import message, setup screen (U-10, U-9, U-5).

Items 2 and 3 should also apply to hand import, which uses the same grades. Đấu bot's preflop grades need the same check; I did not test them here.
