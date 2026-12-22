# hh-1 poker-critic: PokerStars/GGPoker tournament HH parser

Scope: `src/lib/handHistory.ts`, `tests/hh-parser.test.ts`, `tests/fixtures/hh/*.txt` (branch claude/project-thread-3jxmc2).
Probe script: `qa/scripts/hh1-critic-probe.mts` (`npx vite-node qa/scripts/hh1-critic-probe.mts`). All numbers below come from running it.

## Verified correct (no action)
- Raise semantics: amount added is `to - committed on this street` for both PS and GG, so "raises X to Y" is read correctly (X is the raise increment over the current bet, not the chips added). SB 3-bet, BB raise over a limp and 4-bet all-in all replay to zero chip difference.
- Antes count as dead money (not part of street commitment). PS BB-ante 5-handed is detected.
- Side pots: `collected N from side pot` / `from main pot` and `Total pot 11000 Main pot 3000. Side pot 8000. | Rake 0` balance with no warnings.
- `posts small blind 600 and is all-in` parses as sb, allIn = true.
- PS split KO (`for splitting the elimination of`) and fixed KO (`wins the $5 bounty for eliminating`) parse.
- Positions: heads-up gives button = SB; a dead button (empty button seat) still labels from the BB; sitting-out players stay dealt in; moved-in "out of hand" seats are left out.
- Headers: `Match Round I, Level I`, EUR 3-part PKO, play money `100+0`, legacy `Game #`, GG `Level1(10/20)` all parse.
- Common noise lines (timed out, disconnected, sits out, mucks, partial `shows [7s]`, joins/leaves) are ignored without warnings.

## Findings

### P-1 (major): toCallBb / potBb ignore hero's stack when hero can only call all-in for less
Example (hero BB with 1000 chips, bb 200):
```
p1: raises 9800 to 10000 and is all-in
p2: folds
Hero: calls 800 and is all-in
```
Measured spot: `toCallBb: 49, potBb: 51.5, stackBb: 5`. Hero can only put in 4bb more, and only 4bb of p1's shove is live, so the decision is "call 4bb to win 5.5bb + 4bb", not "call 49 into 51.5". An EV-loss check built on these fields will price short all-in calls very wrongly (here 49/(51.5+49) = 49% needed equity, real 4/(9.5+4) = 30%).
Fix: in `heroPreflopSpots` cap at hero's remaining chips, `remaining = heroSeat.stack - heroAntes - prev`; `toCallBb = min(level - prev, remaining)/bb`; count each opponent's commitment in `potBb` as at most `heroPrev + remaining` (the effective live pot), or add a separate `livePotBb`. Add a regression test with this hand.

### P-2 (major): minOtherBb ("effective stack") uses the shortest stack at the table, including players who already folded
Example: `ps-bbante.txt` with `Seat 1: p1 (1300 in chips)`. p1 folds UTG, hero opens BTN with 18bb, blinds have 11.7bb and 33.3bb.
Measured: `minOtherBb: 1.083`. Push/fold and RFI charts are keyed on the stack that matters (min(hero, the largest or relevant stack still to act or in the pot)); 1.08bb would map this spot to a micro-stack chart. Same issue in the short-BB example: `minOtherBb: 0.6` for an opener facing a 0.6bb all-in BB.
Fix: compute effective stack against players who have not folded at the time of the decision (still to act plus those in the pot): `effBb = min(heroStack, max(stack of live opponents))`. Keep `minOtherBb` only if renamed to what it is (`shortestAtTableBb`).

### P-3 (major): heads-up BB-ante hands report `bbAnte: false` with `ante` = the whole BB ante
Example (PS, 2 players, BB-ante structure):
```
p9: posts the ante 1200
Hero: posts small blind 600
p9: posts big blind 1200
```
Measured: `ante: 1200, bbAnte: false, anteBb: 1`. Under the field's own documentation (`bbAnte` false = everyone posted `ante`), a consumer would put 2.4bb of antes in the pot instead of 1.2bb. HU final-table play with a BB ante is the norm on PS and GG. Cause: `hand.seats.length > 2` in the bbAnte test.
Fix: drop the `seats.length > 2` condition. In a HU classic-ante hand both players post an ante, so a single ante posted by the BB already identifies BB-ante. Better still, store `anteTotal` (dead money actually posted) next to the per-player ante so nothing downstream has to infer it.

