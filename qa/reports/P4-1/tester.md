# QA P4-1 — tester

Branch `claude/project-thread-9m4efc` (HEAD 36cc372). Diff checked: `git diff origin/main...HEAD`. Preview on port 4173, stopped when done.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` (with the new test file) | pass |
| `npm test` | pass (104 files, 1653 tests, before the new file was added) |
| `npm run build` | pass |
| `cargo test --release` (crates/postflop) | pass (17 passed, 2 ignored) |
| Committed `solver.wasm` is fresh (rebuilt into a temp target dir, `cmp`) | pass (identical bytes) |
| `qa/scripts/smoke.cjs` | pass (163/163) |
| `qa/scripts/postflop-smoke.cjs` | pass (turn 100 it / 1.5 s / 0.22% pot; river 150 it / 17 ms / 0.07% pot) |
| Invalid boards (3 cards, 6 cards, the same card twice, `Xx`) | pass: error shown, no result |
| Paired / monotone / trips / straight-heavy turns solve; 48 rivers; river node opens | pass |
| Turn all-in called shows "all-in, chia nốt river" and no picker | pass |
| Turn bet-call opens the river picker | pass |
| Breadcrumbs: River crumb, crumb back to the picker (4-card board), Gốc | pass |
| Stack 0 on the turn | **fail (T-2)**: wrong label; also shows "-0.00% pot" (T-4) |
| Re-solve while a river is open; picking a river during the solve | **fail (T-1)**: the old error stays on the new result |
| Aborting a solve, or a re-solve that fails, then opening a river of the result still on screen | works as coded, but the UX is poor (T-3) |
| pageerror / console errors (probe and smokes) | none |
| New unit tests `tests/p4-1-tester.test.ts` | pass (14 tests) |

## Failures

### T-1 (minor) The river-loading error stays on screen after a re-solve, so a new, working result says it is gone
Steps (scripted in `qa/scripts/p4-1-tester-probe.cjs`, section "re-solve while river open"):
1. `/?lab=postflop` (sample turn spot), click Giải, then OOP Check › IP Check › River A♥.
2. Change the stack to 31 and click Giải. While "Đang giải…" shows, click the "IP Check" crumb and pick a river that has not been loaded yet (e.g. River 2♥). The river buttons stay enabled during the solve.
3. Wait for the solve to finish.

Expected: the new result appears at Gốc with no error (or the river click is blocked while solving).
Actual: the new result appears at Gốc, but under the breadcrumbs it still says **"Lời giải này không còn trong bộ nhớ: hãy bấm Giải lại"**. The street request sits in the worker's queue behind the solve, then fails the token check against the new solve. The error also survives later solves that succeed: in the probe, an error from the abort case (T-3) was still on screen after two more successful solves.
Cause: `Result` (src/components/PostflopLab.tsx:197-203) keeps `error` (and `selected`, `loading`) in local state and is not remounted when `sol.token` changes (`<Result … />` at :191 has no `key`). `enterRiver` (:219-234) also uses the `sol`/`path` it captured when it started. Possible fixes: `key={sol.token}` on `<Result>`; disable the river picker while `busy`; or ignore a street reply when the token is no longer the current one.

### T-2 (minor) Stack 0: IP's check-behind on the turn is labelled "all-in, chia nốt river"
Steps: `/?lab=postflop`, set Stack hiệu dụng = `0`, click Giải, click OOP "Check".
Expected: IP's Check is either a button into the river picker (the river is still dealt) or a terminal with a neutral label (e.g. "chia nốt river"). Nobody is all-in.
Actual: `Check 100% · all-in, chia nốt river` (a span, not a button). With stack 0 the solver deals the chance node straight to showdowns, and `playable` / the `end` label (PostflopLab.tsx:267-270 and :315) treat every chance node whose children are showdowns as a called all-in. Stack 0 passes the form check (`positive(form.stack, 'Stack', -1e-9)`, :110). The same thing can happen whenever the stacks behind reach 0 without an all-in action.

### T-3 (minor, UX) After an abort or a failed re-solve, the result on screen still looks usable, but none of its unloaded rivers open
Steps:
- A: solve the sample turn spot. Set the bet sizes to `33, 75, 125` for both players and raises to `3`, click Giải, then click Dừng after about 1 s. Go OOP Check › IP Check › River 3♣.
- B: solve the sample turn spot. Empty "Range IP", click Giải (error "Range trống…"). Go Check › Check › River 4♣.

Expected: either the old result stays usable, or the page says it can no longer be explored (or hides it).
Actual: in both cases the old result stays on screen with no warning. Every river that was not loaded before fails with "Lời giải này không còn trong bộ nhớ: hãy bấm Giải lại". Rivers that were already loaded still open.
Cause: abort terminates the worker (workerClient), which loses `current`. The worker disposes `current` before `eng.create()` checks the new config (src/lib/postflop/postflopWorker.ts:32-35), so a config the engine rejects also kills the old solve. The message is honest, so this is low severity. Possible fixes: dispose the old solve only after `create()` succeeds (this costs peak memory), or mark the old result as stale in the UI.

### T-4 (cosmetic) Stack 0 shows "độ lệch khỏi cân bằng (exploitability) -0.00% pot"
Steps: Stack = 0, Giải. The value is about −1e-12 (|x| < 1e-9 per the new unit test), printed with `toFixed(2)` (PostflopLab.tsx:240). Possible fix: clamp at 0 for display, e.g. `Math.max(0, x)`.

## Not broken (checked)
- Card removal on paired, monotone, trips (`As Ad Ah 2c`) and connected (`9h 8d 7c 6s`) turns: the solver's check-down EV equals a brute-force `evaluator.ts` sum over all 44 rivers per pair, to 1e-9.
- Every chance node has 48 distinct cards, none on the board. A chance node never mixes showdown and decision children. A called turn all-in has x = [stack, stack] and 48 showdown children.
- `street(0)` returns only turn nodes. A river street returns exactly the decision nodes reachable from its root, and every hand's strategy row sums to 1. `withStreet` leaves the other rivers unloaded and ignores ids that are not decision nodes. `street()` on a chance or showdown id is empty; out of range it throws; after `dispose()` it throws.
- Boards with 3 cards, 6 cards, a repeated card or card 52 are refused with the board message (encoder or engine).

## New tests and scripts
- `tests/p4-1-tester.test.ts` (14 tests, all pass):
  - check-down EV against a brute-force `evaluator.ts` on paired, monotone, trips and straight-board turns
  - shape of the 48-card chance nodes
  - turn all-in chance → showdowns, and stack 0 (only Check, showdowns under the chance node, exploitability ≈ 0, EV = equity)
  - per-street export: turn-only `street(0)`, exact river street node set, strategy rows sum to 1, chance/showdown/out-of-range/disposed roots
  - `withStreet` with ids that are not decision nodes
  - invalid 4-card boards (3, 6, duplicate, card 52)
- `qa/scripts/p4-1-tester-probe.cjs`: browser probe for every edge case above. `node qa/scripts/p4-1-tester-probe.cjs http://localhost:4173/`. Its "INFO" lines record behaviour that was not asserted, and the T-1 and T-3 output comes from them.
- `qa/scripts/p4-1-stack0-probe.cjs`: renders stack 0 and 0.5 (T-2, T-4).
