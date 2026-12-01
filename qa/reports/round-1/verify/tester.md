# Tester verify pass: QA round 1 (branch `qa/round-1-fixes`)

**READY TO MERGE: YES.** Nothing blocks the merge. Typecheck, the unit tests and the build pass. The browser smoke test passed all 69 checks on both runs, and the fixer's UI script passed all 13 checks. Every tab ran with no `pageerror` or console errors. No regressions found. `src/` was not changed and nothing was committed.

Checked at HEAD `22dfea2`. Before this pass the working tree was clean.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass (exit 0) |
| `npm test` | pass: 94 tests in 4 files (75 existing + 19 new), about 7.5s |
| `npm run build` | pass. `equity-matrix-*.js` (85 KB) is a separate lazy chunk |
| `qa/scripts/smoke.cjs` (updated) | pass: 69/69, run twice |
| `qa/scripts/fixer-round1-ui.cjs` | pass: 13/13 |
| `qa/scripts/verify-round1-extra.cjs` (new) | pass: 10/10 |
| pageerror / console errors (all 3 scripts) | none |

## Round-1 fixes confirmed in the browser

| Fix | How it was checked |
|---|---|
| T-1 / R-1 / P-1: dash ranges | `A5s-A2s` import works |
| T-2 / R-7 / P-2: frequency validation | These are rejected: `AA:2`, `AA:-1`, `AA:`, `AA:abc`, `AA:1:1`, `AA:150%`. `AA:50%` is accepted as 0.5 |
| P-3: `;` separator | `QQ+; AKs` imports as 1.7% |
| T-3 / R-2: equity on the right row | An empty middle row stays blank: `[41.3%, 15.8%, 17.5%, 10.1%, , 15.3%]` |
| T-4: stale equity values | The result clears when a hand is edited, when the board is edited, and when a row is removed |
| Fewer than 2 players | Shows the error "Cần ít nhất 2 người chơi" |
| P-11: one decimal | Equity shows one decimal, e.g. `45.0% / 55.0%`; a full board gives `0.0% / 100.0%` |
| T-5 / R-4: trainer keys | Shift+R answers. Ctrl+F and Alt+R are ignored. Enter and Space advance. A second R after answering is ignored |
| T-6: keys after a checkbox click | R answers after a position checkbox is clicked |
| Position filter | With only SB enabled, 8 of 8 deals are SB |
| P-10: grading notes | Feedback shows the verdict notes ("Spot mix…", "Lỗi nhẹ…") |
| P-6: solver slider | Slider max is 20; setting 30 clamps to 20bb |
| Solver stack warning | Shown at 20bb, not shown at 10bb |
| Solver results | Solves take about 0.6–1s. Total shove/call widen as the stack shrinks: shove 40.2 < 58.3 < 89.6 and call 21.7 < 37.3 < 100 at 20 < 10 < 2 bb. At 1bb both are 100%. At 10bb: 58.3% shove / 37.3% call. AA is shoved at 20bb |
| Ranges tab | Preset % values: UTG 17.8 < HJ 21.4 < CO 28.0 < BTN 48.6 (SB 48.1). Cell paint and 50% drag paint work. Export, Clear, Import round trip is identical |
| Mobile, 375px wide | No horizontal overflow on any tab |

## Smoke script expectations updated (intended changes)

All changes are in `qa/scripts/smoke.cjs`:
- **`;` separator:** `A2s+;` was removed from the invalid-input list, and `AA:1:1` and `AA:150%` were added to it. New checks: `QQ+; AKs` is accepted, and `AA:50%` is accepted as 0.5.
- **One decimal:** a full board now expects `100.0%` instead of `100.00%`.
- **20bb slider max:** the 25bb solve is now 20bb. The monotonicity checks now compare 20 < 10 < 2. The 30bb case now asserts that the slider clamps to 20bb. New checks: the warning is shown above 15bb and not shown at 10bb.
- **Body click before shortcut keys:** after R on a focused checkbox, the script now clicks the body before pressing Space. A new check asserts that Space advances and the checkbox does not toggle.

`qa/scripts/smoke-results.json` now holds the 69/69 results from this run.

## Failures

None reproduced, so there are no T-n findings this pass.

## Minor observations (not blocking, not regressions; no failing tests added)

Reproduce with `npx vite-node qa/scripts/verify-parser-probe.mts`.
- **O-1 (minor), tiny frequencies are lost on export.** `rangeToString` serializes 0 < f < 0.005 as `AA:0.00`. When that text is imported again, the class disappears. For example, `AA:0.004` exports as `AA:0.00` and re-imports as an empty range. The UI brushes only use 0.25 steps, so users can only hit this by importing such values. Suspected location: `src/lib/hands.ts:135`. Fix options: drop classes that round to 0, or print more precision.
- **O-2 (cosmetic), non-decimal number syntax is accepted.** Frequencies such as `AA:0x1`, `AA:0b1` and `AA:1e0` are accepted because `parseFreq` uses `Number()` (`src/lib/hands.ts:67`). This does no harm.
- **O-3 (cosmetic), English error messages.** Range-parse and equity-deal errors are in English, e.g. "Cannot parse token", "Could not deal: ranges conflict…", while the rest of the UI is Vietnamese. This was already the case before this round.
- **Not typechecked:** `tsc -p .` still does not check `tests/` (already known and deferred).

## New tests and scripts

- `tests/verify-round1.test.ts` has 19 tests, all passing:
  - **Parser:** pair dash ranges (`AA-KK`); `QQ+:50%`; degenerate ranges (`AKs+`, `A5s-A5s`); input that is only separators, and mixed separators; `AA-`, `AKs-AAs` and `AKs-` are rejected; the brush frequencies (0.25/0.5/0.75/1) round-trip exactly.
  - **Evaluator:** a straight flush is chosen over a higher plain straight; the steel wheel loses to a 6-high straight flush; a straight beats trips in 7 cards; the top 5 of a 6-card run are used; kicker chop and kicker win.
  - **Equity:** a range player on a full board; frequency weighting (`AA:0.5, JJ` vs QQ gives ≈1/3); 3-way on a full board, with an outright win and a 2-way chop; a hole card on the board throws.
  - **Solver (shipped matrix):** total shove and call are monotonic over 2..20bb, including the half-bb stack 7.5; results are deterministic.
  - **Trainer:** the 0.25 boundary counts as correct/mixed; 0.1 is minor; grid corners stay in bounds; empty and full ranges have no boundary classes and still deal valid, distinct cards; severe verdicts on empty and full ranges; a checkerboard range makes all 169 classes boundary classes.
- `qa/scripts/verify-round1-extra.cjs` (browser): checks that equity results clear on edit, the error for fewer than 2 players, that trainer keys work after visiting the other tabs, and no overflow at 375px.
- `qa/scripts/verify-parser-probe.mts`: a one-off probe of parser and serializer quirks (O-1, O-2).

The preview server on port 4173 was stopped.
