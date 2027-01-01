# Final recheck of run hands with small raises (realism-6), 2027-01-01

Commit e5fa8ee. Played on port 4173; Node probes beside it, so most waiting times are upper figures.
**Verdict: no blocking finding. No wrong rule, missing option, wrong pot, false grade or hang was seen.** Two gaps stay open: waits (F-2) and villains who lead too often (F-1).

| Decision | At a real table | In the app | Verdict |
|---|---|---|---|
| First in; facing limp, raise, 3-bet, all-in | fold, call, any legal raise, all-in | all, what is not graded is said beside the buttons | OK |
| Flop, turn, river, two players | check or call, any bet or raise, all-in | all | OK |
| Three or more | the same | all, marked as not graded | OK; villains lead too often (F-1) |
| After a reload | the same question | the same question, or asked again | OK |
| Auto-fold (switched on) | - | trash folded, named in the log | OK |

## Earlier findings
| Finding | State | Evidence |
|---|---|---|
| V-1, R-2 old answer on another question | fixed | 22 reloads at a question: same each time. 9 while waiting: 5 came back to the same hand, 4 came after the hand had ended. `realism6-tamper.cjs` changes the stored question: the app asks again (2 of 2) |
| V-2 folds too much to a bet | fixed | table below |
| V-3 grades after a three-way street | fixed | all such decisions in 67 Node hands say "range ... ước lượng", none graded; same on the screen |
| V-4 more action against 10bb than 7bb | fixed | `realism6-verify.mts sizes`: all fold to 5 / 6 / 7 / 10bb in 113 / 124 / 136 / 146 of 190 deals; AA always raises or goes all-in |
| V-5 6bb played as 5bb | fixed | 6bb is answered by the rule and not graded; note says 2 to 5bb (less for short stacks) |
| V-6 checked down | fixed for the raiser | c-bets 65% heads-up, 34% three players. 8 pots with streets after the hero's fold: none checked through to the river. New side effect: F-1 |
| V-7 silent auto-fold, trash asked | fixed | log: "Tự fold 64o cho bạn: ..."; Node: 10 of 11 hands the solution always folds were folded. A close fold (raise loses under 0.2bb) is still asked, e.g. T8o LJ 25bb |
| V-8 waits | not fixed | F-2 |
| V-9 short stacks flat | fixed in rule spots | 26 tables at 14bb average (`realism6-flats.mts`): no limp and no flat of a raise under 10bb. The BB still flats in solved spots (9.5, 8.6 and about 5bb seen), which is normal for a 2bb raise |
| V-10 words and numbers | fixed | final pot without the uncalled bet, "(A)" on solved streets, right reason after a lead. Rest: F-3 |
| R-1 own 3-bet size without a loss | fixed | `realism6-fail.mts`: 13 own 3-bets graded, all with a loss |
| R-3 unsolvable flop blocks the run | fixed in the engine | the same script makes solves fail: 6 flops and 13 turns played on by the rule, chips right, no hero action unasked |
| R-4 dropped solves go on | fixed by reading | `runLive.ts` passes `signal` to `compute`; not measured |

## Villains by the rule of thumb (30bb, 100 random flops, `realism6-defend.mts`)
UTG, CO and BTN raisers and the BB caller differ by at most 2 points. Raiser's figures:

| Bet | One villain folds | Break-even for a bluff | Two villains: each folds | Both fold |
|---|---|---|---|---|
| 33% | 20% | 25% | 44% | 19% |
| 66% | 34% | 40% | 56% | 31% |
| 100% | 44% | 50% | 63% | 40% |

Betting any two cards no longer wins by itself. They raise about 6%. The fold shares are a little under break-even because draws always call up to pot size.
"Both fold" is one share squared (independent hands), an estimate.

## Open, none blocking
- **F-1, P2 (misleading): the caller leads into the raiser far too often.** With nothing to call, `postRule` treats the BB before the raiser like a player who was checked to: the BB bets 41% of his range heads-up and 20% three players.
  Players mostly check to the raiser. Seen: BB led on 2 of the 3 heads-up flops against the raiser in the auto-fold run (`realism6-final.cjs desk mid 30 8 51 fold auto`, KQs and 88 hands); Node id 94000.
  Fix: on the flop, a player who acts before the last raiser checks nearly always.
- **F-2, P2 (performance, V-8): long waits.** Flops 20.5 and 21.0 s with nothing else running; up to 28.3 s with two other browsers. Preflop 7 to 20 s in the last run alone, up to 35.7 s with other jobs; part of that is hands skipped by auto-fold.
- **F-3, P3 (wording): a villain who covers the hero goes "All-in 10.1bb" with 11.4bb behind** (`desk mid 30 5 11 reload`, hand 2, turn). The chips are right; "raise, you are all-in" would be.
- **F-4, P3 (not graded): a BB with 0.5bb left gets "Call ở đây không được chấm"** against raise and call (`phone ftBubble 30 3 67 reload`, last hand), a trivial call at 9% equity. Probable cause: the solution names it all-in.

## Played
26 hands on the screen: 30bb and 40bb mid, 20bb bubble, 30bb final-table bubble; 9 on a phone (390 wide), reloads in three runs. The choices came from a seeded script; I read every prompt, log and result.
Pots and prices were recomputed by hand where the line was unusual (two all-ins, BB with 0.5bb, side pot). Four results were missed because the reload came after the hand had ended; the next hand was dealt at once.
Node: 67 hands through `realism6-referee.mts` (seeds 91 loose, 92 with 6bb opens, 94 folding): 109 prompts with a price, 0 wrong; no hero action unasked; chips and order right.
Its one flag, no raise offered (id 91008), is right: a short all-in does not reopen the betting for a player who has acted.

## Not checked
PKO, satellites, classic antes, "Đầu giải", real phone memory, postflop grade quality, sources on the web. Whether a hand that ended just before a reload can still be read in the run's log. `table-sim.mts` was not run (the referee covers the same).
