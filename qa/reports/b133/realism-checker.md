# B-133 realism check: extra questions in "Preflop 15–60bb"

Build on port 4173, Playwright, 184 hands answered one by one, 2027-01-01. All pages: 0 console errors, no stuck loading.

| Decision | Real table | App (first and extra questions) | Verdict |
|---|---|---|---|
| Open (RFI) | fold, raise any size, all-in; SB also limp | Fold, Raise 2bb (SB: Limp, Raise 3bb), All-in | ok; one raise size (older limit) |
| Facing an open | fold, call, 3-bet, all-in | same; at 15bb SB/BB and for BB vs SB at 20bb or less: no small 3-bet | ok; one 3-bet size (older limit) |
| BB after an SB limp | check, raise, all-in | Check, Raise 3bb, All-in | ok |
| Opener facing a 3-bet (30bb) | fold, call, 4-bet small, all-in | Fold, Call, All-in; pot 12bb (SB) / 11.5bb (BB), call 6bb correct | small 4-bet missing at 30bb (older limit of the model, not from this change; I did not check for a notice beside the buttons) |
| Opener facing a shove | fold, call | Fold, Call | ok |

Numbers read on the screen and checked by hand: pots 2.5 / 3 / 4.5 / 5bb, price 0.5 / 1 / 1.5 / 2bb, equity needed 17 / 18 / 25 / 29 / 31%, BB stack 1bb lower after the ante, uneven stacks (BTN 21.5bb facing SB 37.5bb: pot 25.5bb, call 19.5bb). Seats, positions and who still acts match the prompt.

| Check | Result |
|---|---|
| Extra question: same opener and stack, another decision, new cards | yes |
| At most 2 extras, then a hand from a new solve | yes |
| Session rows, accuracy, level counter, report | every answer counted (18 answered, 18 in the report) |
| "Drill lại" 10 mistakes | 10/10 replayed in place, no extra mixed in, then the normal run |
| Stage changed after an answer | notice shown, next hand on the new stage; same for 9-max to 6-max |
| Level 2 to level 1 after an answer | next hand newly prepared |
| Leave and come back | same hand kept |
| Resteal | extras stay "facing an open", 15–25bb |
| Stack lệch | no extras (own table logic), works as before |
| chipEV | 22 hands, all under 0.3 s |

## Findings
- **R-1 minor (frequency).** Fast play at level 1 with ICM deals far fewer opens: 11 of 45 hands were RFI (24%). The level draws RFI and facing an open at equal weight (`KIND_WEIGHT` 16 and 16), and an opener has only one RFI decision, so nearly every extra is "facing an open". Smallest fix: when the sub-game's RFI is enabled and was not asked yet, deal it as the first extra (RFI would be about 1 in 3); or accept it and write it in `docs/TRAINER.md`.
- **R-2 minor (repeat).** The same decision (seat, stack, action) came twice in a row 2 times in 90 fast hands, with new cards: "UTG+1 open 40bb" (level 1, hands 28–29) and "UTG+1 open 30bb" (custom, one stack, hands 19–20). The extras never repeat (`used`), so this comes from the newly prepared hand, whose draw does not look at the hand on screen. Read from the code: it was possible before this change too. Smallest fix: skip the key on screen when drawing, if another one is alive.
- **R-3 minor (QA script).** `qa/scripts/b133-wait.cjs` stores `{ level: null }` without `v`, `auto`, `window`; `parseLevelState` rejects it, so the script measures level 1, not "Tự chọn". Fix: `{ v: 1, level: null, auto: false, window: [] }`.
- **R-4 minor (test).** `tests/b133-simd.test.ts` covers the SIMD sums only; nothing tests the extras (limit 2, settings or level change, no repeat).

No critical or major finding.

## Not checked
PKO, phone layout, RNG mode, timebank, signed-in history, settings changed during loading (only after an answer), settings off the precomputed grid. The wait after a settings change reached 14.7 s once with three browsers running at the same time; not compared with the old build.
