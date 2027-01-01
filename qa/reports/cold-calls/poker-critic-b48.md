# Poker critic: B-48 (a stack per seat, bounties, re-graded imports)

Scope: `dccbfe4..HEAD`. Scripts: `qa/scripts/b48-critic.ts`, `b48-critic2.ts`, `b48-critic3.ts` (`npx vite-node <file>`, about 10 s each).
6-max, BB ante 1bb, open 2bb unless said. Stacks are UTG/HJ/CO/BTN/SB/BB.

**Verdict: do not ship as is.** The pot arithmetic (layers, refunds, busts, bounties) is right. The tree around a short stack is not:
two rules that are harmless with equal stacks (one caller of a shove; a call of an all-in means all-in for everybody) give wrong
strategies when somebody is short, and the import then grades with them.

## Findings

### PB-1 (critical): with a short stack in the SB the button shoves 30bb with 92% of hands
`vsJam`: the first caller ends the hand. A 2bb SB calls every shove, so the 30bb BB behind him never gets to act: the short stack is a shield.

| BTN 30bb first in, BB 30 | fold | raise | all-in 30bb | 72o all-in, EV vs fold |
|---|---|---|---|---|
| equal stacks | 53.1 | 46.2 | 0.7 | -2.59 |
| SB 2 | 1.5 | 6.3 | **92.2** | **+0.08** |
| SB 3 | 10.2 | 7.3 | **82.4** | -0.23 |
| SB 4 | 44.1 | 0.9 | **55.0** | -1.10 |
| SB 6 | 56.8 | 12.1 | 31.1 | -1.30 |
| SB 12 | 57.7 | 25.9 | 16.4 | -1.46 |
| SB 20 | 56.9 | 39.9 | 3.2 | -1.84 |

Control: with the 6bb stack in the BB (nobody behind him) BTN shoves 13.2%, not 31.1%. Part of the shoving at SB 6-12 may be sound; the excess is the shield.
At a table the BB calls or re-shoves over the short call. With SB 2 the import scorer gives 72o all-in for 30bb "correct".
The one-caller rule for an open shove is not in the "Vì sao xấp xỉ?" list of this screen either.
**Fix:** in `vsJam`, after seat j calls and a later seat has more chips than j, let the later seats answer (fold / call, one overcall) before the showdown;
`settle` already handles the three stacks. Regression test: BTN all-in with SB 2 / BB 30 stays near the equal-stack figure, and 72o all-in is negative.

### PB-2 (critical): calling a short all-in costs the whole stack
`coldJam`, `vsColdCall`, `vsSqueezeJam`, `callVsJamCalled`, `callVsCalled` (short caller) and the lines after a short `cold3bet` all-in end in `showdown(…)`,
which puts in `live[p]` of every player. Terminals recorded for BTN 30 / SB 2 / BB 30 include `62.0 / 0.0 / 0.0`: a 2bb all-in, called twice, plays for 30bb.

- BTN opens 2, SB is all-in for 2, BB needs 1bb more: the model **folds 90%** of BBs (87s: call -3.39bb; K7o: -2.38bb). At a table the price is 1bb into about 6.5bb; nearly every hand continues.
- Then BTN, who already matched the 2bb and has nothing to call, is asked "fold or call" and **folds 77%** (87s call -1.83bb).
- SB 6 all-in: BB folds 75.8%, BTN after a BB call folds 84.0%.
- 40bb table, BTN opens, SB calls, BB (6bb) all-in for 5: BTN folds 62%; SB folds 78.9% once BTN has called, for 3bb more, because "call" is 40bb.
- Overcalls look too good for the same reason: 99 in the BB against a 14bb SB shove is +5.75bb at 40bb stacks, +3.19bb in the 15bb solution.

**Fix:** "call" matches the all-in, no more: `showdown(u, inv, (p) => Math.min(live[p], live[jammer]))`, passed on to `allInPay` (its `to` parameter exists).
Skip the opener's node when his raise already covers the all-in. The side betting that is left out must be said in the list. A re-raise all-in over the short shove
(isolation) is a separate option: add it, or say it is missing. Regression test: BTN 30 / SB 2 / BB 30, BB folds under 15% after the SB's all-in.

