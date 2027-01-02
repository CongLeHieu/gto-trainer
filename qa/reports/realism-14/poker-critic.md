# Poker critic, realism-14 (B-137 all-in over a short shove, B-138 shared places)

**Verdict: fix P-1 and P-2 before shipping.** The structure is right and the EVs agree with an independent play-out, except when an earlier caller has folded to the all-in over (P-1). Players behind the all-in over fold far too much on chips (P-2).

Scripts: `qa/scripts/r14-lib.mts` (own betting order and side pots; evaluator, solver ranges, call rules and ICM utility come from `src`), `r14-over.mts`, `r14-ev.mts`, `r14-sweep.mts`, `r14-count.mts`. Differences are in bb against fold unless stated.

## Findings

### P-1 (critical: wrong result, narrow case) Chips of a caller who folded to the all-in over are missing at the second turn
Spot: CO 3bb shove, BTN 10bb calls, hero SB 11bb calls, BB 12bb all-in over, BTN folds. The BTN's 3bb are dead in the pot. `overcallEv` leaves them out.

Cause: `others` holds only players still in, so the BTN is not in `inNow` and gets `u = 2`. He then folds to the first shove and never puts in 3bb.

| Hand | App EV | Play-out EV |
|---|---|---|
| 55 | +0.59 | +1.98 |
| A9s | -1.02 | -0.07 |
| JTs | -0.72 | -0.32 |
| KQs | -1.98 | -1.49 |

- Standard error 0.10-0.12. Part of the gap (up to about 0.5bb) is card removal of the folded hands, which the app ignores everywhere; the missing 3bb are worth about 0.8-1bb.
- The screen contradicts itself: the prompt says 27.6 % (8 / 29), the feedback "needs" 30.8 % (8 / 26, the pot without the 3bb), on chips alone.
- Frequency: 510 of 8,869 second turns (6 %) in 3.96 million random hands, chips, 8 seats.

Fix: in `overcallEv`, draw seats with `turn.acts[p] === 'callFold'` like the others in, with `weightsOf` accepting them (drop the `others.includes(p)` test for them, keep the `acts` equality). Regression test: on chips, one opponent left for the side pot, `need` equals `callPrice(turn)`.

### P-2 (major) Behind an all-in over, villains fold hands that win 1-7bb (chips)
The over range is wide (all pairs and aces the solver calls with), yet everybody behind folds JJ, TT, 99 and AQs at a price of 32-37 %. No real player folds JJ for 10bb there.

BB behind it, others folded, call against fold:

| Spot | JJ | TT | 99 | AQs | AQo | AJs | 77 | Folded hands that earn |
|---|---|---|---|---|---|---|---|---|
| 3bb UTG, next seat 10bb over | 5.1 | 4.1 | 2.9 | 2.9 | 1.6 | 1.2 | 1.7 | 6.2 % |
| 3bb CO, BTN 10bb over | 5.5 | 3.5 | 4.1 | 3.5 | 2.9 | 3.1 | 2.4 | 9.5 % |
| 5bb CO, BTN 12bb over | 6.2 | 5.8 | 4.1 | 3.7 | 2.2 | 2.7 | 2.3 | 5.7 % |
| 8bb CO, BTN 12bb over | 6.0 | 5.6 | 4.5 | 3.4 | 3.2 | 2.1 | 3.6 | 7.7 % |

(Standard error about 0.25-0.35 per hand.) The app grades the hero against this: for him at the SB, 99 is +3.4 and AQo +1.8 by its own numbers.

With ICM the rule is nearly right. Only JJ (+0.8 to +1.6) and TT (+0.5 to +0.9) are missing, plus 99 (+0.6) far from the money. One place before the money AKo is a losing call (-0.7).

It also flatters the all-in over. Average gain over a flat call for the hands that do it, with the shipped rule and then with a realistic calling range behind: 0.33 to 0.11bb (3bb UTG), 0.34 to 0.22 (3bb CO), 0.24 to 0.11 (5bb CO), 0.18 to 0.03 (8bb CO).

Fix: in `overcallOk` with `over`, when the one who went over had no caller before him, play 66+, A9s+, AJo+, KQs on chips and TT+, AK with ICM. Keep premiums when he went over behind a caller (his range is premium then).

### P-3 (minor) The evidence script crashes and the docs quote numbers it no longer gives
`npx vite-node qa/scripts/over-or-call.mts` stops with "undefined is not iterable": a flat call can now return the second turn instead of a result. Its ICM line also divides by `chipValue` twice (it prints a mean of 142bb).

With the call repaired (he always calls the all-in over), TRAINER.md §7.3 "0.3-2bb better than a call; KQ, JTs lose 0.5-1bb by it" does not hold:
- Pairs 22-88 and aces gain about 0.1-1.1bb.
- On chips KQs is 0.0 to +0.6, KQo +0.2 to +0.6 and JTs -0.2 to +0.2. The flat call is a choice of style worth little either way.
- AA loses 0 to 1.5bb, KK up to 1.0 and QQ up to 0.6 by going over. Real players do it anyway; keep it, but do not call it better.

Fix: pass the two answers to `resolveHand`, drop the second division, and correct the numbers in the docs and the "like company" comment in `callRules.ts`.

### P-4 (minor) Two equal stacks, one in the big blind, do not share the place
Stacks 12 / 10 / 10, both 10s out, 1bb ante: `bustPlaces` gets the stacks after the ante (10 and 9), so the BB is 8th and the other 7th. By the chips at the start of the hand both share 7th. The usual wording is chips at the start of the hand; I could not open the TDA text from here, so check it first.

