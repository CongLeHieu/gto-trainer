# Reviewer: branch claude/project-thread-i4who4 against origin/main (HEAD 6141c74)

Read: the src, crates, scripts, supabase and tests diffs. The uncommitted B-129 edits in `preflop.ts` / `preflopIcm.ts` are not reviewed.
Not run: the full suite, benches, long solves, a browser. Every finding says how it was checked.

No critical finding. 2 major, 4 minor.

## R-1 (major, CONFIRMED) ICM + bounty before the flop leaves out the bounties still to be won
- Where: `src/lib/hhAnalysis.ts` `analyzeWith` (`const { bounty, ...rest } = pay.game, icm = { ...rest, … }`), and `src/components/preflopDrillRun.ts` `subgame` (`preflopIcmGame(settings, stackBb, !!uneven)` has no bounty).
- What: B-128 put those bounties in `game.bounty.later`. Both callers drop the whole `bounty` before the preflop solve, so `later` goes too. The cash bounty is then divided by a `chipValue` that also lacks it. Push/fold decisions do count `later`, so one import is scored with two different prices.
- Scenario (`qa/scripts/r10-reviewer-later.mts`; 1000 entries, PKO, 8 seats, BB 41bb against a 25bb opener): risk premium 10.3 % in the preflop solve, 7.2 % in push/fold at the bubble; 6.1 % against 4.9 % at the final table. The same head is worth 4.96bb against 3.65bb at the bubble, 1.72bb against 1.49bb at the final table. Folds to an open raise are graded too kindly, and a bounty won by calling a shove counts about a third too much at the bubble.
- The ICM page says the opposite: push/fold, Study "và các bài luyện" count the later bounties.
- Fix: solve with `bounty: { ...bounty, buyIn: 0 }`. This keeps `later` in the utility and in `chipValue`, pays no cash bounty in the solve, and `withBounty` still adds the cash once. Do it in both places; test that the push/fold and preflop chip values agree.

## R-2 (major, CONFIRMED) "Sau flop": changing the model while a flop loads or solves puts the wrong name on the solution
- Where: `src/components/PostflopTab.tsx:109` (the select stays enabled while busy and only sets `model`), `:206` (the title reads `st.model`), `src/components/postflopLookupRun.ts` `run` / `solveFlop`.
- Scenario: start an ICM bubble solve (30 to 120 s), set the select back to "Chip" or to "Bàn cuối" while waiting. The bubble solution opens under that other name. The reverse also happens: a chip solution opens titled "ICM, bubble".
- Checked: `qa/scripts/r10-reviewer-lookup.repro.ts` fails: `model` is "bubble" while the street shown is the shipped chip one.
- Fix: keep the model in `StreetAt` and read the title from it; also call `stopLookup()` on change, or disable the select while busy.

## R-3 (minor, CONFIRMED) The "chip x%" comparison beside an ICM flop disappears after the first decisions
- Where: `src/components/PostflopTab.tsx` `Decision` (`at.chips?.nodes[id]`, `reachAlong(at.chips, path)`).
- What: it looks up the ICM solve's node id in the shipped flop. Shipped files number only the flop nodes; the live solve numbers the whole tree. Only nodes 0 and 1 agree.
- Scenario (`qa/scripts/r10-reviewer-tree.mts`, BTN – BB 40bb): BB facing the 33 % bet is node 3 in the file and 16410 in the live tree, so the comparison is silently missing when facing any bet. In a limped pot it is missing from the first decision, because the live tree has no 75 % bet. No wrong number was seen, only a missing one.
- Fix: walk the chip tree by action (kind and `to`) from the root, and say so when the tree has no such action.

## R-4 (minor, CONFIRMED) Walking back to a flop solved in the browser solves it again, unasked
- Where: `PostflopTab.tsx` `Decision` effect (`at.loss` on every mount), `src/components/liveSolve.ts` `actionEv`.
- What: the worker keeps only its last solve. After a turn was dealt, going back to the flop asks for the losses, gets STALE_SOLVE, and runs the whole flop solve again (up to 90 s), even with no hand picked. That solve has the signal of a finished run, so neither "Dừng" nor leaving the view stops it. The next turn card waits behind it in the same worker, under "thường vài giây".
- Checked: `qa/scripts/r10-reviewer-back.repro.ts` with a stub worker records solve flop, solve turn, solve flop. The waiting behind it is from reading `workerClient.ts`, not timed.
- Fix: keep the losses already fetched per node in `StreetAt`; ask only once a hand is picked; give the repeat solve a signal that the next `run` / `stopLookup` aborts.

## R-5 (minor, CONFIRMED by reading) The ICM flop lookup ignores bounties without saying so
- Where: `src/lib/play/flopLookup.ts` `stageGame` (`preflopIcmGame` with uniform stacks turns the bounty off), text in `PostflopTab.tsx:115` and the line under each decision.
- Scenario: a player with a PKO in Thiết lập giải opens a flop "ICM: bubble". The page says "Theo tiền thưởng của giải" and nothing else, but the answer has neither the cash bounty nor the later ones, so it is tighter than his tournament.
- Fix: say beside the model select and under the decision that bounties are not counted when the event has them.

## R-6 (minor, CONFIRMED by reading) "Gặp shove và call" does not open where `crypto.randomUUID` is missing
- Where: `src/components/OvercallDrill.tsx:38`, `const session = crypto.randomUUID()` at module level.
- Scenario: the app opened over http on a phone in the local network (not a secure context), or in Safari 14 / Chrome 87, which the build targets. The module throws while loading and the exercise cannot open. `src/lib/uuid.ts` `newId()` exists for this case.
- Fix: `const session = newId()`.

## Checked, no finding
- **Schema.** `schema.sql` applied twice on a throwaway Postgres 16 with two users (`qa/scripts/r10-reviewer-schema.sql`). Forged `user_id` on insert and on update is refused. User 2 sees and deletes nothing of user 1. `anon` has no access. `bot_decisions` cannot be updated. Re-import replaces a row. Retention keeps 5,000 rows of `hand_decisions`; the `bot_decisions` trim was only read.
- **Postflop utility.** OOP / IP and winner / loser are the right way round, a bounty is paid only to the player who covers (run with 40bb against 15bb), and a chop is pot / 2 for both. The tie terms of the showdown sweep and the exploitability formula (best responses minus the values of the profile) were checked by algebra.
- **Tournament run.** `worthOf` takes the same chips from both stacks and leaves the other seats alone; `byLosses` uses one unit throughout.
- **Races.** In `postflopLookupRun.ts` an aborted run cannot set streets or errors, apart from R-2. `botHistoryRun` / `realHandsRun` drop answers for another user.
- **Stored data.** The readers reject malformed rows instead of throwing; old drill records have no `others` and read as before.
- **Bubble ties.** `bustFinish` keeps places in range and shares the prizes of the tied places.

The two `*.repro.ts` files fail on purpose, so they are not named `.test.ts` (`npm test` also picks up `qa/scripts/*.test.ts`). To run one, copy it to `.test.ts` in the same folder, then `npx vitest run <name>`.
