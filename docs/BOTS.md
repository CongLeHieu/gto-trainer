# Practice vs bot (Phase 5, T-11)

Status: **T-11a (GTO bot) built** (Trainer → Đấu bot); the exploitable bots are next. Decided with the owner on 2026-12-25.

## Decisions
- **Solver only.** Bots play from our own solver's strategies. No Claude API or other LLM, neither to play nor to grade.
- **Waits for the full postflop solver**, flop included (see "Needs first"). No interim bot that guesses on the flop.
- **Two kinds of bot.** A GTO bot for the fundamentals, and opponents with a known weakness for exploitative play: strong
  players learn from solvers, then deviate to attack the opponent's mistakes. A GTO-only bot does not train that second part.
- **Two grades per decision**: against GTO, and against the best exploit of this opponent.
- **Bots must bluff, call with air (float) and call 3-bets light.** The GTO bot does so at solver frequencies; the
  exploitable bots overdo it.
- **The bot's cards are shown after every hand**, folded hands included, so the player sees when it had a hand and when air.

## Opponents
| Bot | Deviation from the solver strategy | What the player practises |
|---|---|---|
| GTO | none: samples the solver's frequencies, including its bluffs, floats and light 3-bet calls | fundamentals |
| Over-bluffer | bets and raises too many weak hands | catching bluffs: call wider, bluff-raise less |
| Floater | calls the flop with air, then tries to take the pot on a later street | keep betting the turn, check-raise |
| Light 3-bet caller | continues against 3-bets with too many weak hands | 3-bet more for value, fewer bluffs |
| Over-folder | folds too much to bets and raises | bluff more often |
| Calling station | calls too wide, rarely raises | bet thinner for value, bluff less |

The "practises" column is the expected direction. In the app the advice comes from the computed best response, not from this
table; the poker-critic checks that the two agree.

## Model
- **Skewing.** An exploitable bot is the solver strategy with a deliberate, parameterised change: at chosen nodes and for
  chosen hand groups, probability moves from one action to another, by a strength setting. The result is stored as an
  ordinary strategy, so the bot's exact frequencies are always known.
- **Ranges follow the skew.** The bot's range on later streets comes from its skewed play on earlier ones (a floater reaches
  the turn with more air). Using the GTO range there would give wrong exploits.
- **GTO grade.** EV loss against the solver's strategy, on the existing scale (docs/TRAINER.md §3).
- **Exploit grade.** EV loss against the best response to this bot's actual strategy: EV of the best action minus EV of the
  chosen one, both against the skewed bot. The two grades may disagree on purpose (a correct exploit can lose EV against
  GTO), so the feedback shows both and names the weakness that explains the gap.
- **Finding the weakness.** The player can choose an opponent or meet an unnamed one and work out its type; the type is
  revealed at the end of the session.
- **Honesty.** Postflop is heads-up, with chosen bet sizes and approximate solutions. Label the bots and both grades as such;
  a "GTO bot" plays our solver's approximation, not exact GTO. The skewed bots are teaching models, not real player data.

## Needs first
1. ~~Flop solving~~ (P4-2, about 35 s per wide flop in the browser: too slow to play live, so solve ahead or in parallel) and
   ~~ranges taken from the preflop solver~~ (P4-3, `preflopSpot`). ICM payoffs (step 2 there) can
   follow; until then postflop decisions are graded in chipEV and labelled so.
2. ~~EV of every action at a node~~ (P4-3, `actionEv`): enough for the GTO grade. Mind its precision (docs/POSTFLOP.md P4-3): do not
   grade a loss under about 3 % pot as a mistake, nor any decision where under 5 % of the opponent's range gets there. Keep bots
   off preflop lines the solution almost never plays (`PreflopSpot.shares`).
3. Best response against an arbitrary fixed strategy: `actionEv` already plays a best response, but only against the solver's own
   average strategy. T-11b must let the caller replace that strategy (the skewed bot).

## T-11a as built
- **Spots** (`src/lib/play/spots.ts`): BTN–BB 40bb, CO–BB 30bb, SB–BB 25bb, BTN–BB 20bb at a 9-handed table, BB ante 1bb, open 2.2bb.
  The player takes either seat; in the BB, only deals the bot opens are kept. No stack of 60bb: its small 4-bet pots are the thin
  lines to stay off.
- **Flop solved ahead** (`flopSet.ts`, `npm run build:flops`): 30 flops per called pot (180 files, `public/flops/<id>/`), a
  systematic sample of the 1,755 flop classes by texture, each equally likely, suits renamed at random in play. One bet size (50 % pot,
  33 % in 3-bet pots), one raise, solved to 0.3 % pot. A file holds the flop street's strategies and the EV each action loses.
  Rebuild when the preflop grid, the spots, the flop tree or the solver change (`tests/play-flops.test.ts` compares the ranges).
- **Turn and river solved live** (`playHand.ts`, `liveConfig`): both ranges at the end of a street start the next street's solve,
  with more sizes. The solves assume the player plays the solver's range; the bot never reads the player's cards. The player's real hand
  stays in the solve with a tiny weight, so a hand the solver would not have brought there still gets its EVs.
- **Unusual lines**: when the player's line is one the solver takes under 5 % of the time, the bot's frequencies there are unfinished,
  so it keeps to actions within 3 % pot of its best one. After an action the solver never takes, the player's range is left as it was.
- **Grade**: preflop as in the preflop drill; postflop by share of the pot (under 3 % = noise, 8 %, 20 %). No grade for a flop decision
  with a hand outside the solver's range, or where the bot's line is thin.
- **Not in it yet**: ICM, saving hands to the account and the leak profile, more spots and flops, a bet into the last aggressor.

## Build order
| ID | Step |
|---|---|
| ~~T-11a~~ (done) | GTO bot: one heads-up hand, preflop → river, from a chosen spot; GTO grade; bot's cards shown after the hand |
| T-11b | Skewed strategies with range tracking, best response, exploit grade; first bots: over-bluffer, floater, light 3-bet caller (the owner's request) |
| T-11c | Over-folder, calling station; unnamed opponent |
| T-11d | Mini-tournament vs bots with rising blinds (extends the tournament run, T-7) |

Tests to plan for: the skewed strategy still sums to 1 and stays within its limits; skew 0 equals the GTO bot; the best
response never earns less than the GTO strategy against the same bot; hands can be replayed from a seed.