Fix: rank by `plan.stacks` in `finishHand` and `overcallEv`, or state in the docs that the ante counts first.

### P-5 (minor) The text after a first call hides the risk of an all-in over it
Feedback: "đã tính cả người sau bạn có thể call". The value also includes being raised off the hand: 10-14 % of the calls of KQs, JTs, AJo and 77 (3bb UTG, hero next with 11bb) face an all-in over. That is the lesson of this spot.

Fix: "đã tính cả người sau bạn có thể call hoặc all-in lại".

## Checked and right
- **Who goes over.** The simple rule loses 0.07-0.17bb per hand played against the best choice on chips, 0.003-0.035bb with ICM (8 chip spots with 2-8bb shoves, 3 ICM spots). With realistic callers behind it: 0.004-0.09bb. One place before the money it gains nothing over calling (-0.01bb), so there it is a style, not an edge.
- **Hero behind shove and re-shove** (3bb UTG, BTN 10bb, hero SB), app against play-out: 99 +3.44 / +2.96, AJs +1.62 / +1.75, KQs -0.01 / +0.22. ICM: -1.21 / -1.22, -2.46 / -2.32, -3.42 / -3.35. Remaining gaps are card removal of the folded seats.
- **82s at the second turn:** -0.25 / -0.26, share 24.2 % in both, needed 25.0 %. Plausible: BTN and SB mostly give up, 82s has live cards against QQ+ and AK, and their chips stay in.
- **First call with a re-shove possible behind:** KQs +0.91 / +0.90, JTs +0.16 / +0.08, AJo +0.56 / +0.62, 77 +0.43 / +0.40; the three ICM hands within 0.05.
- **Equity and need:** 588 random turns (577 behind an all-in over, 11 second turns), chips and ICM: the sign always agrees with the EV, also after rounding when the EV is over 0.3bb; none hidden. On chips need is 0-4 points below the price, with ICM up to 33 above it. No absurd value.
- **Shared prize and ICM units:** final table, hero 6bb level with the shover: 99 -0.35 / -0.43, AJs -0.75 / -0.76, KQs -0.76 / -0.78 with my own place count. Bigger stacks finish higher, units are bb.

Not checked: bounties at the second turn, and the screens in a browser.

## Ideas
- Say in one line why a villain goes over ("để đánh tay đôi với người shove"), so the player learns to do it with 99 or AJ himself.
- Grade the hero's own all-in over against a call when nobody has called yet: the play-out engine now has everything it needs.

## Second look (c6d3ca6)

**Verdict: ship.** P-1, P-2, P-3 and P-5 are closed. P-4 is withdrawn: the TDA 22 text counts the stack after the ante (read by the coordinator, not by me). One new minor finding, P-6.

- **P-1 closed.** CO 3bb shove, BTN calls then folds, hero SB, BB over: `need` is now 27.6 %, the same as the price. App / play-out: 55 +1.65 / +1.99, A9s -0.32 / -0.08, JTs -0.20 / -0.32, KQs -1.67 / -1.47, QJo -1.78 / -1.66 (standard error 0.11). What is left is card removal of the folded seats.
- **P-2 closed.** BB behind the all-in over, others folded, chips: no hand the rule plays loses. Still folded although they earn: 1.2-3.8 % of hands in seven spots (before: 5.7-10.4 %), 5.3 % against a SB who goes over a CO shove with a 62 % calling range. They are mostly 55, 44, ATo and suited broadways at about +0.6 to +1.8bb, fair for a simple rule. ICM: nothing missing except 99 at the final table (+0.5); AKo one place before the money still loses 0.7 and AKs 0.4.
- **`goesOver` still holds.** Average gain over a flat call, now that others defend: 0.13 (2bb UTG), 0.11 and 0.17 (3bb UTG), 0.20 and 0.10 (3bb CO), 0.09 (5bb CO), 0.08 (5bb BTN), 0.03bb (8bb CO). Lost against the best choice: 0.004-0.073bb on chips, 0.012-0.030bb with ICM. Weak aces from the first seats lose 0.3-0.6bb by it, AA 0.3-1.2bb; neither is worth a special case. The comment in `callRules.ts` still says 0.07-0.17bb, measured against the old folds; now it is under 0.08.
- **Hero behind an all-in over**, app / play-out: 99 +3.38 / +2.89, TT +4.29 / +3.90, AQo +1.80 / +2.29, AJs +1.58 / +1.68, KQs +0.02 / +0.28, 55 +0.39 / +0.16. ICM: -1.25 / -1.27, -2.47 / -2.34, -3.43 / -3.35. No answer changes sign. The gaps of up to 0.5bb go one way (pairs too high, high cards too low) because the app ignores what the folded seats threw away. Second turns, first calls and shared places are as before.

### P-6 (minor) Once somebody has called the all-in over, the next villain still defends as if nobody had
`over` stays `first`. BB behind a shove, an over and a call by the SB (price 24-27 %):
- Chips: AJo loses 0.7-1.9bb and A9s 1.0-2.5bb; 66 is about even. 77+, AJs, AQs, KQs and AK earn.
- ICM: JJ loses 1.0-2.4, TT 2.2-3.8 and AKo 2.5-3.8bb; QQ loses 0.1-1.7.

Rare (four players all-in), and no effect on the hero's grade was seen.

Fix: when a caller stands behind the one who went over, drop 66, A9s and AJo on chips and keep only AA, KK with ICM.
