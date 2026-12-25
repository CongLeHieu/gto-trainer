# T-11a "Đấu bot" — poker-critic

Verdict: the rules, chip accounting and range hand-over are sound, and the bot plays its solution well. Fix P-1 (flop dealing) and P-2 (wrong tag) before shipping. P-3 to P-5 concern grades and tags that can mislead the player.

Scripts: `qa/scripts/t11a-static.mts`, `t11a-ledger.mts`, `t11a-live.mts`, `t11a-pre-slow.mts` (helper `t11a-util.mts`).

Not covered: postflop at co30 / sb25 / btn20 (no flop files yet), and variety in 3-bet pots (all 30 dev files hold the same board, Jc8c7c). Live samples are small: 32 hands at full precision and 32 in the quality script. The UI was read, not run in a browser.

## Findings

### P-1 (major) Pocket pairs flop a set almost twice too often
`drawFlop` (`playHand.ts`) accepts a flop as soon as one suit renaming avoids the four dealt cards, so card removal by rank is lost.

| 200,000 random deals | Real flops | Current | With the fix |
|---|---|---|---|
| Pocket pair: set or better | 12.1% | **21.5%** | 11.6% |
| Unpaired hand: at least one rank hits | 32.3% | **40.0%** | 32.6% |
| Unpaired hand: two or more board cards match | 3.5% | **5.7%** | 3.5% |

It affects both seats, so the bot has sets too often against the solver's own assumption, and results and learned hit rates are skewed. The table uses the btn40 srp sample of 30 flops; the cause is in shared code, so every spot is affected.
**Fix:** keep the drawn flop with probability `fits.length / 24`, else draw again. Add a regression test on the set rate.

### P-2 (major) Calling a 4-bet all-in is tagged "call 3-bet nhẹ"
`botPlay` (`review.ts`) only counts two earlier `raise` actions. After open, 3-bet, 4-bet jam, a BB bot that calls also matches. Running `botPlay` on that line at btn40 tags 18.6% of the BB's calls (co30: 1.1%). This is one of the plays the owner asked to see.
**Fix:** also require no earlier `allin` and that the bot is the opener; or give it its own tag, "call 4-bet all-in nhẹ".

### P-3 (major) A normal BB flat is graded "Sai nặng" because of the preflop model
BB vs BTN 40bb, EV over folding:

| Hand | Call | 3-bet | Loss if the player flats | Grade |
|---|---|---|---|---|
| 99 | 3.11 | 4.39 | 1.28bb | Sai nặng |
| 88 | 2.79 | 3.73 | 0.94bb | Sai |
| 77 | 2.52 | 3.20 | 0.68bb | Sai |

The solution 3-bets 55–99 almost always. From my knowledge of published 40bb solutions (not measured here), flatting these pairs is common. The BB also folds 40.7% to a 2.2bb open with a BB ante, which looks high to me; pot odds need only 20% equity. Both come from the equity-realization model, not from T-11a, but here the grade is mixed with postflop grades that rest on a real solve.
The limits text says "Preflop chấm như drill preflop" and never mentions the realization model; the preflop drill does.
**Fix now:** say in the limits text that preflop EV uses equity-realization factors and is less certain than postflop, with a link to "Vì sao xấp xỉ?". **Later:** compare BB call and 3-bet EVs with the solved flops and recalibrate.

### P-4 (major on slow devices) Turn decisions are graded whatever precision the solve reached
`LIVE_LIMITS.turn` stops at 12 s, and nothing checks `sol.exploitability` afterwards. Same wide turn (579 x 471 combos), solve time capped to imitate slower devices (this machine was also busy, so the factors are rough):

| Device | Iterations | Exploitability |
|---|---|---|
| this machine | 100 | 0.29% pot |
| about 6x slower | 50 | 0.99% pot |
| about 12x slower | 27 | 3.06% pot |
| about 24x slower | 14 | 10.48% pot |

At 3% the error equals the "noise" limit, so grades mean little, and the bot also plays an unfinished strategy.
**Fix:** above about 1% pot, give no grade (`unstable`) and keep the bot to its good actions, as on thin lines. A smaller turn tree for slow devices would help too.

### P-5 (minor) Many river bluff-raises get no "bluff" tag
The tag uses equity against the player's whole range at the start of the street, but a raise faces a range that already bet. Weighted over solver river actions (17 river solves):

| | Tagged, behind the callers | Not tagged, behind the callers | of those, under 25% against callers |
|---|---|---|---|
| Bets | 28.3% | 2.2% | 0.1% |
| Raises | 15.4% | **12.8%** | **8.3%** |

So nearly half of the raises that are behind when called carry no tag.
**Fix:** on the river, tag by equity against the hands that continue; or at least use the opponent's current range for raises.

### P-6 (minor) The page does not say in advance that BB cannot lead
As BB in a single-raised pot the player is checked automatically on every flop, and later into the last aggressor. The reason appears only in the review, after the hand.
**Fix:** add it to the limits text, and show "Tự động check" when it happens.

### P-7 (minor) "Không chấm khi solver không mang tay của bạn tới đó" is only true on the flop
Example, seed 6: 82s opened on the BTN is not graded on the flop but is graded on the turn and river (one "Sai nặng", 5.23bb). Those grades are usable, since the hand stays in the solve with a tiny weight.
**Fix:** say that only the flop goes ungraded, and mark later grades "tay ngoài range".

### P-8 (minor) One 50% flop bet in single-raised pots is coarse at 20–30bb
Small c-bets (25–33% pot) are a standard tournament size at these depths, and the player cannot choose one. The text does say there are only a few fixed sizes.
**Fix:** name the flop sizes in the text (50%, 33% in 3-bet pots). For the next build, consider 33% for btn20 and co30, or two sizes.

## Checked and fine
- **Chips and order:** 27,763 hands replayed with a separate ledger: 0 errors in order, pot, calls, stacks, uncalled bets, net result or duplicate cards, and no raise below the minimum. All four spots preflop; btn40 to the river.
- **Bot quality:** average loss 0.18% pot or less per decision on every street against three player types; no decision over 10% pot.
- **Grade limits:** in 90 postflop decisions with known EVs, no action the solver plays 25% or more lost over 3% pot, so mixed actions are not punished.
- **Live precision here:** turn 0.29% pot at worst (23 solves), river 0.10% (17). Shipped btn40 flops: all under 0.30%.
- **Flop play, btn40 single-raised:** BTN c-bets 31–69% by board, BB check-raises 5–28%, most on low and paired boards. Sensible shape.
- **Other tags:** float covers 5.7% of BB calls against a c-bet; bluff covers 24.6% of BTN c-bets. Reasonable.
- **Preflop shape:** BTN opens 45.2%, folds 62.4% to a 9bb 3-bet, calls 23.3%, jams 14.3%. Plausible.
- **Hidden cards:** the player's real hand enters live solves at weight 0.002 at least; the bot's choice does not read it.

## Ideas
- Tag light 3-bets and light 4-bet jams, which are preflop bluffs the owner would also want to see.
- Tag flop and turn bets with a strong draw "semi-bluff", apart from pure air.
- "Chơi lại ván này" with the same seed, to try another line.
- An option to skip hands the player folds preflop as opener.
