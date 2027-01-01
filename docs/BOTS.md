# Practice vs bot (Phase 5, T-11)

Status: **T-11a (GTO bot), T-11b (five bots with a weakness, two grades), T-11c (unnamed opponent) (Trainer → Đấu bot) and T-11d (mini-tournament, Trainer → Giải tay đôi) built.** Decided with the owner on 2026-12-25.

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
| Over-bluffer | bets and raises too many weak hands | catching bluffs: check and call wider; raising also gains, as its extra bluffs fold |
| Floater | calls the flop with air, then tries to take the pot on a later street | check and let it bluff the later streets, then call or raise; keep betting only strong hands |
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
3. ~~Best response against an arbitrary fixed strategy~~ (T-11b: `actionEv` with a skew).

## T-11a as built
- **Spots** (`src/lib/play/spots.ts`): BTN–BB 40bb, CO–BB 30bb, SB–BB 25bb, BTN–BB 20bb, UTG–BB 40bb at a 9-handed table, BB ante 1bb, open 2.2bb.
  The player takes either seat; in the BB, only deals the bot opens are kept. No stack of 60bb: its small 4-bet pots are the thin
  lines to stay off. A raise that leads to a pot without solved flops (`hasFlops`: small 4-bets at 40bb, small 3-bets in a spot without a
  3-bet pot or smaller than the solved one) is left out of the options and named beside the buttons.
  Heads-up near 22bb the solution answers a 3-bet with a fold or an all-in only; a player still calls, so the flops of that pot are solved
  with the 15 % of the raised hands that lose least by calling (`threeBetCalls` in `preflopSpot.ts`).
- **Flop solved ahead** (`flopSet.ts`, `npm run build:flops`): 30 flops per called pot, 20 after a limp (`public/flops/<id>/`), a
  systematic sample of the 1,755 flop classes by texture, each equally likely, suits renamed at random in play. Bet sizes and all-ins: see the last section. Solved to 0.3 % pot. A file holds the flop street's strategies and the EV each action loses.
  Rebuild when the preflop grid, the spots, the flop tree or the solver change (`tests/play-flops.test.ts` compares the ranges).
- **Turn and river solved live** (`playHand.ts`, `liveConfig`): both ranges at the end of a street start the next street's solve,
  with more sizes. The solves assume the player plays the solver's range; the bot never reads the player's cards. The player's real hand
  stays in the solve with a tiny weight, so a hand the solver would not have brought there still gets its EVs.
- **Unusual lines**: when the player's line is one the solver takes under 5 % of the time, the bot's frequencies there are unfinished,
  so it keeps to actions within 3 % pot of its best one. After an action the solver never takes, the player's range is left as it was.
- **Grade**: preflop as in the preflop drill; postflop by share of the pot (under 3 % = noise, 8 %, 20 %). No grade for a flop decision
  with a hand outside the solver's range, or where the bot's line is thin.
- **Hands players bring** (`nearHands` in `bots.ts`, realism 10): the model's BB never flats pairs or most suited aces, so a player who did had no flop grade and the bot had no sets. Up to 200 combos per player in
  raised pots (100 in the others), the ones that lose least by the call, are in the flop solves with next to no weight: they get a strategy and a grade, the others' answers stay.
- **Not in it yet**: ICM after the flop, more than two players (the tournament run has both: ICM solved, rule-of-thumb villains with three).

