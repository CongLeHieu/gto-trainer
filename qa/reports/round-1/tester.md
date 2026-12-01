# Tester report — round-1 (full baseline)

Build tested: the current working tree, served by `npx vite preview --port 4173`, driven by headless Chromium (Playwright).
Scripts: `qa/scripts/smoke.cjs` (browser smoke test, results saved to `qa/scripts/smoke-results.json`), `qa/scripts/dash-range-check.mts` (parser probe), `qa/scripts/equity-remove-player.cjs` (checks player removal in the Equity tab).

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | PASS (exit 0) |
| `npm test`, existing suite (`tests/core.test.ts`, 7 tests) | PASS |
| `npm test`, with the new `tests/edge.test.ts` (55 tests) | **FAIL**: 5 fail, 50 pass. The same result on 3 runs, so the failures are deterministic real bugs (T-1, T-2). |
| `npm run build` | PASS (exit 0) |
| Browser: app loads, no `pageerror` or console errors | PASS (0 errors in the whole run) |
| Trainer: Raise/Fold buttons, feedback, session counter, no double count, Next | PASS |
| Trainer: `r` / `f` / `Space` / `Enter` keys | PASS |
| Trainer: `R` (Shift/CapsLock) | **FAIL** (T-5) |
| Trainer: keys after toggling a position checkbox | **FAIL** (T-6) |
| Trainer: position filter (SB only); deals even with no positions checked | PASS |
| Ranges: switch presets (UTG 18.2 < HJ 23.4 < CO 31.1 < BTN 48.6; SB 48.1) | PASS |
| Ranges: paint a cell by click and by drag with the 50% brush; Clear | PASS |
| Ranges: Export → Clear → Import round trip; re-export is identical | PASS |
| Ranges: invalid input shows an error (`AKx`, `ZZ`, `KAs`, `AA:abc`, `A2s+;`) | PASS |
| Ranges: out-of-range frequency (`AA:2`, `AA:-1`, `AA:`) | **FAIL** (T-2) |
| Ranges: dash ranges `A2s-A5s` | **FAIL** (T-1) |
| Equity: default inputs (45.2 / 54.8), board K72 (AA 8.7 / KK 91.3), full board (0 / 100) | PASS |
| Equity: 4 players (exact + range), at most 6 players, remove players | PASS |
| Equity: empty input in the middle of the list | **FAIL** (T-3) |
| Equity: results after removing a player | **FAIL** (T-4) |
| Equity: invalid card, invalid board, 6-card board, duplicate card within the board → error | PASS |
| Equity: same card in two hands, or a hole card on the board → error (in about 0.3–0.6 s) | PASS |
| Equity: range fully blocked (AA on an AAA board) → error; recovers after an error | PASS |
| Solver: 2bb / 10bb / 25bb solve (first solve 2.5 s including the matrix build, later ones about 0.2–0.3 s) | PASS |
| Solver: ranges widen as the stack shrinks. Push 36.0% (25bb) < 57.7% (10bb) < 89.9% (2bb); call 17.8% < 37.6% < 100% | PASS |
| Solver: 1bb and 30bb extremes; AA shoved at 25bb | PASS |
| Switching between all tabs | PASS |

## Failures

### T-1 (major): suited/offsuit dash ranges are always rejected
- **Repro:** go to the Ranges tab, type `A2s-A5s` in the Import box and click Import. Unit check: `parseRange('A2s-A5s')`. The same applies to `A5s-A2s`, `A2o-A4o`, and to range input in the Equity tab.
- **Expected:** A2s, A3s, A4s and A5s are set. The parser has a branch written for this syntax.
- **Actual:** the error `Cannot parse token: A2s-A5s`.
- **Cause:** `src/lib/hands.ts:78`. The case normalisation upper-cases the whole token, then lowercases only a trailing `S`/`O` (or `S+`/`O+`). For `A2S-A5S` the first `S` stays upper case, so the backreference `\3` in the regex at `hands.ts:97` never matches. Pair dashes (`22-55`) are unaffected.
- **Test:** `tests/edge.test.ts` › "suited/offsuit dash ranges (A5s-A2s, A2o-A4o)", currently failing.

### T-2 (minor): range frequencies are not validated (outside [0,1], or empty)
- **Repro:** in the Ranges tab, Import `AA:2`, then `AA:-1`, then `AA:`.
- **Expected:** an error, or the value clamped to [0,1].
- **Actual:** all three are accepted silently:
  - `AA:2` stores a weight of 2. The UI shows 0.9% combos (double the true 0.45%), and it exports as `AA`, so the round trip loses data.
  - `AA:-1` gives a negative combo percentage (−0.45%). `rangePercent` returns −0.452.
  - `AA:` is read as frequency 0, because `Number('')` is 0.
  - These weights also reach `calcEquity`, which uses them as sampling weights. A negative weight breaks the cumulative-weight sampling.
- **Cause:** `src/lib/hands.ts:76-77` checks only for `NaN`.
- **Tests:** `tests/edge.test.ts` › "rejects frequency > 1", "rejects negative frequency", "rejects empty frequency", "rangePercent stays within [0,100]", all currently failing.

