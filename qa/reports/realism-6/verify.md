# Verification after the fixes (realism-6), 2027-01-01

Engine: 250 hands through `realism6-referee.mts` (60 loose, 60 with 6bb opens, 60 folding hero, 40 four-handed, 30 three-handed), 21 near the money with the ICM solutions,
6 with a 1.4bb seat (`realism6-verify.mts icm`). Node streets were cut to 6 iterations, so no postflop grade size from Node is used as evidence.
Screen: 20 hands decided by hand on port 4173 (30bb and 40bb mid, 20bb near bubble, 30bb final-table bubble; auto-fold on in the last three runs), 3 reloads in one run.
Other jobs were running during most of it, so waiting times are upper figures unless marked idle.

**Verdict: the blocker (R-1 / U-1) is fixed. Not ready to call "like a real table": V-1 to V-4 are P1.**

| Decision | At a real table | In the app now | Verdict |
|---|---|---|---|
| First in | fold, limp, any raise, all-in | all; what is not graded is said beside the buttons | OK; 5.1–6bb wrong (V-5) |
| Facing limp, raise, 3-bet, jam | fold, call, any legal raise, all-in | all, notes beside the buttons | OK |
| Flop, two players, out of position | check, any bet, all-in | all, asked at once | options OK; answer to the bet is too weak (V-2) |
| Turn, river, two players | all | all | OK; graded from guessed ranges after a three-way street (V-3) |
| Three or more | all | all, marked | OK; opponents too passive (V-6) |
| After a reload | the same hand | same cards; later answers can land on another question | automatic (V-1) |
| After the hero folds | others play on | they do, but half the pots are checked down | partly (V-6) |
| Auto-fold (switched on) | - | folds without saying so | misleading (V-7) |

## New findings

### V-1, P1 (automatic): after a reload in a later street the app can fold, call or go all-in for the hero
`runLive.ts` keeps the hero's answers as option numbers and replays them. A flop solve stops after 20 s (`FLOP_LIMITS.maxMs`), so its precision depends on the device's load;
with another precision an opponent can act differently, and the old number is then used on a different question (0 = Check becomes 0 = Fold).
- `npx vite-node qa/scripts/realism6-replay.mts 12 16 30` (same plan and answers, 16 against 30 iterations as a stand-in for a busy and an idle device): 3 of 10 hands differ.
  - Seed 509: first time the turn is checked through. Second time the opponent bets 8.4bb and the stored "check" **folds the hero's hand**.
  - Seed 517: a stored call of 13.7bb becomes a **call of 20.6bb all-in**.