## T-11b as built
- **Flaws** (`src/lib/play/bots.ts`, `BOTS`): per street, shares of probability moved between actions (`postflop/skew.ts`): check → bet and
  fold → raise for weak hands (equity against the player's whole range at the start of the street under about 40 %), fold → call, call → fold
  below an equity, raise → call. Before the flop: fold → call or call → fold (only calls that gain under 1bb) at the BB's answer to the
  open and the opener's answers to a 3-bet. All five bots of the table are in; they use the same few numbers.

| Bot | Flaw |
|---|---|
| Hay bluff | weak hands: half of the checks become bets, 20–25 % of the folds become raises, every street |
| Call air (float) | flop: 60 % of all folds become calls, when the price is not far off (`callPrice` 0.8); turn and river: 40–50 % of the checks of weak hands become bets |
| Call 3-bet nhẹ | as the opener: 60 % of the folds to a 3-bet become calls (15 % against a 3-bet shove); after the flop in 3-bet pots 70 % of the bets of his weak hands become checks |
| Fold quá nhiều | 45 % of the calls short of a strong hand become folds; half of the thin calls before the flop too |
| Call quá rộng | about half of the folds with some equity become calls, when his equity is at least 1 / 1.1 / 1.3 times the price (flop / turn / river: no more calls of a river shove with king high), 60 % of the raises become calls; solver play before the flop |

- **Price** (`callPrice`, `hold` in `skew.ts` and `skew.rs`, realism 10): a fold turns into a call only with equity of at least the price times `callPrice`; `hold` is the share of a weak hand's bets that become checks.
  Before it the best exploit of the light 3-bet caller was to slow-play strong hands, because his added hands bluffed like the solver's; now it is to bet them (`qa/scripts/r10-slow.mts`, `r10-station.mts`).
- **Two ranges.** The solves and the GTO grade follow the bot's range as the solver plays it; the exploit follows the range as it really
  plays. Hands only the flawed bot brings are in the solves with next to no weight, so they get a strategy without changing the others'.
- **Exploit grade.** `Solver::action_ev` with `set_skew` (Rust, `skew.rs`): the opponent plays its average strategy with the flaw on this and
  every later street, the player the best response. Exact for that fixed opponent, in the tree of the solve. `tests/skew.test.ts` works it out by
  hand on a turn spot, which also keeps the Rust and TypeScript rules equal.
- **Flop.** The exploit losses of each bot are in the shipped flop files (`e`), computed with the solve; `BOTS_KEY` in each file names the flaws
  they were made for. **A change to `BOTS` needs `npm run build:flops`** (a test compares the key).
- **Preflop.** `exploitPreflop`: the preflop model with the bot's flawed nodes and the player's best response. The flaws after the flop are not
  priced in, so against the over-bluffer, the floater and the station both preflop grades are the same.
- **Limits.** The bot does not adapt. The turn is solved again with more sizes than the flop file assumed, so the exploit of a flop
  decision is priced with a simpler turn and river than the ones then played. In rare lines the bot keeps to good actions first, then its
  flaw applies.
- **Advice that surprises** (QA T-11b, checked on btn40): against the over-folder the best play in a 3-bet pot is often to check the flop,
  because the tree's small flop bet still gets raised and the bot folds far more to the later, bigger bet. The review then says that waiting earns
  more. Such lines are right against these bots in this tree; the page says they are not general rules against people.
- **Totals** are kept per opponent; against a flawed bot the grade counts are the exploit ones.

## T-11c as built
- **Session** (`src/lib/play/hidden.ts`): the type is drawn from the bots that can sit there, all equally likely, GTO included. The light 3-bet
  caller is left out where it could not show (no 3-bet pot at the table, or the player always opens). Table and seat stay fixed while the session
  is open; it has no set length, survives a reload, and ends with the guess (or by asking for the answer).
- **Nothing gives the type away** (`hideType`): until the guess the hand looks as if played against the GTO bot, with the GTO grade only. The
  solver's frequencies for the bot's hand are shown, as they are what its play is compared with. Hands count for the session, not for a bot's totals.
- **Notes**: in eight situations that tell the types apart, how often the bot did it and how often the GTO bot would have with the same hands; rows more than
  two standard deviations apart are bold. The page also names what the player has not tried enough (3-bet, bet, check).
- **Answer**: every bot decision carries `odds`, the chance that each type makes that choice with that hand. Bayes over all of them gives the
  probability of each type; the choices with the highest ratio to the GTO bot are listed as the moments that gave it away. The guess is judged by those
  probabilities (`verdict`): a right one can be lucky, a wrong one reasonable, or the hands could not tell the two types apart. The exploit losses are shown then too.
- **How many hands**: simulated on btn40 (90 hands per type, a player who bets, raises and 3-bets often), the most likely type is the right one about 6 times in 10
  after 10 hands, 8 in 10 after 20 and 9 in 10 after 30, for an observer who knows every frequency. The page suggests 20.
  A player who never bets or 3-bets gets it right only about 4 times in 10 after 20 hands (QA T-11c).

## T-11d as built
- **Format** (`src/lib/play/miniTourney.ts`): a knockout of 2, 4 or 8 players, so 1 to 3 heads-up matches. Each match starts at 40bb each and the
  first level; the blinds rise every 10 or 4 hands, the button moves every hand, no chips means out. The opponents are different bots with a
  weakness, drawn at random and named (not the light 3-bet caller: at these stacks most 3-bets are all-in, so it would hardly show); the final is against the GTO bot.
- **Why heads-up.** A full table needs flops for every pair of seats and stacks, and the preflop model has equal stacks and one caller.
  Heads-up only the smaller stack counts, so real, unequal stacks fit the model exactly (`stackBb`), and chipEV equals ICM whatever the prizes:
  the grade needs no correction. The full-table run with ICM stays T-7 (push/fold).
- **Any stack.** Preflop is solved live at the hand's real stack (about 0.1 s). Flops are solved ahead at 40, 30, 22 and 17bb (`HU_SPOTS`, 340
  files) and used for the nearest stack by ratio (`huSpot`), with the ranges and all-ins of the real one (`fitStack`); `covers` puts the hands
  that only come at the other stacks into those solves. The turn and river are solved live at the real stack. Flop grades between two depths are therefore less precise.
