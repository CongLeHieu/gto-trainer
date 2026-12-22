# P4-0 tester report (worktree /home/user/wt-postflop, HEAD ffecbb5)

## Summary
| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass (including the new test files) |
| `npm test` (before new tests) | pass: 89 files, 1507 tests |
| `npm run build` | pass |
| `cargo test --release` (crates/postflop) | pass: 11 passed, 1 ignored |
| `qa/scripts/smoke.cjs` on :4173 | pass: 155/155, no pageerror or console errors |
| `qa/scripts/postflop-smoke.cjs` on :4173 | pass: 150 iterations, 0.08% pot, EV 4.14 + 7.86 = pot 12 |
| New edge tests `tests/postflop-tester.test.ts` | pass: 27/27 |
| New defect tests `tests/postflop-tester-bugs.test.ts` | **fail: 3/3 (real defects, left failing on purpose)** |

The preview server was stopped afterwards.

## Failures
None of these can be reached from the UI: PostflopLab checks for exactly 5 board cards (PostflopLab.tsx:84), always builds 1326-entry ranges through `classesToCombos`, and the worker passes `step: 25`. All three are robustness gaps in the library API.

### T-1 (minor): wrong-length board gives the generic error instead of the board message
- Repro: `engine.createRiver({...cfg, board: parseCards('2c 7d 9h Ks')})` (or 6 cards).
- Expected: `Board phải có 5 lá khác nhau`. Actual: `Dữ liệu gửi cho solver bị lỗi`, because `encodeInput` spreads whatever board it gets, so every later field is read from the wrong place.
- Suspected: src/lib/postflop/postflop.ts:46 (`encodeInput` does not check `board.length === 5`). Cards -1 or 1.5 also fall into the generic Input error.

### T-2 (minor): a range array of the wrong length is silently corrupted or throws a raw RangeError
- Repro: `ranges: [new Float64Array(2000).fill(1), validIp]`. The call succeeds and OOP silently becomes "every combo" (the IP `set` overwrites the overflow). `ranges: [validOop, new Float64Array(2000)]` throws `RangeError: offset is out of bounds`, which is not a solver message. A range shorter than 1326 is zero-padded without any warning.
- Expected: reject ranges whose length is not 1326 with a clear message.
- Suspected: src/lib/postflop/postflop.ts:50-51 (`out.set(c.ranges[p], ...)` with no length check).

### T-3 (minor): `solveRiver` with `step <= 0` loops forever
- Repro: `solveRiver(engine, cfg, { step: 0, targetExploitability: -1 })`. `done` never advances and the loop only stops if `onProgress` returns false. In the test, a guard counts 50 callbacks and the result still has 0 iterations.
- Expected: clamp `step` to at least 1, or throw.
- Suspected: src/lib/postflop/postflop.ts:183-186. Related: `RiverSolve.run(-1)` reaches the `u32` `pf_run` as 4294967295 iterations, which in practice is a hang.

### Notes (observed; no failing test written)
- NaN or negative combo weights are rejected with the code-4 message "Range trống (sau khi bỏ combo trùng board)…", which is misleading. `Config::validate` returns `Ranges` for invalid weights (crates/postflop/src/game.rs:132-133). The UI cannot produce these weights.
- Rust `parse_input` (crates/postflop/src/lib.rs:32) does not reject trailing data after the two ranges. The JS side always sends the exact length.
- With pot 10 and stack 100, `maxRaises` 2, 3 and 4 give identical trees because the stack caps the sequence. This is expected; the new test uses stack 10000 to tell the caps apart.

## New tests
- `tests/postflop-tester.test.ts` (27 tests, all pass):
  - stack 0 gives a check/check/showdown tree with EV = pot x equity per hand.
  - Empty bet sizes give an all-in-only tree, the same as a pot bet that equals the stack. One-sided sizes still let IP go all-in. `allinThreshold` snaps a near-stack bet to all-in.
  - `maxRaises` 0..4 on a deep stack: node count grows strictly, the longest raise chain equals the cap, and EVs sum to the pot.
  - Child ids are in range, strategy length is hands x actions, and strategies sum to 1.
  - Weights in (0,1) are exported unchanged, weights above 1 clamp to 1, and uniform scaling gives an identical solution. A non-uniform fractional weight (QQ at 0.25) changes the OOP EV.
  - Board-blocked combos are dropped. A range fully blocked by the board, and ranges that can never coexist (same combo, or a shared card), throw the "Range trống" message.
  - `classesToCombos` clamps values and ignores negative, NaN or missing entries.
  - 13 exact error messages: pot, stack, sizes, 9 sizes, threshold, maxRaises 9 / 1.5 / -1, board 52, duplicate board card. maxRaises 8 is accepted. A failed create does not break the next solve.
  - `result()` can be called repeatedly and still works after more runs; `run(0)` gives 0 iterations. Double `dispose` is safe, and using a disposed solve throws `Solve đã bị huỷ`.
  - Decode/encode round trip: re-encoding a decoded solution in export layout decodes to an equal object. Extra or truncated data throws `Dữ liệu solver bị lệch`, and a wrong version throws `Phiên bản dữ liệu solver không khớp`.
- `tests/postflop-tester-bugs.test.ts` (3 tests, failing): T-1, T-2, T-3.
- Probe script: `qa/scripts/p4-0-tester-probe.mts` (run with `npx tsx`; it prints the tree shape and error for each edge config).

Note: `npm test` now fails until T-1..T-3 are fixed, or until the bugs file is marked `it.fails` or removed.
