# B-129 — realism check: "Stack lệch" in a PKO

Build of `1799e1c`, port 4177. 50 hands answered one by one plus 1 replayed mistake: 8-max PKO, 1000 entries. Tables: mid stage (500 left) chipEV 13 and ICM 13, near the bubble (165 left) ICM on a phone (390x844) 13 and chipEV 11.
Engine probes: `qa/scripts/realism-pko-short.mts`, `realism-pko-table.mts`, `realism-pko-scan.mts` (seed 7), and the branch's own `pko-published.mts`.

**Verdict: not ready.** Rules, order, stacks and prices are right. The solution itself is wrong where a short stack is covered (R-1), and the claimed match with GTO Wizard leaves out the rows that do not match (R-2).

## Decisions

| Decision | At a real table | In the app | Verdict |
| --- | --- | --- | --- |
| First in, not the SB | fold, limp, any raise from 2bb, all-in | fold, 2bb, all-in; the missing limp is named beside the buttons | options ok; grades R-1, R-2 |
| First in, SB | fold, limp, raise, all-in | fold, limp, 3bb, all-in; up to 11.5bb the 3bb raise is missing and not named | R-7 |
| Facing an open | fold, call, any 3-bet, all-in | the same with one size; missing small 3-bet named | ok |
| BB facing open + call | fold, call, squeeze, all-in | same | ok |
| BB facing a limp | check, raise, all-in | same | ok; note R-6 |
| Facing a 3-bet | fold, call, 4-bet, all-in | same, small 4-bet only when deep (not named at 17, 22.5 and 52bb) | R-7 |
| Facing an all-in | fold, call, over-shove with players behind | same; missing smaller raise named | ok; price in ICM R-3 |

Checked and right: order of action, stacks after the ante, bounties in bb on every seat, pot and call (capped at the shorter stack), chip price, price with the bounty in chipEV, a bounty counted only when the hero covers.
1x bounty: about 4.5bb mid stage, 1.45 to 1.95bb near the bubble, in line with `bountyPrice`.
Wait before a hand: 0.1 to 0.3s (one first hand 4.9s), with me thinking in between; a player answering within a second was not timed.

## Findings

### R-1 critical — a 10–14bb stack that everybody covers never open-shoves, and every shove is graded as a mistake
- Played: chipEV, mid stage, UTG+1 12bb, JTs, everybody behind has 17–61bb. All-in: **"Sai nặng", −1.36bb**; best is Raise 2bb (+0.02). Whole range: raise 14.7 %, all-in 0 %.
- Engine, 1x bounties, chipEV. BTN 10bb, all others 22bb: without bounties all-in 43.3 %, raise 0.1 %; with them **all-in 0 %, raise 32.1 %**. Cost of the shove: 22 −1.05 (Sai nặng), 55 −0.90, 88 −0.70, TT −0.65, AJo −0.66, AKo −0.65 (Sai).
  Same 0 % all-in at BTN 12 and 14bb, CO 10 and 12bb, HJ 10 and 12bb, in chipEV and in ICM (14 of 14 cases).
- Shoving 22, 55, AJo or AKo from 10bb first in is a normal play. Covered players do get called wider, so shoving less is right in direction; never, with no hand, is not credible. I found no published range for this exact spot.
- Likely cause (not proven): against the 2bb raise the covering BB never folds and only calls with 64.9 % of hands (72o call +0.39bb), so the raise costs the short stack little, while the shove meets the full bounty hunt.
- No cap applies: `softBounty` needs a bounty the hero can win (`open` = 0 here). The old cap for a hunted hero (`heroHunted`) was removed in this diff.
- Smallest honest fix: until the model is corrected, do not deal first-in decisions to a stack of 15bb or less that is covered by everybody behind, or grade those shoves against the push/fold solution with bounties. Put the 10bb BTN case in a test.

### R-2 major — the screen and the docs claim a match with GTO Wizard that the late seats do not have
- `pko-published.mts icm 5,6`, the same published table as in PREFLOP.md §12 (published figures as quoted in that script, I could not open the article):
  - BTN 37bb, blinds 19 / 12bb: published 24.8 → **30.1 % (min-open)**; ours with bounties **raise 0.1 %, all-in 52.0 %**.
  - SB 19bb against BB 12bb: published shove 41.4 → **61 %**; ours 53.6 → **91.9 %**.