- **Short stacks.** Under 12.5bb only all-in or fold. The bluffer shoves wider from the SB, the over-folder shoves and calls tighter, the station calls wider (`short` in `bots.ts`, `qa/scripts/short-flaws.mts`); the floater plays like the solver. The exploit grade counts it. At 2bb or
  less the BB is all-in from blind and ante; the player in the SB still chooses fold or all-in (`shortAsk`, not graded).
- **Every deal counts**: the bot may fold its small blind (at the 9-handed spots only hands it opens are dealt).
- **Winning chance.** Heads-up the chance to win grows with the chips, so a loss of EV is shown as a share of the match too: 1bb costs more at high blinds.
- **Limp** (B-46b, below): the small blind now folds 7–16 % of hands instead of 23–30 %.
- **State** is stored after every hand; a reload deals the same hand again.

## T-11e as built (realism round 10)
- **Hands are kept** (`botHistory.ts`, `components/botHistoryRun.ts`): the graded decisions of every finished hand, in the account (table `bot_decisions`, newest 5,000, own rows only) or in the browser (`gto.botHistory:anon`, 500).
  Hands with a hidden opponent are saved without his type. Hôm nay → "Ván đấu với bot" shows the loss by street and situation and the costliest hands.
- **"Chơi lại ván này"**: the same cards for both, the same table and opponent; it counts neither in the totals nor in the history.
- **Link to the lookup** under a preflop decision, when the tournament settings give the same table; otherwise it says what to change.

## B-46b as built: the small blind limps
- **Where.** SB–BB 25bb and every heads-up hand from 12.5bb up (`playGame` sets `sbLimp` when the spot has a `limpPot`). The line is the preflop
  model's (docs/PREFLOP.md §10): limp; the BB checks, raises to 3bb (3.5bb heads-up) or jams; the limper answers, and may shove over the raise.
- **Two more called pots**, `limpPot` (limp, check) and `isoPot` (limp, raise, call), 20 flops each (the files of the wide limped ranges are the
  largest); 710 files in all. After a limp nobody has raised, so both sides bet 33 % or 75 % pot.
