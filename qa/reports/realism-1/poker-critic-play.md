# Realism 1: Đấu bot and Giải tay đôi (poker-critic)

Script: `npx vite-node qa/scripts/realism-play.mts 220 2 -v` (seconds, seed, `-v` prints every decision with a gap).
It plays random hands through `playHand.ts` / `miniTourney.ts` and replays each with its own rules and its own evaluator.
Run: 1,083 hands (658 Đấu bot, 425 in 35 tournaments), 299 showdowns, 2,142 player decisions, 220 s.
Live solves were capped at 60 iterations: enough for rules, not for judging how well the bot plays.
The wall-clock limit means the counts move by a few between runs; hands named by seed are fixed. I read the screens in code and did not open a browser.

## Rules: no error found
Checked on every hand, 0 errors: blinds and ante, who acts first on each street (heads-up included), pot shown, size of calls, minimum raise, no bet over the stack,
chips conserved in every view, uncalled bet returned, split pots (4 ties only), winner, name of the hand, no duplicate card, board fits the street,
button moves, chips after each tournament hand, forced all-ins at 2bb or less.

## Missing options: 1,899 of 2,142 player decisions (89%) offer less than a real table, even without counting free sizes
| Kind | Times |
|---|---|
| Automatic check into the last aggressor (known, being fixed) | 284 of the player (207 flop, 51 turn, 26 river), 133 of the bot |
| Facing a raise after the flop: only fold or call | 23 of the player's 24 (11 flop, 12 turn); 69 of the bot's 71 |
| No all-in on the flop | 259 (127 facing a bet, 132 when betting), plus the 11 above; offered 2 times |
| No all-in on the turn | 182 (152 + 30), plus the 12 above |
| No all-in on the river | 28 |
| One size of open; one size of 3-bet | 502; 283 |
| BB facing an open: all-in is the only 3-bet | 148 |
| First in: all-in is the only raise (under 12.5bb) | 30 |
| No limp from the SB / from BTN or CO | 318 / 220 |

## Findings

**P-1 (major) You cannot re-raise after the flop, and neither can the bot.**
- Repro: `sb25`, bot folder, you open, seed 200124. Flop pot 22.2bb, you bet and get raised, 7.4bb to call, 17.1bb left. Options: Fold, Call. Turn: `btn40`, GTO, you open, seed 200114, 13.3bb to call, 30.9bb left: Fold, Call.
- Real poker: with a set or a strong draw a player shoves here. This is the owner's complaint again, one action later.
- It also teaches something false: your flop raise can never be raised back (0 of 55 on the flop, 0 of 14 on the turn), so raising looks safer than it is.
- The limits text in both screens does not mention it.
- Cause: `maxRaises: 1`, `addAllin: false` in `flopConfig` and in the turn part of `liveConfig` (`spots.ts`).
- Fix: always offer the all-in to a player facing a raise. Turn: a change to `liveConfig`, no rebuild (re-check the solve time). Flop: **needs `public/flops` solved again**; do it in the rebuild the donk fix needs, not in a second one.

**P-2 (major) No all-in on the flop, and mostly none on the turn.**
- Repro: `co30`, bot station, you in the BB, seed 200003. 3-bet pot of 19.5bb, 20bb left: Check, Bet 6.4bb. A shove of about one pot is a normal play and is not offered.
- `btn20`, bluffer, BB, seed 200065: turn pot 8.85bb, 16.8bb left: Fold, Call 3bb, Raise 11.8bb. The raise leaves 5bb behind, where a real player would shove.
- Fix: offer all-in when the stack is up to about 2.5 pots, as the river already does (`MAX_JAM`). Turn: no rebuild. Flop: **rebuild, same one as P-1**.

**P-3 (major) No free choice of size on any street.**
- One open (2.2bb; 3.2bb from the SB), one 3-bet, one flop bet (50% pot, 33% in 3-bet pots), one raise. A real player sizes every bet, and 33% or 75% on the flop are everyday choices.
- The bet sizes are in the limits text, folded shut under the table; nothing next to the buttons says so.
- Fix now: a line by the buttons, "Bot chỉ biết các cỡ này". Real fix: a size box. On the turn and river, solve with the typed size added (no rebuild).
  On the flop, answer from the nearest solved size, keep the real chips, and mark the decision "không chấm" or approximate; more flop sizes **need the rebuild**.