### PB-3 (major): the import re-grades with these solutions
`ownStacksPlan` has no lower limit on the stacks behind. BTN 30bb, SB 2bb, 72o opened: the equal-stack grade is "mistake -0.38"; at own stacks the solver's best play
is all-in, and raise, all-in and fold all come out "best" or "correct". A real error is erased, and the row says "stack thật", which reads as more reliable.
**Fix:** after PB-1 / PB-2 re-check. Until then return null (keep the first grade and its note) when a seat from the opener on, other than the hero or the opener, has under about 12bb.

### PB-4 (major): bounty hands are re-graded at real stacks without the bounty
`ownStacksPlan` solves chipEV only. Study's own answer for BTN 50 / SB 12 / BB 15 (50% PKO, 300 of 1000 left, each bounty worth 12.3bb):

| | chipEV | chipEV + bounty |
|---|---|---|
| BTN plays | 39.6% | 100% |
| BTN calls the BB's all-in | 30.2% | 100% |
| BB calls BTN's all-in | 29.1% | 53.2% |

So a fold that throws away a bounty is graded right, and A2o opened is "inaccuracy 0.10" where the bounty answer has it best. The hand carries a note (`BOUNTY_NOTE`), so this is a labelled gap, not a hidden one.
**Fix (small):** in bounty hands do not call a looser play (raise, call or all-in where the solution folds) an error: mark it not graded. Later: use the bounties in the history (`seat.bounty`).

### PB-5 (major): texts in Study and Soi hand that are no longer true
1. "Vì sao xấp xỉ?", the "Mặc định chipEV" item still ends "Chưa tính bounty.", two lines above the item that says bounties count. Delete it, or write "Bounty chỉ tính khi có stack từng ghế."
2. "Stack từng ghế: … mỗi người all-in bằng đúng stack của mình, có side pot": not said that a side pot the main pot's winner is not in is split half / half, nor PB-1 and PB-2.
   Add: "Side pot giữa hai người còn lại được chia đôi (ước lượng)."
3. `HandsTab.tsx` line 250: "từ 13bb dùng lời giải preflop tính sẵn (mọi stack bằng nhau …)". Errors are now solved again at real stacks. Also say the other half: a play graded right is **not** checked at real stacks, so errors that only the real stacks show are missed. That is in `docs/` only.

### PB-6 (minor): two players out in one hand share the two places
ICM at a six-handed final table, SB 22 and BB 25 both bust: each gets 15.11 bb-equivalents. By the rules the bigger starting stack takes 5th (about 16.5) and the other 6th (about 13.8).
Error about 1.4bb for each, only when both bust. **Fix:** break ties between zero stacks by the starting stack, or name it in the list.

### PB-7 (minor): "fold" offered to a player who is already all-in
SB with 2bb facing a 2bb open is a real choice. A BB with 2bb is not: blind and ante take the whole stack (`live` = 1 = his blind), yet the tree gives fold / all-in. Read from the code, not solved.
**Fix:** treat him as a forced caller (`forcedCaller` exists in `chips.ts`).

## Checked and right
- **Accounting:** 527 payoff calls on 30/5/40/12/2/20, openers 0, 2 and 3: chips always add up, no negative stack, every bounty goes to a player with chips left and only for a player at zero. By reading `settle`: last chips go to the best hand that covered them, two busts are paid separately, uncalled chips return.
- **Short all-in for no more than the raise, heads-up with the opener:** shown down at once, as at a table. Against a 5bb all-in BTN calls 100%.
- **Short BB:** BTN opens less (46.9% at 30bb, 37% at BB 6 or 10); BB 6 never folds to a min-raise.
- **ICM final table:** 70bb leader on the BTN plays 65.7% (chipEV 43.6%), and the BB calls his shove 10.7% (18.9%). 25bb BTN into a 70bb BB plays 31.5% (43.8%) and calls the BB's all-in 9.0% (15.7%). Directions as published; sizes plausible.
- **PKO:** covering widens strongly. BTN calling any two for 12bb is consistent with the price: 12 / (29.5 + 12.3) = 29% needed. A covered 15bb BTN gets called by 89% of BBs (26% chipEV).
- **3 players (25/15/35):** converges in 0.35 s, BTN plays 42.5%.
- **`ownStacksPlan` seats:** dropping the empty 6-max seats, the 100bb cap and looking only from the opener on are right. The 15% threshold is reasonable. Not tested: 3-bet sizes that change with the own stacks.

## Ideas
- Show "ai cover ai" on the seat-stack line: it is what a PKO player looks at first.
- Show each bounty in bb on that line, so the student can check the price himself.