- **Depths.** Heads-up flops are solved at 40, 30, 22 and 17bb, no longer at 20 and 15bb: at 15bb the SB has no small raise and the BB none over a limp, so their
  ranges would be empty.
- **Flaws.** The over-folder also folds its limps to a raise or a jam; the other types limp like the solver. A raise over a limp does not count as a 3-bet.
- **Known limit.** The preflop model only estimates the play after the flop, so at short stacks the BB jams over a limp more than it should (43 % of hands at 17bb;
  B-49). The heads-up page says so.

## Build order
| ID | Step |
|---|---|
| ~~T-11a~~ (done) | GTO bot: one heads-up hand, preflop → river, from a chosen spot; GTO grade; bot's cards shown after the hand |
| ~~T-11b~~ (done) | Skewed strategies with range tracking, best response, exploit grade; all five bots (over-folder and calling station moved here from T-11c: one flop rebuild for all) |
| ~~T-11c~~ (done) | Unnamed opponent: play without knowing the type, guess it, revealed at the end of the session |
| ~~T-11d~~ (done) | Mini-tournament vs bots with rising blinds: a knockout of heads-up matches |

Tests to plan for: the skewed strategy still sums to 1 and stays within its limits; skew 0 equals the GTO bot; the best
response never earns less than the GTO strategy against the same bot; hands can be replayed from a seed.

## Donk bets, two c-bet sizes and all-ins as built
- **Rule.** The player out of position chooses on every street, also when the other one bet or raised last before it. Until now that check was made for the player.
- **Flop** (`flopConfig`): the last raiser before the flop bets 33 % or 75 % pot in raised and raised-limp pots, 33 % in 3-bet pots; the other player (a donk bet, or a bet after a check)
  `DONK_BET` = 33 %; both sides 33 % or 75 % in a limped pot. One raise.
- **All-in.** The last raise allowed on the flop, turn and river can still be answered with an all-in (`StreetSizes.lastAllin`). With at most 2.5 pots behind (`MAX_JAM`) both players can also jam as a bet
  or over a bet; deeper jams are almost never played, so the answers to them would be poor.
- **Checked** (`qa/scripts/donk-flop.mts`): a 33 % and a 50 % donk bet are worth the same to OOP (within the 0.3 % pot of the solves). On 7h6d3h at 40bb the BB leads 11 %, on A-Q-3 rainbow under 1 %.
  Donk share over all flops: btn40 2.9 % (published about 2 %), co30 4 %, btn20 10 %, SB–BB after limp, raise, call 44 % (the SB calls the raise with few strong hands), heads-up 23-36 % (hu40 30, hu30 23, hu22 28, hu17 36). The high ones come from the preflop model (the raiser jams
  or limps many strong hands, B-49), not from the flop solves; the help texts say so (qa/reports/donk/).
- **Turn and river** (`liveConfig`): donk bets use the same sizes as any other bet.
- **Limit.** Inside the flop solve and the turn solve, OOP cannot lead into the aggressor on the *later* streets (`donk` = false; the tree would pass the size cap). So the EVs of a
  flop or turn decision miss what a later donk bet adds. The street itself is solved again with it when it comes.
- **Flawed bots** get no extra bluffs on a donk bet (`skewLead`): their flaw is betting weak hands with the lead or after a check, and leading them all would leave no weak hand to check.

## Against a real table (realism round 3) as built
- **Own size** (`sizes.ts`, `Ask.size`). After the flop the player can type any bet (from 1bb) or raise (at least the last raise); from 95 % of
  the stack it is all-in. *Turn and river:* the street is solved again with that size added to his own (`liveConfig` `own`), so the bot
  answers it and it is graded. *Flop:* solved ahead, so the bot answers one of the two solved sizes around it, drawn by the pseudo-harmonic
  rule; a bet under the smallest one is mostly taken as a check (the bot does not fold). To a bet above the largest solved
  size the bot goes on with fewer hands, in proportion to pot / (pot + bet), the ones with the most equity (`facingMore`). The real chips stay on the table, later raises of
  the street keep their share of the bet, and the rest of the flop is not graded (`noGrade: 'size'`). The turn is then solved from the real pot.