- On the screen my three reloads (before the flop bet, during the solve, after the opponent's flop bet) came back right. Waits of 19 to 22 s show that the 20 s stop was reached there.
- Fix: store what was asked with each answer (street, option label, amount to call) and stop replaying when it does not match; better, store the opponents' actions as well.

### V-2, P1 (misleading): betting any two cards into the raiser wins money, because the rule folds too much
The hero's lead is answered by `postRule`, which ranks a hand against all 1,326 hands, not against the board and the range. Share of the raising range that folds, 30bb, 150 random flops (`realism6-lead.mts`):

| Lead | Needed to break even with nothing | UTG folds | CO folds | BTN folds |
|---|---|---|---|---|
| 10% pot | 9% | 27% | 37% | 43% |
| 33% pot | 25% | 42% | 49% | 51% |
| 66% pot | 40% | 46% | 53% | 55% |
| 100% pot | 50% | 60% | 66% | 67% |

The player is taught the opposite of the real game, and it moves his stack. "Not graded" does not say that the opponent answers badly.
Fix: rank within the villain's current range and defend about pot / (pot + bet) of it; the weights are already in `manyWay`. Or solve the lead. Until then say beside the buttons that the answer to a bet here is a rough rule.

### V-3, P1 (wrong grade, rest of R-6): turn and river are graded after a three-way street
`guessed` is set only by rule decisions before the flop (and by a lead). After a three-way flop the ranges were narrowed by the rule of thumb, but the heads-up turn or river is graded with them.
- 27 such decisions in the logs; 5 got a grade although the solves were cut short. The other 22 were ungraded for other reasons, mostly the short solves, so expect more on the screen.
- Three-handed, id 62008 (`SEATS=3 V=1 … realism6-referee.mts 30 25 62 loose`): three-way flop and turn by the rule, then river "Call 8bb **inaccuracy, −2.12bb**". Also ids 71032, 81043.
- Contradicts the start page and docs §7.1 ("ranges are guesses"). Fix: set `guessed` for everybody still in when `manyWay` has run with the hero in it.

### V-4, P1 (misleading): a 10bb open gets more action than a 7bb open, and nobody re-raises it, not even with aces
Above 6bb `preRule` takes over; once the call costs over 30% of the stack (`commits`) the range widens and every raise turns into a call (`realism6-bigopen.mts`, 30bb stacks):

| LJ opens | BTN calls | BTN raises | AA does |
|---|---|---|---|
| 7bb | 0.0% | 4.8% | raise |
| 8.9bb | 0.0% | 4.8% | raise |
| 9.1bb | **17.2%** | 0% | **call** |
| 10bb | 17.2% | 0% | call |

In dealt hands (`realism6-verify.mts sizes`, LJ, 190 deals): everybody folds to 7bb 136 times, to 10bb only 84 times. At 15bb stacks it starts at 6.1bb.
Related: id 71012, BB with 11.8bb calls 6.6bb against a 7.6bb open, then checks with 3.2bb behind. Fix: with `commits` the continuing range goes all-in and is no wider than for the smaller size.

### V-5, P2 (wrong price): opens from 5.1 to 6bb are played and graded as 5bb
`openAt` is capped at 5bb and `off` starts only above 6bb. Opponents answer 6bb exactly as 5bb (same counts in `sizes`), and the next call is graded 1bb too dear: LJ 6bb, BTN jams 18bb, call/fold is turned round
for 25 hand classes (KJo real +0.63bb, model −0.37bb; `realism6-verify.mts flip`). At 2, 3.5 and 5bb: none.
The screen says "được chấm từ 2 tới 5bb", yet KTs opened to 6bb got "Chuẩn", no loss. Fix: above 5bb no grade and the rule; then fix V-4 first, as more opens would fall under it.

### V-6, P2 (misleading, rest of R-7 / U-6 / U-9): opponents on the rule of thumb hardly bet
Folding-hero run: 24 hands had streets, **11 were checked from flop to river**. When checked to by one player the raiser bets 34% (UTG), 28% (CO), 25% (BTN) of his range; `realism-1/research.md` line 7 gives about 75% for BTN against BB at 40bb.
Screen: near bubble hand 5, LJ A8o against BB A5s checked down; 40bb hand 6, three-way checked down. Chips are right. Strong hands now do bet and raise (top 5% raise a bet 70%).
Fix: let the last raiser bet small with far more of his range, heads-up first.

### V-7, P2 (misleading): auto-fold does not say that it folded, and does not fold trash
- 40bb run, hand 1: I opened T9s to 2.5bb, CO jammed 32.1bb, and the hand was over: "Bạn (HJ) fold". No word that the app did it. `view.autoFolded` is set but no component reads it.
- The label promises "tự fold tay rác", but I was asked with 74o UTG+1 and 32o UTG, because the rule needs a 1bb loss for every other option.
- Fix: mark the hand "tự fold", and use it only for first-in and first-response trash with a lower limit, or reword the label.

### V-8, P2 (performance): long waits before a hand near the money
Node, nearly idle: 1.4 to 17.5 s for the slowest preflop solve in 8 hands at 20bb. Screen: 12.9 to 18.0 s in 5 of the 7 waits I timed, one of 15.0 s with the machine nearly idle. Out of position the flop took 19.3 and 22.0 s (U-10 stays).

### V-9, P3 (short stacks, rest of U-7)
Flat calls of a raise under 10bb are gone outside the BB in solved spots. In rule spots they remain: CO 6bb (id 71056), CO 9.7bb (71031), BTN 9.6bb (four-handed, 61002) limp behind; near bubble id 3006, BTN 6.6bb limps, then calls off.

### V-10, P3 (wording and numbers)
- After a lead and a raise, heads-up: "vòng cược này bắt đầu với ba người trở lên", which is false (40bb run, hand 4; `headsUp` hands over to `manyWay`, which passes `WAS_MANY`).
- The final pot still holds the uncalled bet when everybody folds: 37.1bb shown, 7.5bb contested (T9s hand); 15.1bb shown, 11.6bb contested (AA hand). Right at showdowns.
- On solved streets the all-in button has no "(A)", elsewhere it has one.
- Opponents bet more than can be called: id 3017, river bet 18.9bb against 3.9bb.

## Earlier findings

| Finding | State | Evidence |
|---|---|---|
| R-1 / U-1 flop checked for the hero | **fixed** | 250 hands: turns asked = actions, 14 heads-up flops with the hero first. Screen: 4 flops out of position, all asked |
| R-2 answers ignore the open size | **partly** | 2 / 3.5 / 5bb: all fold 18 / 95 / 113 of 190. Left: V-4, V-5 |
| R-3 price after own open | **fixed to 5bb** | 0 classes turned round at 2, 3.5, 5bb; 25 at 6bb (V-5) |
| R-4 opponents under 15bb only jam | **fixed** | They raise small too (4 raises, 8 all-ins first in, folding run); same solution plays and grades. From 15bb they still play the even-stack grid; not measured |
| R-5 pot and equity when covered | **fixed** | 355 prompts with a price, 0 wrong |
| R-6 not marked / guesses graded | **partly** | Notes beside the buttons in every spot seen, limped pots ungraded. Left: V-3 |
| R-7 / U-9 check-down after his fold | **partly** | Betting exists, 11 of 24 checked down (V-6) |
| R-8 SB asked against a covered BB | **fixed** | BB 0.4bb: no question; 0.7bb: call 0.2bb |
| R-9 several short all-ins | **fixed** | 2.5 / 3.5 / 4.4bb: opener may raise to 5.9bb; one short all-in does not reopen |
| U-2 very short seat stops grading | **fixed** | 6 hands with a 1.4bb seat and ICM: all graded, no failed solve |
| U-3 worse plays "tốt nhất" | **fixed** | One "tốt nhất", others with their loss or "ổn" |
| U-4 "Fold −7.95bb" | **not a bug as far as checked** | K♠6♠ on 9♠6♦2♠ is a pair and a flush draw, 74% equity against UTG's raising range (`realism6-k6.mts`); the exact figure was not solved again |
| U-5 re-raises jump to all-in | **not fixed** (documented, B-49b) | Screen: CO jams 32.1bb over 2.5bb, SB 46.5bb over 2bb. Stacks of 25bb or more against one raise, 180 hands: 9 all-ins, 8 small raises. The warning appears only in the review of the hero's own all-in option |
| U-6 passive three-way | **partly** | V-6 |
| U-7 short stacks flat | **partly** | V-9 |
| U-8 normal sizes not graded | **fixed before the flop**, note on the flop | 2.5bb open graded −0.01bb; own flop sizes still ungraded, said beside the box |
| U-10 flop waits | **not fixed** | V-8 |
| U-11 wording | **partly** | Equity hint and three-player reason fixed; "Raise 66.7bb" fixed in the code only, not seen again; final pot remains (V-10) |

## Checked and right
Chips conserved in every hand; order of action; side pots in the hands read; stacks carried to the next hand in the runs played. Tables of 3 and 4: no rule fault in 70 hands.
Own open size costs something sensible: 5bb instead of 2bb costs the raising range 0.28 to 0.32bb on average at 30bb (`realism6-opensize.mts`).
Near the money the streets are marked ungraded and the prompt says more equity is needed. One phone screenshot (390 x 844, before the flop): cards, pot and all buttons visible.

## Not checked
Quality of postflop grades at full solve time, PKO and satellites, classic antes, five-handed tables, bust places on the screen, V-3 on the screen, reload on turn and river on the screen, sources on the web (only the repository's research file).