**P-4 (major) Preflop under 28bb the only 3-bet is all-in; heads-up under 12.5bb the only raise is all-in.**
- Repro: `btn20`, you in the BB, seed 200005: Fold, Call 1.2bb, All-in 19bb. In the 20bb and 25bb spots this is every hand in the BB.
- Real poker: small 3-bets at 20-28bb, and limps and min-raises heads-up at 8-12bb, are common.
- The tournament screen says both. Đấu bot does not mention the 3-bet limit.
- Fix now: add it to the Đấu bot limits text. Real fix: a non-all-in 3-bet and a min-raise in the preflop model. That changes the preflop solution, so **the flops must be solved again**.

**P-5 (major) The player's own limp.**
- The brief lists the SB limp "for the bots" as being fixed. The player lacks it too: 318 SB decisions offer no limp (`sb25`, seed 200004: Fold, Raise 3.2bb, All-in 25bb).
- Fix: make sure that work gives the player the limp and the BB the free check and the raise over it. Limped pots need their own solved flops (**new files**). BTN and CO limps (220) matter much less: a line of text is enough.

**P-6 (minor) After an all-in is called, the whole board appears at once.**
- 194 of 299 showdowns. Repro: heads-up 40bb, seed 1, all-in and call preflop: the views go from 0 cards straight to 5 cards and the result.
- Real poker: both hands are turned up, then flop, turn and river come one by one.
- Fix: in `showdown()`, show both hands, then each street with a short pause. No rebuild.

**P-7 (minor) "All-in" shows the shorter stack, not yours.**
- Repro: tournament seed 2003, round 0, hand 7: you have 62.9bb, the button says "All-in 2.8bb". The bot's all-ins are written the same way.
- The result is right, because the rest comes back. The words are odd.
- Fix: "All-in (bot còn 2.8bb)" when you cover. No rebuild.

**P-8 (minor) At 2bb or less the tournament goes all-in for you.**
- 9 hands of 425. The claim "tay nào all-in cũng đúng" holds: the SB needs at most 25% equity in the hands seen. But a match can end without a click.
- Fix: one "All-in" button before the cards run out. When the BB is already all-in from blind and ante, only the SB has a choice. No rebuild.

**P-9 (minor) The bot's folded cards are always shown, also in "Đối thủ ẩn danh".**
- The owner chose this for learning, and it is good for that. But the mode is described as "để luyện đọc đối thủ", and at a table you never see folded cards, so reading people is much harder than here.
- Fix: one sentence saying so. Optional: a switch that shows only cards that reach a showdown. No rebuild.

**P-10 (minor) Tournament bets are not whole chips.**
- Heads-up 40bb at 25/50, seed 1: a bet of 313.5 chips; seed 6: 356.4. Real bets are multiples of the smallest chip (25).
- The screen shows bb only, so it is hardly visible; the chip bar then shows odd totals. Fix: round turn and river sizes to the smallest chip. No rebuild.

**P-11 (minor) No dealer button on the table.**
- Heads-up the seat is only called "SB". That the SB is also the button and acts last after the flop is explained only in the folded rules.
- Fix: "SB (button)" or a D marker. No rebuild.

## Suggested order
1. Before the flops are solved again for the donk bet, decide P-1, P-2 and the flop part of P-3 together: one rebuild (about 90 minutes by CLAUDE.md, longer with a bigger tree) instead of several. The limp and P-4 change preflop ranges, so they should land first.
2. Without a rebuild: turn all-in and re-raise, honest text by the buttons, P-6 to P-11.
3. Keep `realism-play.mts` as a check: rule errors 0, no single-option decision while chips are left, no "facing a raise: only fold or call".

## Ideas (not bugs)
- Pots against someone other than the BB (a BTN call of a CO open), and three-way pots: common at a full table, absent here.
- 30 flops per pot type: a regular will meet the same flop, with other suits, again. More flops if a rebuild happens anyway.