- Both rows are missing from the table in PREFLOP.md. `PreflopStudy.tsx` says "lệch tối đa khoảng 4 điểm %": false.
- Not a one-off. 16 random tables, chipEV: SB all-in 32 → 50 % on average; SB 49.5bb against BB 20.5bb 30 → 73 %; BTN 80bb against blinds 25.5 / 16bb 5 → 22 %.
- It spoils the next question too. Played: BTN 33.5bb, blinds 14 / 16.5bb, ICM: all-in 41 %, raise only 8.4 %. The BB is then asked about that 8 % raise: 54o for 1bb more into 4.5bb (18 % price) is **"Sai", −0.32bb**. Against a normal BTN raise this is close. No note tells the player that the range he faces is so narrow.
- Fix: add both rows to the docs, drop or limit the "4 điểm %" claim. When a covering hero's small raise and his shove differ little, do not grade between them, and do not ask about an opener's raise that is the small part of his range (or say so beside the buttons).

### R-3 major — ICM: the price leaves out the bounty and points the wrong way
- Phone, near the bubble: BB 80bb, SB shoves 13.5bb with a 5.5bb bounty, T3s. Screen: "cần khoảng 45% equity nếu chỉ tính chip (ICM đòi cao hơn)". T3s has 36 %. So fold; the answer is **Call** (+0.06bb).
- In chipEV the same line adds "Tính cả bounty của SB: cần 37%". In ICM nothing says the bounty lowers the price. Seen on every ICM call of an all-in the hero covers (5 more hands).
- Fix: in ICM add "bounty của SB kéo mức này xuống", or show the break-even equity of the solved payoffs.

### R-4 minor — history and report call bounty decisions "chipEV"
- The hand says "chipEV + bounty"; the session table and the report say "chipEV" for the same hand (e.g. HJ 17bb A8o, CO 14bb QJo). Only calls of a covered all-in get "+ bounty".
- `drillPreflopHistory.ts:204` still uses the old rule. Fix: "+ bounty" whenever `spot.bounties` is set.

### R-5 minor — nothing warns where the model is known to be loose
- The SB plays 45 % against a CO open it does not cover (38bb against 41bb, ICM); J4s: 3-bet 93 % of the time. PREFLOP.md calls SB flats "far too wide"; the drill never says it, only the Study page does.
- `unevenClasses` leaves out thin flats, not thin 3-bets. J4s fold was graded "Ổn", so the harm is the strategy table shown.
- Fix: one sentence in the note when the hero is the SB facing an open.

### R-6 minor — the bounty note talks about folding where there is no Fold
- BB after an SB limp (Check / Raise / All-in): "ở tay sát nút giữa fold và chơi tiếp…". Seen 3 times. Keep only its first sentence there.

### R-7 minor — missing sizes not named
- SB first in at 11–11.5bb has Limp / All-in but no small raise, with no note. Facing a 3-bet at 17, 22.5 and 52bb (25bb effective) there is no small 4-bet, with no note. Other spots have such a sentence; add it here.

## Hands that looked right
AJo HJ against UTG+1 (call and 3-bet equal), 55 calling an SB shove (+1.60), KJs BB call, QJo SB over-shove of a 5bb BTN shove, 43s BB call with the 37 % price, KTo CO open at 39.5bb, K2o BTN fold to a 3-bet.

## Replay and Soi hand
- "Drill lại 2 lỗi này", first mistake (HJ 17bb A8o against a 3-bet): same table, stacks, bounties, cards and EVs (suits change).
- Soi hand, `qa/scripts/hh-icm.cjs` on this build, desktop and phone: the lines I read all passed (all of desktop). The PKO hand (JJ, SB, ICM + bounty, 160 left) was graded, results in 1s. This was the script's run, not hand by hand.

## Not checked
- Other table sizes, KO thường, satellites, final table, early stage; Chơi and push/fold screens; the timer and levels.
- Mistakes saved before this change and replayed now; signed-in history.
- GTO Wizard's article itself; whether the published BTN 30.1 % leaves out a separate shove share.
- The cause of R-1 and R-2 in `preflop.ts`.
