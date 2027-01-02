# Trainer design (tournament-first)

Benchmarked against the features commercial study tools advertise: GTO Wizard trainer, DTO MTT, ICMIZER MTT Coach, Poker Academy, PokerCraft-style post-session review. Their feature lists come from secondary sources (reviews, store listings), not verified hands-on. We take ideas for *functionality* only; UI, naming, content and solutions are our own.

## 1. Training modes
| Mode | What the user does | Depends on |
|---|---|---|
| **Spot drill** | One decision per hand in a chosen spot (e.g. 12bb BvB shove/fold, CO open vs BB at 25bb) | B-3 solver / preflop tables |
| **Street drill** | Play one street of a postflop spot | Phase 4 postflop solver |
| **Full hand vs bot** | Play the whole hand preflop → river vs a solver-driven bot: GTO, or with a deliberate weakness to exploit (docs/BOTS.md) | Phase 4–5 |
| **Tournament run** | Sequence of spots with rising blinds, changing stacks, bubble/FT, PKO bounties; results in $EV | B-2 ICM + B-3 |
| **Speed / timebank** | Same spots with a 5–15 s timer; timeouts count as the worst action | any |
| **Multi-table** | 2–4 drills at once to simulate online volume | any |
| **Custom drill** | User saves a drill: settings + spot filters + hand filters + difficulty; shareable link | B-1 settings |

## 2. Difficulty ladder (makes training progressively harder)
1. **Beginner**: pure-strategy hands only (frequency 0% or 100%), simple spots (first-in push/fold), answers Raise/Fold.
2. **Intermediate**: hands near the range boundary, call-off spots, ICM stages, simplified sizing buckets.
3. **Advanced**: mixed strategies must be played *at frequency* (RNG roll shown 0–99, "raise if RNG < 63"), all real sizings, 3-bet/4-bet/jam trees, PKO.
4. **Expert**: full-hand and tournament-run modes, timebank, multi-table, multiway, final table ICM with uneven stacks.
Adaptive mode: the system raises or lowers the level based on rolling EV loss (e.g. promote at < 0.5 bb/100 decisions over 50 decisions).

## 3. Scoring and feedback
- Per decision: the user's action, the solver strategy (frequencies), **EV of every action**, **EV loss** in bb (chipEV) and in **$ / % prize pool (ICM)**.
- Grades by EV loss: Best / Correct (mixed) / Inaccuracy / Mistake / Blunder, shown as Chuẩn / Ổn / Hơi lệch / Sai / Sai nặng (thresholds in bb, tighter on bubble).
- **Accuracy score** per session (0–100, EV-weighted, not just % right) and **bb/100 lost**.
- Explanation card: why (bubble factor, risk premium, blockers, bounty value, stack-to-blind), plus a compact 13×13 grid with the hand highlighted.

## 4. Personalization
- **Leak profile** from history: EV loss heat-map by stage × stack depth × position × spot type × hand class.
- **Spaced repetition**: missed spots/hands come back after 1, 3, 7, 21 days; mastered ones fade out.
- **Daily plan**: 10–15 minutes generated from the biggest leaks.
- Goal tracking: accuracy and bb/100 trend over time.

## 5. Post-session analysis
- Session report: decisions, accuracy, total EV loss, worst 10 mistakes with replay.
- Filters (stage, stack, position, grade); export/share a hand.
- "Drill this again" button builds a custom drill from the mistakes.

