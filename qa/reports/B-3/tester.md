# B-3 tester report: multiway Push/Fold tab

Worktree `/home/user/wt-B-3`, branch `feat/B-3-pushfold-multiway`, preview on port 4173. No changes to `src/`, nothing committed.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (existing 264 tests) | pass |
| `npm test` with the new B-3 tests (279) | 278 pass, 1 fail (T-1, real bug) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` (CI smoke) | 85/85 pass |
| `qa/scripts/b3-tester.cjs` (B-3 browser checks) | 75/75 pass |
| Uniform stacks at 20, 10 and 2bb: shove/call ranges get wider as the stack shrinks | pass (UTG 9.3 → 16.7 → 99.9%, BB call vs SB 33.8 → 56.9 → 99.9%) |
| Table size 9-max / 6-max / HU (settings) | pass (correct rows, labels and opener buttons) |
| HU through the multiway view vs the HU solver (10bb, no ante) | pass (58.7% vs 58.3%) |
| Ante none / BB / classic | pass (no ante gives the tightest ranges; classic 0.125×9 = 1.125bb dead money comes out slightly wider than 1bb BB ante, which is expected) |
| Per-seat stacks: seat mapping, moving the button, warning for stacks over 20bb, error for stacks over 100bb (Solve disabled), tiny stacks | pass |
| chipEV vs ICM (bubble): ICM call ranges tighter, exploitability shown in bb-equivalent, ICM info line | pass (BB call vs SB: 16.9% ICM vs 55.4% chipEV) |
| ICM with players left below the number of seats: error shown, Solve disabled | pass (but see T-1) |
| PKO/KO bounty checkbox (hidden for freezeout, shown as "Tính bounty KO" for KO), "+ bounty" in the summary | pass |
| Opener/caller grids: caller options limited to later seats, caller resets when the opener moves past it, table row buttons, BB call % matches the grid | pass |
| Exploitability, iteration count and time displayed | pass (see T-2) |
| Stale-result note: shown after a settings change, gone when settings return to the solved values, shown when settings change mid-solve | pass |
| Worker cache: re-solving a game solved earlier | pass (~120 ms) |
| Worker error (equity-matrix chunk blocked): error shown, button re-enabled, retry after unblocking works | pass (see T-3) |
| Mobile 390px: no page overflow, grid fits, table scrolls inside its box, buttons at least 36px tall, tap works | pass (screenshot `tester-mobile-390.png`) |
| Keyboard: slider arrow keys (0.5bb step), Enter on Solve, Space on opener buttons, EV-model select; R pressed on this tab does not change the Trainer | pass |
| HU view and multiway results kept across tab switches | pass |
| Other tabs (Trainer, Ranges, Equity, ICM) and the lazy-loaded SolverTab chunk | pass |
| `pageerror` / console errors | none (except the intentional chunk-block test) |

## Failures

### T-1 (minor): ICM with players left below the number of seats shows a second, misleading error
- Steps: Settings → 9-max, players left = 5 → Save → Push/Fold tab → set "Mô hình EV" to ICM.
- Expected: one error, "Số người còn lại (5) phải ≥ số người ở bàn (9)".
- Actual: that error plus "ICM cần bảng trả thưởng", even though the settings do have a payout table.
- Cause: `src/lib/pushfoldMulti.ts:548` skips setting `game.payouts` when players left is below the seat count, then `:564` runs `multiGameErrors(game)`, which adds the payout error at `:121`.
- Covered by the failing test `tests/b3-pushfold-multi-edge.test.ts`, "ICM with players left < seats reports only the players-left error".

### T-2 (minor, UX): the overall exploitability can be above the target while the text says the target was met
- Steps: default settings, uniform 10bb, chipEV → Solve.
- Actual summary: "Exploitability: **0.0070 bb/ván** (mục tiêu ≤ 0.002 bb mỗi vị trí mở; đã đạt)". The same happens with ICM bubble: 0.0069 vs 0.002.
- The numbers are internally consistent: the overall figure is Σ reach × per-seat value, and the target applies per opening seat (checked by a unit test). Still, putting a 0.007 figure next to "≤ 0.002 … đã đạt" reads like a contradiction.
- Suggestion: show the worst per-seat value next to the target, or say clearly that the target is per seat and the total is summed over seats. Location: `src/components/MultiPushFold.tsx:133`.

### T-3 (minor): the worker error message is raw English
- Steps: block `assets/equity-matrix-*.js` (offline or a failed chunk load) → Solve.
- Actual: `<p class="error">Failed to fetch dynamically imported module: http://localhost:4173/assets/equity-matrix-….js</p>`. It is shown without a Vietnamese prefix and with no hint to retry. The retry itself does work.
- Location: `src/components/MultiPushFold.tsx:51` (`setErr(error)`). The HU solver has the same behaviour.

### Observation for poker-critic (not filed as a bug)
With the default GG settings switched to KO (bounty share 50%, progressive 0, 500 left of 1000, average 40bb), the bounty cash is 0.5 × 40bb = 20bb per knockout (`chips in play / prize pool` = 40bb per buy-in). At 6–15bb stacks this makes nearly every covering seat shove or call close to 100%; for example, the 30bb, 12bb and 15bb seats all shove 100%. This follows the documented formula, but the bb value of a buy-in depends on how consistent the settings' average stack and players left are. Probe: `qa/scripts/b3-tester-ko-probe.mts`.

## New tests
`tests/b3-pushfold-multi-edge.test.ts` (15 tests: 14 pass, 1 fails on T-1):
- Position labels are unique and valid for n = 2..9 (including 7-max: UTG, LJ, …).
- `seatOrder` is a permutation and puts the button seat at BTN (or at SB heads-up).
- A BB shorter than 1bb posts all-in with no ante.
- Validation: 10 seats, NaN, 100.5bb, BB ante 2.5, negative classic ante, bad mode, bounty units of the wrong length.
- T-1: the ICM players-left error comes alone.
- chipEV payoffs conserve chips (per-seat stacks, classic ante); ICM steal outcomes are symmetric and conserve $.
- Monotonicity: 9-max UTG shove % and BB-vs-SB call % never widen as the stack grows (3..20bb).
- AA is always shoved and called; `call[k][j]` is empty for j ≤ k.
- Bounty units of 0 give the same result as no bounty.
- Overall exploitability = Σ reach × per-seat value, and the reach values are consistent with the shove frequencies.
- `maxIterations: 1` gives `converged = false` with valid frequencies; a huge target stops after 10 iterations.
- A 100bb stack with sub-blind stacks gives no NaN; ICM bubble + PKO from settings gives finite results.

## Scripts
- `qa/scripts/b3-tester.cjs`: B-3 browser checks; writes `qa/scripts/b3-tester-results.json` and the mobile screenshot.
- `qa/scripts/b3-tester-ko-probe.mts`: KO bounty size probe.
