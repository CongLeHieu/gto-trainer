# Reviewer, realism-9 (origin/main...08653a5)

No critical finding. Two grading bugs to fix before merge (R-1, R-2), two small ones.

## R-1 (major, CONFIRMED) Near the money, a last call against guessed ranges is graded as if the range were solved
`src/lib/play/tableHand.ts:530`, `byLosses`: `sure: none !== GUESSED`. `none` is `icm ? NEAR_MONEY : guessed ? GUESSED : undefined`, so with ICM on it is never `GUESSED`, and `sure` is true although `guessed[hero]` or `guessed[villain]` is set.
The 12-point margin (`CLEAR_CALL`) and the cap at "mistake" are then skipped, and the text says "Bạn có" instead of "Theo range ước lượng bạn có". This breaks the rule in docs/TRAINER.md §7.1 and the one on labelling approximations. The branch for calls before the last one does check `guessed`.
- Case: bubble, avgBb 20, seed 5019. Hero limps UTG, CO calls, BB checks; heads-up on the turn he calls an all-in of 2.6bb. Result: `inaccuracy, 0.62bb, "Bạn có 11% equity, call cần 18% khi tính ICM"`. A 7-point gap by guessed ranges must not be graded.
- Repro: `npx vite-node qa/scripts/review9-icm.mts` (about 200 s).
- Fix: `sure: !guessed[hero] && !guessed[villain]`, with a regression test on that seed.

## R-2 (major, CONFIRMED on exact inputs; not met in a played hand) Folding the river is graded "best" when the solution says raise
`src/lib/play/tableHand.ts:629`, `byPrice`: `o.raise` is only looked at for `chosen === 'call' && diff > 0`. A fold that beats the call gets loss 0 and grade "best", even when `byLosses` has just found that both fold and call lose more than noise to a raise.
- Case: near the money, river, pot 15, call 5, solver losses fold 4 / call 6 / raise 0. `raise` is true, equity 15% against 28% needed, and the fold is graded `best` while the chip solution has it losing 4bb.
- Repro: `npx vite-node qa/scripts/review9-price.mts` (the arithmetic of `byPrice` copied, with the real `callPrice` and `potGrade`). I expect it to be rare: a bluff-raise that clearly beats folding.
- Fix: when `o.raise` and the choice is the better of fold and call, return no grade with a reason, for a fold as for a call.

## R-3 (minor, CONFIRMED on exact inputs) "Correct" shown next to a loss of up to about 2bb
`src/lib/play/tableHand.ts:632`, `byPrice`, `CLOSE_CALL`: the grade becomes `correct` but `loss` / `lost` / `share` stay. `RunTable.tsx` then prints "mất 1.97bb" beside the badge, and `tableRecord` stores that loss and names the other action as best.
- Case: ICM, all-in call of 30bb, 3.5 points under the price, swing 56bb: loss 1.97bb, grade `correct`. Same script as R-2.
- Fix: inside the band set both losses to 0, as docs/TRAINER.md says either choice is right there.

## R-4 (minor, CONFIRMED) A watched villain treats a 16bb all-in as a 60bb one
`src/lib/play/tableHand.ts:239-241`, `fromGrid`: one grid stack is chosen from the deepest opponent in the line, so a shorter all-in (15bb or more) is read as an all-in of that depth.
- Case: 6 seats, hero UTG has folded, HJ 60bb opens, CO 16bb jams, BTN 60bb to act. The grid calls 4.1% (AQs and AJs never); the table's own solution plays on with 6.3% (AQs always, AJs 79%).
- Only hands the hero has left are affected: the stacks that result, and what he sees when watching.
- Repro: `npx vite-node qa/scripts/review9-shape.mts`.
- Fix: when the last aggressor is all-in, use his stack against p's; or use the own solve when stacks in the line differ a lot.

## Checked, no finding
- Async (`qa/scripts/review9-abort.mts`, last run): 19 hands dropped at question 1–3 with solves running all ended in AbortError, with no unhandled rejection. Quick and slow answers gave the same acts, result and decisions in 9 of 9 hands. With the table's own preflop solve failing, 9 of 9 hands still finished. A longer first run (37 / 17 / 17) agreed, but my script itself raised rejections there, so only the last run counts for that point.
- `firstBets` matched the solver's options in 250 of 250 random pots, so the early flop answer is not asked twice.
- `preflopShape` on the page's thread: 1–33 ms for 6 and 9 seats. Its layout against the solution is covered by tests/table-play.test.ts.
- By reading: `callPrice` with short all-ins, returned chips, blinds and antes; NaN losses in `tableRecord` and `costOf`; replay of kept choices in `runLive.ts`; `latestSolve.ts` / `StudyTab.tsx` (B-117). The browser script for B-117 was not run.
- Security: no SQL, network, HTML-injection or secret handling in the diff; kept choices from localStorage are type-checked and must match the question and its options.
- Not run: the full test suite, typecheck and build (only tests/table-play and tests/call-price, 17 passed).