## 6. Preflop drill 15–60bb (B-45, built 2026-12-23)
Trainer → "Preflop 15–60bb" (the view switch sits above the push/fold drill; the choice is kept in localStorage).
- **Nodes.** Every node kind of the preflop solver (docs/PREFLOP.md §1 / §9): RFI, vs open raise, vs open shove,
  vs 3-bet, vs 3-bet shove, vs 4-bet, vs 4-bet shove, vs 5-bet shove. A kind is drawn uniformly among the enabled
  ones, then a node of that kind (any opener / responder pair); its opener names the sub-game (shipped grid on the grid
  settings, else solved on demand; ICM on demand on the grid stacks, settings' stage / players / field). When the drawn
  node is missing (no small 3-bet, no 4-bet to size), rare (villain range < RARE_NODE) or has no close decision, the
  other enabled nodes of the same sub-game are tried before a new draw (no extra request).
- **Actions.** Every action the solver has at the node, labelled as in Study (Fold / Call / Raise x / 3-bet x /
  4-bet x / All-in x); keys F / C / R / A or 1–4, Space / Enter = next hand.
- **Dealing.** Only hands the hero brings to the node (own reach ≥ PREFLOP_REACH_EPS), by combos × reach. A share
  (0 / 60% / 100%) comes from the close decisions: mixed classes (no action ≥ 90%) or two actions within 0.15bb. Nodes with a narrow villain range and classes with unstable EVs (an action played ≥ 25% losing ≥ 0.3bb) are not dealt (QA B-45 P-1).
- **Scoring.** EV loss = EV(best action) − EV(chosen) for the dealt class (chipEV bb; ICM bb-equivalents), graded on
  the push/fold scale (`gradeOf`: Correct < 0.05bb or < 0.3bb when the solver plays the action ≥ 25%). Stake =
  EV(best) − EV(worst). Session stats reuse `drillStats` (EV-weighted accuracy, Best/Correct %).
- **Feedback.** Per action: the solver's frequency for this hand and its EV vs fold; all-in equity vs the villain's
  range at the node; the node's whole-range summary. Model notes on the hand: the SB may limp only with that
  setting (PREFLOP.md §10); only the BB overcalls behind a cold call (PREFLOP.md §11); bounties are not counted (uniform stacks).
- **Against a real table (`modelDoubt`, B-49).** Called pots are valued from our postflop solves, with an error of up to about
  0.1bb per hand, so an action within 0.1bb of the best one costs nothing (exact where a call ends the betting). From 30bb, all-ins
  nobody makes (small pairs and suited hands without an ace or king before a raise; over a 3-bet all but 88+, AQ+, AJs, KQs, A2s–A5s)
  are not dealt. Folding to a 3-bet all-in from 25bb is free when the call wins under 0.5bb. All-ins deeper than `JAM_DEALT_MAX`
  are neither dealt nor graded. The hand import and the Preflop lookup follow the same rules.
- **Not yet.** Per-seat stacks (B-48); several hands per ICM sub-game and the other leftovers of B-45c (docs/BACKLOG.md).

**Waiting (B-133, 2027-01-01).** The next hand is solved while this one is answered. With ICM that takes 3–12 s, longer than a fast answer. When it
is not ready, the drill asks up to two more decisions of the sub-game it already has (same opener and stack, other seats, new cards; the open first),
then waits. Not in "Drill lại" and "Stack lệch" (which has its own questions per table), nor after a change of settings or level. The sums of the
solver run with SIMD (`crates/pairsum`), with the same bits as before. Starting an ICM solve from the chipEV answer was three times faster, but
lines that are hardly ever reached kept wrong EVs (1–3bb on a bad all-in), so a mistake there would be graded too mildly: not used.

### 6.1 Levels, RNG, timebank, history (B-45b, built 2026-12-25)
- **Levels** (`lib/drillPreflopLevel.ts`; the adaptive window and thresholds are §3's). A level sets the node kinds, stacks, hard
  share and modes; table, antes, open size and the EV model stay the user's. Cấp 1: RFI and BB vs open at 25–40bb, clear
  hands only (solver ≥ 98%, any other side loses ≥ 0.3bb; raise and all-in are one side when both are graded Correct, e.g.
  AA in the BB at 30bb), the side drawn first among fold / call / raise with ≥ 4 clear hands. Left out as model artefacts:
  other seats facing an open (only the BB can flat) and pots opened by the SB (limp, raise and shove are close), except heads-up. Every level
  draws the kinds by weight (RFI and vs open 4, 3-bet kinds 2, the rest 1), half of the vs-open hands in the BB. Cấp 2: + open shove, 3-bet shove, BB vs SB limp, 60% hard. Cấp 3:
  + 3-bet, 4-bet shove, the limper vs a raise / shove, 80% hard, RNG. Cấp 4: every kind, 90% hard, RNG, 15 s. Cấp 3 → 4 needs a median ≤ 9 s. A player
  with a config stored before the levels starts on Tự chọn.
- **RNG.** Mixed = ≥ 2 actions played ≥ 10%, all within 0.3bb of the best. Roll 0–99 → all-in, raise, call, fold in that order by
  frequency (actions < 10% left out, the rest scaled to 100). Grades stay EV-based; 25% of the deals are mixed hands.
- **Timebank.** On timeout the hand is folded, or checked behind a limp (as at a real table): its EV loss counts, grade at least Inaccuracy (the same in the push/fold drill). Each drill has
  its own clock (`components/decisionClock.tsx`); the user's toggles are kept per device (B-41, both drills).
- **History.** Own table `preflop_decisions` (signed in; newest 5,000 kept) or localStorage (500); the panel and the reports read
  the newest 500. Report by kind / position / stack / level and the 10 worst mistakes.
- **"Drill lại".** Rebuilt on the recorded table, ante, open size, stack and node, so a chipEV replay has the same solution; ICM
  hands take the payouts and stage of the current settings (a warning says when they differ).
- **"Xem trong Study"** opens the hand's node, stack, model and hand when the settings still give the same solution.

### 6.3 Uneven stacks and bounties (B-48b, realism round 8, 2027-01-01)
- "Luyện stack lệch" (`src/lib/unevenStacks.ts`): every table is drawn (log-normal stacks around the settings' average, kept in 18–30bb; 4–80bb a seat), the
  opener's sub-game is solved at those stacks (PREFLOP.md §12), and up to `PER_TABLE` questions are asked from one solve, so the next hand is mostly ready at
  once. Hero from 10bb, at most 60bb at stake: this also covers the re-shove over a small open at 10–14bb and the all-in over a short shove (R-4).
- Near the money and later the stacks spread more; a re-shove from 14bb or less comes up three times as often. A shove that nobody would fold to is not asked.
- A question needs stacks that differ by half or more among the players who matter. ICM: only the last openers (their later seats are solved with ICM too).
- PKO / KO: the sub-game is solved with the bounties (B-129, PREFLOP.md §12), so opens, flats, re-shoves and calls are graded with them, and the villains' ranges count them
  too. What a bounty won after the flop is worth is an estimate: where the hero can still win one, playing on instead of folding (or the other way round) costs an
  Inaccuracy at most while it trails by less than a tenth of that bounty (`softBounty`), and a flat outside the BB that leads the fold by less than that
  (or than 0.25bb, in every event) is not dealt (`unevenClasses`): flats with players behind are still wider than published ones (B-134). Nor is a small open that the opener makes with less than a
  third of the hands he plays (`rareOpen`).
- Value of a bounty, in every view (`pushfoldMulti.ts` `bountyPrice`): the cash paid now × chips in play / (prizes not paid yet + bounties left), × (1 − 2 / players left):
  a starting bounty of a 50 % PKO is a quarter of a stack on the first hand, 9.4bb in GTO Wizard's example (200 entries, 70 % left, 50bb) and nothing heads-up, where the winner takes
  both heads anyway. Until round 8 it was 2–3 times as much. In ICM the bounty keeps its cash value and every chip also gets its share of
  the bounties still on the heads (`bounty.later`, in proportion to the stack, B-128): the risk premium on the bubble of a 50 % PKO drops from 12.6 to 8.5 points (30bb against 41bb).
  Not modelled: a big stack wins more than its share, because it covers more players.
- Decisions keep the table (`spot.stacks`, `spot.bounties`), are filed under the nearest grid stack and can be drilled again; "Xem lời giải" is not offered (Study shows the settings' own table).
- B-93: a saved "Thiết lập giải" reaches the running drill (preflop, and the random push/fold drill) from the next hand; the session goes on. Steps of the daily plan and custom drills keep their own.

### 6.2 Resteal exercise and grades of standard plays (realism round 5, 2026-12-31)
- "Luyện resteal 15–25bb" (`src/lib/resteal.ts`): one open in front, hero at 15, 20 or 25bb in any seat that re-shoves at least 3 % of its hands. Every
  option of the solution is offered (fold, call, small 3-bet, all-in). 85 % of the hands lie on the all-in line, half of them all-ins, half within 0.3bb of one. Runs as Tự chọn: no level changes.
- The open comes mostly from the CO, BTN and SB (about 60 % of the hands), as at a table; a hand the solution shoves is never taught as a small 3-bet or a call.
- Grades: JJ, TT, AQs, AJs, KQs raised small over an open cost nothing from 25bb when the raise beats a fold and trails by under 0.8bb (AQo, ATs, KJs: an
  Inaccuracy at most), because the model's preference jumps between neighbouring seats; as a squeeze over a call they stay an Inaccuracy at most beyond that. Folding to a re-shove over an open
  and a call (or a cold shove) from 25bb is an Inaccuracy at most except with TT+, AK, and AQs, 99 when the CO or BTN opened: the model re-shoves wider than people do. At 20bb the same rule holds
  for an earlier open only, AQs and 99 excepted too. From 40bb, a call of a squeeze with a cold caller up to the HJ still to act within 0.65bb of folding: an Inaccuracy at most.
- Not covered: stacks under 15bb facing a small open (the grid starts at 15bb).

## 7. Tournament run mode (T-7, built 2026-12-24)
Trainer → "Chơi cả giải" (third view; lib/tourneyRun.ts, components/TourneyRun.tsx, worker request `run`).
- **What the user does.** Picks a start (mid / near bubble / bubble / FT bubble / final table: the settings' stage
  presets for players left), the average stack at the start (10 / 15 / 20bb; the hero starts at the average), the blind
  speed (regular / turbo / hyper = 20 / 12 / 6 hands per level; blinds 1.000/2.000, 1.250/2.500, 1.500/3.000 …, `nextBigBlind`; fewer
  hands per level when the average stack grows, `levelHands`), the EV model and auto-fold;
  then plays hand after hand until busted or the winner. Shove / call = S / C, fold = F, next hand = Space.
- **Table and field.** The hero's table has the settings' table size; the other players left are the field (a count
  and their chips). Before each hand the table is balanced to the seat count of evenly split tables (12 left on 9-max =
  6-handed); extra villains move to the field, missing seats come from it with a stack drawn log-normally around the
  field's average (the last field player takes the field's exact chips: chips are conserved). Players busted at the
  table take the lowest places left (smaller stack after the antes lower, equal stacks share place and prize, TDA rule 22). The field loses players at 1.2 / A busts per other
  table and hand (A = average stack in bb, clamped 0.03–0.25), a Poisson draw. Satellites end when everyone left has a
  seat.
- **One hand.** A game of the multiway push/fold solver (stacks over 100bb capped for the solver only; ICM with the
  settings' payouts and the realistic field shape at the field's average), solved by the worker at the solver's default
  target with action EVs (cached; the next hand is solved while the result is read). Every card is dealt; villains act
  by their solver frequency (one uniform draw per seat, so a resolved hand is reproducible), the hero decides at his node
  (open shove, or call vs a shove), the board is dealt and evaluated, main and side pots are paid by `pots.ts`. A blind all-in on his
  post stays in the hand; more than one player can call a shove (villains behind a call: `overcallOk`, a rule of thumb: AA–QQ / AK, or any
  calling hand at a cheap price); the hero may also go all-in over a shove.
- **The hero always decides (realism review, 2026-12-25).** Every turn he has is asked, with the pot, the price and the callers so far. Not
  scored, with the reason on screen: someone else is already in outside the model's depth (inside it: next point), over 20bb or a UTG–CO open over 12bb
  effective, a call against a shove over 12bb effective from UTG–CO / 15bb from BTN–SB (`runSkip`), an SB hand whose best answer is fold (it would limp),
  nodes not reached at equilibrium. Auto-fold is a shortcut, off by default. Before, the model played 44 % of his turns, all-ins included.
- **Shove and call before the hero (realism round 4, `overcall.ts`).** The one-caller solution has no EV there. His call and fold are played
  out 12,000 times (worker request `overcall`, ~0.1–0.2 s): the shover's and first caller's hands from their solver ranges, later callers' from
  `overcallOk`, players behind him by the same rule, side pots and ICM per deal. Grades use twice the drill's limits, and under 0.3bb or two standard
  errors call and fold count as equal. When he busts together with another player he gets the place of his own stack (`bustPlaces`). Not graded, with the reason: all-in over the
  top (what earlier callers do then is a rule of thumb), and calls that leave chips worth over 25 % of the pot to bet in a side pot. Behind a blind that is all-in on its post the
  solution holds no range: `callFreq` takes an earlier seat's.
  `overcallOk` was too tight on chips alone (AA–QQ / AK): with one caller, villains now also come in with 55+, two cards from the ten up and A9s, if they would
  call the shove alone (`qa/scripts/r4-overcall.mts`); with more callers or ICM only the premium hands gain.
- **Side pots are played (B-135).** After a shove, when two players or more in the pot still have chips, the hand goes on at the table of §7.1 from the flop
  (`sideStart` in `tourneyRun.ts`, `playTable(…, from)`): the hero bets when he has chips, and watches when he is the one all-in. Ranges come from the push/fold
  answers; with somebody all-in the rule-of-thumb villains do not bluff (`dry`). The preflop answer keeps its grade, which counts a call as if the board were checked down. The
  exercise of §7.2 stays one decision.
- **Under about 6bb the one-caller solution is far too wide (B-135, `shortRanges.ts`).** The first caller ends its action, so at 3bb UTG shoves 90 % and is called with 90 %. With any
  number of callers (`qa/scripts/multicall-nash.mts`, sampled CFR, equal stacks, chipEV, 8 seats, 200M deals) UTG shoves about 30 % at 3bb and 26 % at 5bb; at 10bb the two
  agree (18 against 17). Nothing is cut where the solution itself gives a second caller less than 10 % (bubble, satellite, blind against blind); the cut is full from 35 %. Villains' ranges are cut to those widths by all-in strength; where a cut is over 5 points (`off`), the hero's own shove or call is not graded by the solution but played
  out 12,000 times against the cut ranges (`canPlayOut`, `overcall.ts`), with the wider limits of the point above. The push/fold drill, Study and the charts: §7.3.
- **Scoring.** As the push/fold drill (`scoreDecision` with the hand's ICM floor): grade, EV lost in bb and, for ICM
  hands, the $EV lost in buy-ins (share of the pool × pool). The side panel shows the drill stats, a decision table, the
  hand log, the hero's stack at every level; the end shows place, prize (buy-ins) and the EV lost, with the note that
  the result is mostly luck and the EV lost measures the play.
- **Model ('auto').** chipEV while more than 1.5 × the paid places are left, ICM from there on; or always ICM / chipEV.
  ICM hands with a big field take a few seconds each (perf: ~3–4 s in Node for 9-max with 150 paid; final table
  ~0.2 s).
- **Persistence.** The run is in localStorage (`gto.tourneyRun`) after every hand, with the seeded rng, so a reload
  continues with the same cards; not saved to the account or the drill history.
- **Approximations (shown in "Cách chấm điểm và giới hạn mô hình").** Push/fold only, also for deep stacks; villains
  play the equilibrium; one caller at most; no bounties (PKO / KO played as freezeouts of the non-bounty pool); the field
  is a count and chips; busts elsewhere follow a rate model, not simulated tables.
- **Not yet (T-7b).** Bounties (PKO heads, bounty cash), deeper stacks through the preflop solver nodes (B-45), saving
  runs to the history / account and a run report, tuning the bust-rate and blind models on real tournament data.

### 7.1 Small raises and play after the flop (R-3, built 2027-01-01)
Engine `play/tableHand.ts` (`playTable`), records `play/tableRun.ts`, screen `components/RunTable.tsx`, loaders and resume `components/runLive.ts`.
- **Which hands.** The table's second biggest stack ≥ 12.5bb (`hasRaises`): small raises and all streets. Shorter tables stay push/fold (§7). Starts: also
  "Đầu giải" (the whole field, even stacks) and averages of 30 / 40 / 60bb; deep tables lose fewer players (`bustRate`).
- **Rules** (`play/betting.ts`): any number of players, minimum raise, short all-ins (several that add up to a full raise open the betting again), streets. No strategy.
  Stacks are whole chips (1/40 of the first big blind), so nobody is left with a sliver.
- **Before the flop** (`play/tableNodes.ts`): the line of actions gives the key of the decision in the solution with the table's own stacks (PREFLOP.md §12: 0.1–10 s per
  opener). Villains first in play the shipped grid at the nearest stack, under 15bb the table's own solution. The hero's own open size (2–5bb) is solved as the
  game's open size: villains answer it, and the raise is graded by what it earns less than the usual size. Another size more than 20 % off: rule of thumb from there, no grades.
- **No solution** (a fourth player, a limp before the SB): villains play `tableRules.ts` over all 169 hands; the choice is not graded, nor are the streets after it, as the
  ranges are guesses. What will not be graded is said beside the buttons (`ungraded`, `note`).
- **Ranges.** Every seat keeps the weights of its hands through the line; the streets are solved with them. Villains under 10bb do not flat a raise (the model's
  pot values let them): that share goes all-in or folds.
- **Two players after the flop:** the streets of the bot game (`playStreets`), each solved live. A flop stops at 1 % pot or 20 s and is begun while the hero still
  decides before the flop when his call would end the betting. Grades need 1.5 % pot or 0.1bb. First to act without having raised last, the hero is asked at once, while the solve runs: that
  tree has no lead (three times slower with one), so a bet there is answered by the rule of thumb and is not graded. Villains do not lead into him.
- **Three or more, or the hero has folded:** not graded. `postRule`: a player's hand by its place in his own range (`inRange`); against a bet the
  players together fold about as often as a bluff needs to break even; the last raiser bets the flop about 2 times in 3 against one and 1 in 3 against two, the
  others check to him. The same rule takes over a street the device cannot solve.
- **The last call (R-3b, `play/callPrice.ts`).** Where a street has no grades (guessed ranges, three or more, a solve that stopped too early), a fold or call that ends the betting (river, or
  all-in, nobody left to act, no side pot) is graded by the equity the hand has and the call needs, near the money in ICM. The equity comes from the chip solution (heads-up) or from
  the ranges the rule of thumb keeps; by guessed ranges only a gap of 12 points or more is graded, never worse than a mistake, and a hand that beats half of all hands is never told that its call was wrong (how
  often players bluff into several is not known). Nothing is called right when a raise may be better. With several rivals each is as likely to take the pot. Bets and raises are not graded there.
  Check: `qa/scripts/table-price.mts`.
- **ICM:** the preflop solution takes the ICM payoffs near the money (villains' opens from 15bb up stay chipEV); since 2027-01-01 the streets of two players are solved for the prizes too (`postflop/utility.ts`, POSTFLOP.md "ICM after the flop"): villains play that solution and every choice is graded, in bb of the table's average chip and as a share of the prizes. Players out of the pot keep their stacks; prizes, not bounties.
- **Limits.** One flop bet size and one raise; villains' 3-bets and opens have one size; bounties are not counted; deep re-raises go all-in more than players do (B-49b).
- **Resume.** The hero's choices of the hand are in `gto.tourneyRunHand`; after a reload the same hand is dealt and they are played again, each only when its question is
  word for word the same.
- **Waits (R-3c).** The hero is asked as soon as it is his turn: what the solution offers (`preflopShape`) is known without solving, the solve runs while he thinks and the grade comes after. The same
  on a flop where he raised last: the villain checks, or he is first, so his options (`firstBets`) are known; the answer is played once the flop is solved. Clear folds made for him still wait for the
  solution. Once he has folded, villains with 15bb or more play the shipped grid (away from the money): nothing is solved for a hand he only watches. In our test container with 3 s of thinking: about 0 s before a
  preflop question, 0–7 s after the answer, a flop up to 20 s less the thinking. Two flop sizes do not reach a gradable precision in that time (`qa/scripts/flop-sizes.mts`: about 2 % pot).
- **Run-outs (2027-01-01, asked by the user).** When nobody can bet any more, `runOut` opens the hands, gives back what nobody called, says why there is no more betting (`runout`) and deals flop, turn and
  river 1.1 s apart (Space: at once); the push/fold hands do the same on screen (`dealOut` in TourneyRun.tsx). The hand is saved first, so a reload does not ask again. Check: `qa/scripts/run-out.cjs`.
- **Close gaps.** Where the grade forgives a loss inside the model's error the real gap is shown ("ổn, kém 0.04bb", `close`), and an option the solution lacks says so.
- **How many turns a hand has** (`qa/scripts/run-turns.mts`, 9 players, a tight-aggressive hero): about 1 hand in 8 has two turns or more at 20 and at 40bb; a flop is dealt in about half of all hands at 40bb and a quarter at 20bb.
- QA: qa/reports/realism-6/; `qa/scripts/table-sim.mts` (Node), `realism6-referee.mts` (rules), `run-table.cjs` (browser).

### 7.2 Exercise "Gặp shove và call" (R-4, built 2027-01-01)
Luyện tập → "Gặp shove và call" (`lib/overcallDrill.ts`, `components/OvercallDrill.tsx`): one decision per hand with a shove and a call before the hero. Table, stacks (10bb on
average, stage picked by the user), screen and grades are those of the run (`HandView`, `answerHand`, `overcall.ts`).
- The table is dealt again until a seat (drawn evenly) faces a shove and a call; the hero changes places with the player there. Spots `overcallSkip` refuses are not used,
  nor ranges players do not have (`realRanges`: under 2 %, a shove over 50 %, a call over 25 %, from the blinds 40 %; the run does not grade those either), nor shoves deeper than players make against anyone behind. Satellites have the middle stage only; the table needs 3 players.
- His hand: about half of the answers are a call where the table has such hands (up to 6 hands are valued), else "always fold" would score well. The screen says so.
  Folds come first from hands that would call one all-in.
- Bounties are not counted: where chips say fold and the hero covers somebody in the pot, the answer is not graded (the run does the same).
- After the answer it says his equity against everyone in and what the call needs, ICM included (`overcallEv`: `equity` is his mean share of the chips he can win; `need` is where a straight line through share and value of the call meets the fold). Without ICM `need` is the chip price.
- Graded answers go to the history of the push/fold drill (`drillSave.ts`, account or browser): a `call` decision with `spot.others`, who is in for the shove. The training
  plan has them as a leak group of their own ("Gặp shove và call", every stack together) and opens this exercise for it, at the stage that costs most. They do not count for the free push/fold steps or the level. The running score stays on the device (`gto.overcallDrill`).
  Session report: its worst hands list them, "Drill lại" leaves them out.
- A mistake makes a review card (B-130): `spot.redo` keeps the seed and stage of the table, all cards and the draws (about 200 bytes), and `redoPlan` deals the same hand
  again, or nothing when stacks, prizes, bounties or ante come out differently on the current settings. Replays do not count for the running score; then new hands follow.

### 7.3 Push/fold with few bb: any number of callers (B-136, built 2027-01-01)

- **When (`needsMany`).** `shortRanges.ts` compares the one-caller solution with width tables (1bb of antes, none; mixed by the antes in the pot): over 5 points too wide, or two callers common (35 % and
  more; 6.5 % for a call with players behind, about 16bb: they cost the caller about 1bb at 8bb; 12 % for the push/fold table), and the solution is not used. The tables were measured twice, by independent methods that agree within 2-4 points: `qa/scripts/short-balance.mts` and `qa/scripts/multicall-nash.mts` (sampled CFR, 200M deals;
  30M still read 3-6 points too wide). 3bb UTG shoves 29 %, without antes 21 %.
- **Settled ranges (`settledRows`, `manyCallers.ts`).** The opener and everybody behind him answer each other's ranges for 32 rounds of 250 deals, at this table's stacks, antes, prizes and bounties. So a PKO
  keeps its wide shoves (the chip tables would cut 79-100 % to 25 %), a 25bb stack behind a 12bb shove over short stacks calls 15 % and not 53 %, and the bubble tightens the callers. 1-2 s per opener, kept
  with the solve. `qa/scripts/settled.mts` prints one-caller, cut and settled side by side.
- **The node.** Push/fold drill, custom drills, Study and hand review (`studyReport`, `many`) deal it 12,000-24,000 times against the settled ranges: 169 hands per deal, side pots, ICM and bounties exact, who
  comes in behind a caller by `callRules.ts` (with bounties: whatever would call the shove alone). Under ICM the fold is played out too. Heads-up it gives the solver's own EVs (test). Noise about 0.05-0.1bb; closer than 0.1bb a hand counts as mixed. 1-1.5 s per node.
- **Left out:** bets on later streets for a side pot, FGS (plain ICM under this limit), settling of the seats that open after a fold.
- **Push/fold table:** settled rows too. **Charts** (equal stacks, chips) and the villains of the tournament run take the cut ranges of the tables, which are smooth. Three and more players: 1 and 1.5bb read as 2bb in the charts.
- **Tournament run:** the hero's turn before any call is played out (`overcall.ts`) against the settled ranges of that opener (`runShort`); what villains did before stays.
- **All-in over a short shove (B-137, tables under 12.5bb):** a villain who goes in with chips and players behind him goes all-in over the shove with pairs and aces (`goesOver`, measured in `qa/scripts/over-or-call.mts`:
  0.1-0.3bb better than a call on average, near nothing over 8bb; only AA clearly loses by it); behind a caller only with premium hands. Nobody else goes over after that; who is behind needs 66+, A9s+, AJo+, KQs (ICM: TT+, AK),
  a premium hand when he went over a caller, or a price of 15 % or less. The hero is asked behind it, and a second time when it comes over his call (he may raise again only after a full raise, TDA 49-A). `overcall.ts` values his first call with the better of his two later answers. Only villains of the run do this: the drill, Study and the table have calls only.
- A fold with players behind is no longer graded milder there: they were counted. Hand review grades calls of a 4bb shove with players behind for the same reason.

## 8. How push/fold drill tables are drawn (B-59, DRILL-3 2026-12-25)
Random tables of the push/fold drill (levels and Tự chọn; "Bàn của tôi" and replays keep their own tables).
- **Node type (B-87).** With open and call both on, the next spot takes the type with fewer hands so far in the run with
  probability 0.75 (50/50 when level), so the hands dealt tend to 50/50; a call spot gives more hands per solve.
  Satellite bubble spots only balance the designated node; their extra hands are the hero's other nodes, so satellites
  stay mostly calls (many satellite opens are any-two shoves with no decision, and are skipped).
- **Players left (B-88), uniform per spot.** Mid 2 × paid … 0.6 × field; bubble paid + 1 … 1.1 × paid; ITM 0.6 × paid …
  paid; final table 3 … table size (no heads-up: no ICM there); final-table bubble table + 1. Small fields with an empty
  range use the stage preset. The average stack stays the stage preset (30bb at the final table).
- **Seats.** Tables are split evenly: 9 left on 8-max is 5-handed. The satellite bubble scenario keeps full tables.
- **Stacks (B-89).** Log-normal, σ 0.7 (the spread of our own ICM field model, not calibrated on real tables; satellites
  0.6). A table that holds more than half of the players left is rescaled to sum to seats × average.
- **Cấp 1 (B-90).** Hero BTN / SB with 8–13bb, every other seat from the field. Answers 50/50: a side with fewer than 12
  classes ≥ 1bb from the line also uses its pure classes > 0.5bb from it; a spot with fewer than 3 classes on
  a side is redrawn (after two redraws, one class is enough).
- Any-two (degenerate) nodes of realistic tables are skipped.
- **All-in over a shove (R-4).** Offered (key A) when the hero has more than the bet and somebody behind him does too (`canGoOver`). The solver has one caller, so it is graded as the call: in or not; the screen says so.

## 9. Custom drills (T-9, built 2026-12-25)
Trainer → Push/fold → "Bài drill của tôi" (lib/customDrill.ts, lib/drillFilter.ts, components/CustomDrills.tsx).
- **What a drill is.** Name, note, its own tournament settings and a drill config. It plays the same for everyone and
  never changes the tab's settings, draft config or level; answers count as Tự chọn and open a session of their own.
- **Fixed spot** ("Tạo tình huống"): 2–9 seats with a stack (and bounty) each, the hero's position, folded to him or one
  shover, stage / players left / average stack, EV model. It is a table-mode config with one node (`villain`). Rules of the
  push/fold drill apply (UTG–CO opens ≤ 12bb effective, BTN / SB ≤ 15bb when the config allows it (`realShove`); a shover ≤ 20bb, where BTN / SB count by effective stack) and are
  explained in the form. A spot where one action is right with any two cards is still dealt, with a note after the answer.
  A stage with fewer players left than seats (Sit & Go bubble) removes seats; players left that do not fit the stage warn.
- **Current config** ("Lưu cấu hình hiện tại"): random tables, optionally only some hero positions (`heroPos`: tables are
  redrawn until the designated hero sits there), or "Bàn của tôi".
- **Hand filter** (`hands`, range text, frequencies ignored): only these hands are dealt; "Tay khó" is the share of close
  ones among them. It replaces the premium and RNG-mode dealing. The solution and grading do not change.
- **Storage.** Account (`custom_drills`, RLS own rows) or localStorage when signed out, moved on request; 100 drills.
- **Links.** `#bai=<base64url JSON>`: the drill is in the URL hash, so nothing is published on a server and links cannot be
  revoked. Validated on read (known fields only). Very long pasted payout tables (> 16,000 characters) cannot be shared.
- **Not yet.** Statistics per drill (answers store the drill id in `spot.drill`), preflop 15–60bb nodes, drill packs (B-78).

## 10. Training plan (T-8, built 2026-12-25)
Trainer → "Kế hoạch luyện" (lib/leaks.ts, lib/dailyPlan.ts; components/planRun.ts, TrainingPlan.tsx). It reads the
history of both drills, and of the hands against the bots for a panel of its own (below).
- **Leaks.** A group = node type × stack band (push/fold: effective stack, up to 20bb; preflop: 15–20 / 25–30 / 40–60bb), over its
  newest 100 decisions. "Drill lại" replays (a selection of mistakes) and timeouts (no decision) are left out; following the RNG roll of
  a mixed hand is no mistake. Order: EV lost per hand, one hand capped at 3bb, shrunk toward the drill's own mean with a weight of 10
  hands; for preflop times the square root of how often the node comes up (rough shares), so a common spot goes before a rare one. A
  group is listed from 8 hands and 2 mistakes on, when it loses ≥ 0.05bb per hand; under 25 hands it is marked as uncertain, and small
  slips only count from 3 on. Direction (folds too much / plays too wide / calls instead of raising / raises instead of calling / size)
  when it holds ≥ 2/3 of the EV lost.
- **Review.** A hand graded Mistake or Blunder (≥ 0.3bb) comes back after 1, 3, 7 and 21 days. A correct answer on or after
  its day moves it on, an earlier one does not count, a wrong one starts over, a small slip (< 0.3bb) brings it back the next day at the
  same step; after the last step it is learnt. The schedule is replayed from the history. Signed in it reads the newest 1,000 decisions
  and the newest 1,000 mistakes and replays per drill; signed out it only knows the 500 decisions kept in the browser.
- **Plan of the day.** Up to 12 due hands (costliest first, 4 places for those waiting longest), then 12 hands on each of the two
  biggest leaks; with fewer leaks, 15 free hands at the player's level. A hand whose payouts, bounty or ICM stage differ from the current
  settings waits until they are back, because its answer may differ. Built from the decisions before today (local calendar) and kept per
  device for the day. Progress = today's decisions: replays of the plan's cards, hands tagged `spot.drill = plan:<group>`, or any untagged
  hands (free steps).
- **Leak drills** run on their own config, so they do not move the level: the group's node type and stacks; push/fold spots are
  redrawn until the effective stack is in the group's band, at the stage where the group loses most, 60% close hands (30% at Cấp 1).
- **Hands against the bots (T-11e).** Panel "Ván đấu với bot": what the player loses against the GTO bot's strategy by street and situation, and the costliest hands, with
  "Chơi lại" on the same deal (`play/botHistory.ts`, `botHistoryRun.ts`, table `bot_decisions`, newest 5,000 kept). Only decisions the game graded are saved. They are not in the leak
  groups above: the spots and the grades differ from the drills'.
- **Real hands (T-8b).** "Soi hand" → "Đưa vào Kế hoạch luyện" keeps the scored preflop decisions of an import (`lib/realHands.ts`, `realHandsRun.ts`, table
  `hand_decisions`, latest 5,000; signed out 1,000 in the browser); nothing is kept before the player presses it, and never the file or an opponent. A
  decision imported again is replaced. Panel "Hand thật của bạn": groups as above from 5 decisions and 2 mistakes on, ordered by all the EV lost there (how often a
  spot comes up is in the hands themselves). The worst group that a drill deals takes the first leak step of the plan. Re-shoves at 10–13bb form a group no drill deals.
- **Weekly table.** Leaves out replays, timeouts and the plan's leak drills (the worst spots would read as playing worse).
- **Limits.** Groups mix difficulty levels (higher levels deal closer hands). Hands from imported histories are
  counted apart, before the flop only. The solutions behind the grades are approximations.

## Build order (mapped to the backlog)
Do now with existing data → after B-2/B-3 → after the postflop solver:
- Now: T-1 EV-loss scoring for the push/fold solver data; T-2 difficulty levels 1–2; T-3 speed/timebank; T-4 session report v1; T-5 RNG mixed-strategy mode.
- After B-2/B-3: T-6 tournament spot drills (stage/ICM/PKO), T-7 tournament run mode, T-8 leak profile + spaced repetition + daily plan, T-9 custom drills.
- After Phase 4–5: T-10 street drills, T-11 full hand vs bot, T-12 multi-table.