### T-3 (major): equity results are shown next to the wrong player when an input is empty
- **Repro:** in the Equity tab, add players up to 6, leave P5 empty and set P6 = `QdQc`, then click Tính equity.
- **Expected:** P5 shows no value and P6 shows its own equity (or the empty row is reported as an error).
- **Actual:** `[41.41%, 15.80%, 17.34%, 10.13%, 15.32%, ""]`. P6's equity is shown on the empty P5 row and P6 shows nothing.
- **Cause:** `src/components/EquityTab.tsx:24` filters out empty inputs before computing, but line 39 indexes `res.equity[i]` by the original row index.

### T-4 (minor): stale equity values shift rows after a player is removed
- **Repro:** in the Equity tab, set P1 = `AsAh`, P2 = `KsKh`, add P3 = `2c7d`, then compute. This gives `[70.42%, 17.26%, 12.31%]`. Then click × on P2.
- **Expected:** the result is cleared, or recomputed.
- **Actual:** row 2, which is now `2c7d`, shows `17.26%`, the old KsKh value. Editing an input also leaves the old numbers in place.
- **Cause:** `src/components/EquityTab.tsx:38,40`. Neither the remove handler nor `onChange` resets `res`.

### T-5 (minor): Trainer shortcuts ignore upper-case `R` / `F`
- **Repro:** in the Trainer tab, press Shift+R, or press R with CapsLock on. The README advertises the keys `R`/`F` and the buttons are labelled "Raise (R)" and "Fold (F)".
- **Expected:** the hand is answered.
- **Actual:** nothing happens and the counter does not change.
- **Cause:** `src/components/TrainerTab.tsx:52-53` compare against `'r'` and `'f'` exactly.

### T-6 (minor): Trainer shortcuts stop working after a position checkbox is clicked
- **Repro:** in the Trainer tab, click the UTG checkbox, then press `r`.
- **Expected:** the hand is answered.
- **Actual:** nothing happens until the user clicks elsewhere, because focus stays on the checkbox.
- **Cause:** `src/components/TrainerTab.tsx:51` ignores every `HTMLInputElement`, including checkboxes. Only text-like inputs need to be ignored.

## Observations (not counted as failures)
- **SB EV at the solver's Nash result:** −0.044bb at 10bb, −0.225bb at 25bb, −0.263bb at 30bb, and +0.010bb at 2bb. This is relative to the stack before posting the blind. I did not verify whether these values are right; it is a question for the poker-critic.
- **Speed of the conflict error:** card conflicts are reported only after 50 × samples rejection attempts, which takes about 0.3–0.6 s. The error text is in English while the rest of the UI is in Vietnamese. It works.
- **Tests are not typechecked:** `tsconfig.json` `include` is `["src"]`, so `npx tsc -p .` does not typecheck `tests/`.
- **Supabase:** auth and persistence were not exercised (the app runs in local mode with no env vars).

## New tests added
`tests/edge.test.ts` has 48 new tests: 43 pass and 5 fail. The 5 failures are T-1 (1 test) and T-2 (4 tests).
- **cards:** parse/toString round trip for all 52 cards; lowercase, space and comma tolerance; rejects `10s`, duplicates, bad suits and odd lengths; seeded `rng` is deterministic and stays in [0,1).
- **range parser:** pair dashes in either order; `AA+`; `KTs+`, `AKo+`; suited/offsuit dashes (T-1); bare `AK`; case and whitespace tolerance; a later token overrides an earlier one; empty input; malformed tokens (`KAs`, `AKs-QJs`, `A2s-K5s`, `AK+`, `AAs`, …); frequency bounds (T-2).
- **serializer:** every preset round-trips exactly; a full range round-trips; every preset text parses.
- **grid:** layout corners (AA / AKs / AKo / 22); 1326 combos in total; `classOf` does not depend on card order.
- **evaluator:**
  - the board plays (exact ties);
  - wheel is the lowest straight and the steel wheel the lowest straight flush; no wrap-around straight;
  - kickers: the 5th kicker counts and the 6th/7th do not (high card, pair, trips);
  - two pair when three pairs are present, quads kicker taken from the board, full house with two trips;
  - flush compares all 5 cards and picks the best 5 of 6;
  - each category beats every lower category.
- **equity:**
  - a full board gives a deterministic result; 2-way and 3-way exact chops;
  - multiway equities sum to 1;
  - card removal: an AA range vs AsAh gives about 50%;
  - symmetric ranges give about 50%;
  - dead cards are respected; conflicting cards or an empty range throw;
  - the same seed gives the same result.
- **push/fold:**
  - the matrix is consistent: eq[i][j] + eq[j][i] = 1, `w` is symmetric, and the exact blocking counts are AA-AA 6, AKs-AKs 12, AA-KK 36, AA-AKo 36;
  - push% and call% shrink (weakly) at each step over the stacks 2, 4, 6, 8, 10, 13, 16, 20, 25, 30bb;
  - frequencies stay in [0,1], AA/KK are always in, and SB EV stays in [−0.5, 1];
  - at 1bb SB shoves everything.