### P-4 (major): BB all-in for the ante only (BB-ante) gives bbAnte false and reports a 0.67bb classic ante
Example (bb 1200, BB has 800 chips):
```
p9: posts the ante 800 and is all-in
p7: posts small blind 600
```
(no `posts big blind` line). Measured: `bbAnte: false, ante: 800, anteBb: 0.667`, so it reads as a 0.67bb-per-player classic ante. Cause: `bbPoster` is undefined when no big blind line exists. Positions are still right through the button fallback.
Fix: treat a single ante as BB-ante when its poster is the BB-position player (`handPositions(hand)` → 'BB'), not only the `bb` poster. Set `ante` to the structure's nominal BB ante (the level BB) or keep the posted value but flag it as short.

### P-5 (major, rule-dependent): when the BB is all-in for less than a big blind, toCallBb uses the short post instead of the full big blind
Example (bb 200):
```
p3: posts big blind 120 and is all-in
*** HOLE CARDS ***
Hero: calls 200
```
Measured: `toCallBb: 0.6, potBb: 1.1`, but hero's call is 200 (1bb), as the line itself shows. Tournament rules (TDA, and the site's call amount) make the full big blind the price to come in, so the next player always faces 1bb. `level` is seeded from the largest post instead of `max(bb, posts)`.
Fix: start `level` at `hand.bb` once the blinds are posted (`level = max(level, hand.bb)` after the first non-blind action is reached). Regression test with this line.

### P-6 (minor): KO line truncates eliminated names that contain " and "
Example: `Hero wins $2.50 for eliminating Tom and Jerry and their own bounty increases by $2.50 to $7.50` gives `eliminated: "Tom"`. PokerStars allows spaces in names (the fixture already has `Villain E`).
Fix: match the eliminated name against the known seat names (longest seat name that is a prefix of the tail), or anchor on ` and their own bounty` / end of line instead of the first ` and `.

### P-7 (minor): `date` keeps the local-timezone stamp, not the ET stamp PokerStars adds
Example header: `... - 2024/03/10 21:15:42 CET [2024/03/10 15:15:42 ET]` gives `date: "2024/03/10 21:15:42 CET"`. A player whose client timezone changed (travel, DST setting) gets dates in mixed zones, so sorting or sessionizing by `date` is wrong. GG dates have no zone.
Fix: prefer the bracketed `[... ET]` value when present, and keep the local stamp separately if wanted.

### P-8 (minor, check the format before fixing): rebuy and satellite lines raise "Bỏ qua dòng" warnings
Examples that warn: `p1 re-buys and receives 1500 chips for $1.00`, `p1 wins an entry to tournament #3400000000`. They don't affect chip accounting, but if rebuys show up between hands the warnings get noisy. Confirm the exact wording against a real export before adding patterns to IGNORE (or parsing them as finishes).

## Notes / not bugs
- `stackBb` is the stack before antes and blinds, which is the usual chart convention. Document this, since some push/fold charts use the stack after antes.
- `raisesBefore` counts hero's own earlier raise (fixture s[1] = 2). Fine, but a later spot matcher will probably want `heroRaisedBefore` plus the number of cold callers after the first raise (squeeze vs. facing a single raise). Right now callers after a raise are not counted at all.
- An all-in that is less than a call before any raise (`calls 150 and is all-in` facing 200) counts as a limp. For spot matching it behaves like a short shove. Low impact.

## Ideas
- Expose `livePotBb` and `effectiveBb` for every hero decision and map each spot to the push/fold or preflop-grid node (opener position, depth bucket), so EV loss can be scored with the existing solvers.
- Add a GG fixture with a BB-ante hand and a side-pot all-in, and a PS heads-up BB-ante fixture.
