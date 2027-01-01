# Code review: run hands with small raises (realism-6)

Commit 6060094, `git diff origin/main...HEAD -- src`. Code paths read; probes in Node, no browser run. Full test suite not run.

**Verdict: fix R-1 and R-2 before shipping.** R-2 breaks "never decide for the player".

## R-1, major, CONFIRMED: an own 3-bet or iso size is graded on screen but stored as not graded
`src/lib/play/tableHand.ts:279-296` (typed size, then `costOf`) and `src/lib/play/tableRun.ts:34` (`tableRecord`).
- A typed raise is added as an extra option, so `chosen` is one past the end of `score.loss`, which has only the buttons shown. `ownOpen` adds that entry for a first-in raise; no other raise gets it. `lost` is then `undefined`, and `share` is `NaN` near the money.
- Scenario: the solution 3-bets to 6bb, the hero types 6.5bb (within 20%, and the note says such a size is graded). Seed 3: the screen shows "mistake" without a loss. `tableRecord` sees `lost === undefined` and files it under the ungraded hands.
- Effect: mistakes disappear from EV loss, accuracy and $EV. Reproduced on seeds 3, 9 and 12 (`qa/scripts/reviewer6-probe.mts`).
- Fix: append the loss and frequency of the raise for the typed option, as `ownOpen` does. Test that every decision with a grade has a finite `lost` and lands in `decisions`.

## R-2, major, CONFIRMED in the engine: after a reload or "Thử lại", an old choice can be played at another question
`src/components/runLive.ts:57` (`choose`), `:16` (`isChoice`).
- Kept choices are bare option indexes and are only checked against the number of options. Flop, turn and river solves stop on time (20 / 12 / 6 s), so a second solve can have another iteration count and the villain may act differently. The old index then answers a new question, unseen.
- Probe (`qa/scripts/reviewer6-replay.mts`): the same hands solved with 10 and then 40 iterations. In 13 of the first 48 deals an old choice was played at another question or price:
  - "Check" replayed as "Fold" (seeds 16, 23, 33, 41, 42, 45, 48)
  - "Call 5.5bb" replayed as "Call 22.7bb", all-in (seed 30)
  - "Call 2.1bb" replayed as "Bet 2.1bb" (seed 3)
- 10 against 40 exaggerates the gap; how often it happens in a browser was not measured. It needs a solve that hits its time limit, which slow devices do.
- Effect: the hero can fold or go all-in without being asked, and the result is committed to the run.
- Fix: keep the question with the choice (street, options' kinds and amounts, toCall) and replay only on an exact match; otherwise ask. Keeping the villains' actions as well would bring back the same hand.

## R-3, major, dead end CONFIRMED by reading, trigger PLAUSIBLE: a flop that cannot be solved blocks the whole run
`src/lib/play/tableHand.ts:423` (`await livePhase`), `src/components/TourneyRun.tsx:190` (`playOn`).
- A failed preflop solve falls back to the rule of thumb (`orNull`). A failed flop, turn or river solve throws and ends the hand. "Thử lại" deals the same hand, replays the same choices and solves the same flop, so a repeatable failure comes back every time. The only way out is to abandon the tournament.
- Likely trigger: memory on phones. With full ranges on a rainbow board the live flop has up to 248M entries with an OOP lead (limped pots, stack 5 to 8 pots) and 153M without (`qa/scripts/reviewer6-tree.mts`). At 4 bytes each (docs/POSTFLOP.md) that is about 1 GB and 0.6 GB. Real ranges are narrower, so this is the upper bound. The cap is 251.7M, so the tree itself was never refused.
- Fix: on any error except AbortError, play the street with `manyWay`, not graded, and say why. Consider a smaller tree above an entry limit.

## R-4, minor, CONFIRMED by reading: dropped preflop solves keep running
`src/components/runLive.ts:51`: `compute` gets no `signal`; only the result is dropped.
- Scenario: the player abandons or leaves the view during a preflop solve (up to about 10 s by the docs). The worker finishes it, and the next request of a new run or another tab waits behind it. The header of `TourneyRun.tsx` says this cancels the solve.
- Fix: pass `signal`. That restarts the worker and loses its caches, so a cooperative cancel for `preflop` would be better.

## Checked, no finding
- `playHand.ts` refactor: order of random draws and cards, pot, uncalled bets, leader, skews and grading are the same for the bot game by reading; `maxRough` and `maxJam` default to the old behaviour.
- Double answers: a second `act` before the next question is ignored. Leaving the view in mid-hand keeps the hand; it is committed once. Abandoning stops it, and its late result is dropped. No unhandled rejection found in `runLive.ts` or the early flop solve.
- `wholeChips` / `finishHand`: chips move only between seats and field; the new records pass `parseRun`.
- Stacks of 0.005 to 0.3bb behind on the flop are solved without error.
- Security: no schema change; stored text is rendered by React as text; kept choices are type-checked and range-checked. `parseRun` accepts a run without `settings.open`, which then fails on every deal; only a hand-edited store gets there, since `open` is older than the run mode.

## Not checked
Browser behaviour, real phone memory, ICM hands near the money in play.