- Bets are in steps of 0.1bb (whole chips at every blind level of the mini-tournament).
- **All-in and called:** both hands are turned up and the board comes flop, turn, river (`runout`, `PlayDeps.pause`).
- A dealer button; the kicker that decides is named; the last 20 of 30 flops of a pot do not come again in Đấu bot (`PlayDeps.seen`).
- **Not yet:** own sizes before the flop; small 4-bets at 40bb (no solved flops for a 4-bet pot).

## What the exploit grade may claim (realism round 4)
- Against the light 3-bet caller the best exploit with KK was mostly to check; since realism 10 his added hands stop bluffing and betting is best on most flops (`qa/scripts/r4-kk.mts`). `exploitGrade`: a bet or raise the solver also likes is at worst "Hơi lệch" when the exploit is only to wait; the EV loss stays.
- On a line the solver hardly takes, its answers to a bet or raise are unfinished: nothing resting on them gets an exploit grade; call, check and fold do.
- `unfinished`: an action the solver plays 10 % or more that would lose 8 % of the pot means the branch is not solved well; no GTO grade.
- Ungraded choices show no EV losses. Rows of the bot on rare lines say that it keeps to its good actions.
- The daily plan asks for five whole hands (`handsToday.ts`, this browser only).

## Where the game grades milder than the model (`fairGrade.ts`)

The preflop model shoves and 3-bets more than strong players do from 20bb, and over an SB limp it raises trash while checking hands people raise. The bots play it as it is; the
player is not faulted for the normal play:

- BB against an open: a call that beats folding is right with every hand but JJ+ and AK (those: an Inaccuracy, as in the drill).
- Where an all-in is best at 20bb or deeper: a limp, a small raise, or the call of a 3-bet, that beats folding is right. JJ+ and AK first in may raise small at any depth.
- SB first in, where the model limps or raises: limp and raise within 0.4bb of each other are both right.
- After an SB limp: a raise (from 20bb an all-in too) is not graded; a free check is right with every hand but 99+, AQ and AK.
- Flop, raised pot, player in the BB: calling a bet with top pair or better costs an Inaccuracy at most, because the BB's range has no sets in the model.

The exploit grade against a bot with a preflop flaw is as mild only where the flaw leaves the best action unchanged (`fairExploit`).

The review says so beside the decision. The drill keeps its own rules (`modelDoubt`).

## Set of 2027-01-01 (realism 10)
- 710 flops, folder `82b348d9da7e7cb8` replaced by `c2403b06bd39fa7d` once three flops that had stopped at 150 iterations (0.31 to 0.35 % of the pot) were solved on: the cap is now 300 and every flop is under 0.3 %.
- **Rebuilding in about 25 minutes:** the solves give the same bytes on any machine. Push a temporary workflow (`on: push` of a file with the names left to do, a matrix of 18 shards, each
  `xargs -P 4 -n 1 vite-node scripts/build-flops.ts --worker` and `upload-artifact` of `bench/results/flops/*.json`), download the artifacts into `bench/results/flops/`, run `npm run build:flops`
  (nothing left to solve: it only assembles the folder), then `scripts/flop-report.ts`. Delete the workflow before the PR.
- Bot check (`play-bot-quality.mts`, 10 tables, four kinds of player): no decision of the bot lost more than 10 % of the pot.
- **A costly hand played again:** a stored decision keeps the seed, seat, pot and the flops left out when its flop was drawn (`spot.again`), so "Quyết định tốn nhất" in Hôm nay deals the same hand. Not for the unnamed
  opponent, the match, or hands from before another flop set (`set`).
