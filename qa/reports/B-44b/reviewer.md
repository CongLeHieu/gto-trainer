# B-44b code review (reviewer)

Scope: `git diff origin/main...HEAD -- . ':!public/preflop'` at 875aaaa (branch claude/project-thread-plq5ll).
Design reference: docs/PREFLOP.md §9.5.

## Verified OK (no finding)

- **The chipEV refactor gives the same results as before.** `qa/scripts/b44b-chipev-equiv.ts` solves 9 sub-games (6-max 20bb, 9-max 40bb, 8-max 60bb with classic ante; openers 0 / n-3 / n-2) with the origin/main solver (exported to /tmp/oldsrc) and the new one. Iterations and exploitability are identical in every case. The largest frequency difference is 2.6e-6 (9-max 40bb UTG); all the others are ≤ 6e-11. The largest EV difference is 1.8e-5 bb. This is floating-point summation order only, which explains the regenerated grid bytes.
- **The non-linear (ICM) path is exact.** `qa/scripts/b44b-wta-exact.ts` runs the non-linear path with winner-take-all payoffs (ICM is then exactly chipEV) and a fixed 200 iterations. It matches chipEV to 2e-11 in frequencies and 6e-11 bb in EVs, including 60bb (live 4-bet to size, `mix` lotteries) and 9-max. The fold-value chain returns exactly the folded stack. So the lottery coefficients, the mass passes (`raiseMasses`), the backward continuations, `seatValues` and the opener / responder evaluation are algebraically consistent.
- **chipEV solve speed is about the same as before.** `qa/scripts/b44b-chipev-perf.ts` (300 iterations, interleaved, median): 9-max 40bb UTG old 1028 ms / new 798 ms; 8-max 60bb old 987 / new 1136. The noise is ±15%, so there is no confirmed regression.
- **Cache keys are complete.** The service ICM key hashes stacks, ante, mode, payouts, field and bounty, which is every field of `MultiGame` that `utilities` reads. The UI key hashes the whole MultiGame. ICM keys carry `|icm:` and cannot collide with canonical chipEV keys.
- **gameUtility is safe and the refactor is unchanged.** `utilities` returns a fresh Float64Array, so the in-place `/= chipValue` in `gameUtility` does not corrupt the ICM cache. `tableChipValue` is a verbatim extraction.
- **Worker message shape:** `icm?: MultiGame` is structured-clonable. `handle` routes on it correctly.
- **The Study shows the right model for a stale result.** The title model comes from `res.icm` (the shown result), not from the store's `model`. The stale banner and `cmp` are computed from the same `solved` object.
- **Bundle:** the main-thread PreflopStudy chunk now pulls a 5.4 kB `pushfoldMulti` chunk. That is negligible.
- **Checks:** `tests/b44b-icm.test.ts` passes (9/9) and `npx tsc -p .` is clean.

## Findings

### R-1 (minor, honesty / robustness): the ICM answer never says when the field was merged
- Files: src/lib/preflopService.ts:214, src/components/PreflopStudy.tsx (no reader of `res.icm.approx`), src/lib/preflopService.ts:187.
- What's wrong: `getIcm` stores `icm.approx` (some ICM evaluation merged table players into the field), but the Preflop Study never shows it. Push/fold Study does show it: MultiPushFold.tsx:173 and StudyTab.tsx:303 display the "Field đã đơn giản hoá … xấp xỉ" note.
- Failure scenario: with the default 9-max settings at mid stage (500 left), `preflopIcmPayoff(...).approx()` is `true` (`qa/scripts/b44b-icm-approx.ts`: `mid 9-max: approx true`). That is the exact spot the smoke test opens, so the user gets an approximate ICM answer with no label. CLAUDE.md asks for approximations to be labelled.
- Second issue: `payoff` is shared through the `payoffs` LRU by ICM game, so `approx()` is sticky. Once one opener's evaluations merged, every later opener's answer for that table reports `approx: true` even if its own evaluations did not.
- Fix:
  - Render the same note as push/fold when `res.icm?.approx` is set (footer or the comparison line).
  - Capture approx per request. For example, read `ctx.approx` before and after, or reset a per-request flag, or make it per-payoff-instance. Alternatively, document that it means "this table's evaluations".
- Status: CONFIRMED (flag is true on default settings; no UI reader, verified with grep).

### R-2 (minor, UI state): model radio stays on "icm" while ICM is disabled; an ICM solve restarts without the user choosing it
- Files: src/components/PreflopStudy.tsx:96, :223-228, :211.
- What's wrong: when ICM is unavailable (off-grid stack, or no-payout settings), `icmShown` is false, so the chipEV radio renders checked while the store still holds `model: 'icm'`. Clicking the already-checked chipEV radio does not fire `onChange` (browsers emit no change event for a checked radio), so the user cannot set chipEV.
- Failure scenario:
  1. The user picks ICM at 25bb.
  2. They go to an off-grid stack (27bb via "Stack khác"). ICM is disabled and chipEV is shown checked.
  3. They click chipEV, which is a no-op.
  4. They go back to 25bb. The store's `model` is still `'icm'`, so a multi-second ICM solve auto-starts even though the user last "chose" chipEV.
- Related: in a late stage with ICM disabled, `Notices` still says "chọn Mô hình ICM bên dưới để tính ICM" while that radio is disabled.
- Fix:
  - Use `onClick` (or `onChange` plus `onClick`) on the chipEV radio so it always writes `model: 'chipEV'`, or reset `model` to chipEV when the user picks while `off` is set.
  - Make the Notices hint conditional on `!icmOff`.
- Status: CONFIRMED by reasoning: controlled radio semantics; the component reads `model` from the store when `icmOff` clears.

### R-3 (minor, perf): the fold-value chain is recomputed on every ICM request, including for the same table
- Files: src/lib/preflopService.ts:208-211, src/lib/preflopIcm.ts (`preflopFoldValue`).
- What's wrong: each request rebuilds openers n-2 … k+1 as full sub-games (share tables, ICM lotteries, `evaluate('avg')`) to get `seatValues`. The chain for opener k+1 is a suffix of the chain for k, but nothing is cached.
- Measured: `qa/scripts/b44b-icm-unused-lotteries.ts`, 9-max bubble 30bb UTG. Chain 2.1 s, solve 1.1 s. Only 29 distinct ICM evaluations, so most of the chain is sub-game construction and evaluation.
- Failure scenario: a user walking UTG → UTG+1 → … on one table pays the chain cost again on every step.
- Fix: in the service, cache `seatValues` by `(preflopKey(game, j), icmKey)` (n floats each, tiny) and start `preflopFoldValue` from the deepest cached j. Alternatively return the whole chain array and cache it per `(game, icmKey)`.
- Status: CONFIRMED (code path; timing measured).

### R-4 (minor, robustness): if the grid fails to load, an ICM request silently runs several chipEV solves with no progress
- Files: src/lib/preflopService.ts:205-208.
- What's wrong: `getIcm` calls `get(game, k)` and `get(game, j)` for every later opener without `onProgress`. When the grid file cannot be fetched (offline, timeout, stale file), each `get` falls back to an on-demand chipEV solve.
- Failure scenario: 9-max UTG means 8 solves, about 0.3–1.2 s each at 40bb, so roughly 4–8 s before the ICM solve starts. All that time the UI shows "Đang giải ICM… (tính giá trị fold theo ICM)" with no counter. Huỷ then kills the worker (non-coop kind) and all its caches.
- Fix: pass a staged progress callback through (for example `[j, n-2]` during the chain), or refuse ICM when `fromGrid` fell back (`gridNote`) and say why. The Study already restricts ICM to grid stacks for exactly this cost reason.
- Status: PLAUSIBLE (code reading; not reproduced with a failing fetch).

### R-5 (minor, test strength): the WTA exactness test tolerance (0.002) hides real non-linear-path bugs
- Files: tests/b44b-icm.test.ts:77.
- What's wrong: winner-take-all ICM is exactly chipEV, and with a fixed iteration count the non-linear path reproduces chipEV to about 1e-11 (`qa/scripts/b44b-wta-exact.ts`). The test instead lets each path converge to its own stopping point and compares frequencies at 0.002. A wrong sign or a missing term in a rarely-reached branch (vs 4-bet to size, the `mix` lotteries, continuations) would pass. The test also uses 20bb, where the 4-bet-to-size branch and stack-off mixing are mostly off.
- Fix: run both with `{ target: 0, maxIterations: 200 }` and assert `maxDiff < 1e-8`, including EVs. Add a 60bb case (6-max, opener 2) so `fbp.mix` and `vs4betRaise` / `vs5bet` are exercised. Extend `maxDiff` to all node keys.
- Status: CONFIRMED (the strict variant passes today at ≤ 6e-11).

### R-6 (minor, approximation not documented): a responder's ICM fold value ignores his own cards' effect on later responders
- Files: src/lib/preflop.ts:894-908 (`continuations`), :1097 (`FR += w·r·cr0[h]`).
- What's wrong: `contJ` / `contR` depend only on the opener's class h. Later responders' continue probabilities are `mass[d][h] / W(h)`, so responder c's own hand x is not removed from their ranges. In chipEV this does not matter, because the fold value is constant. Under ICM it is a further approximation of the responder's fold EV.
- PREFLOP.md §9.5 says the opener and his responders "are ICM-optimal" and lists only the later-opener chipEV strategies as the approximation.
- Failure scenario: small bias in the fold value of BB-class hands that block calling ranges (for example A-x vs later callers). The size is unmeasured.
- Fix: document it in §9.5 and in "Vì sao xấp xỉ?". The opener-side reach `RJ` / `RR` already uses the same independence approximation, so the doc can say "as the reach". An exact version would need per-(h, x) continuations, roughly N times the work, so documenting is the proportionate fix.
- Status: PLAUSIBLE (impact not quantified; the behaviour is confirmed by code reading).

### R-7 (minor, perf): unused 3-bet / 4-bet-pot lotteries cost ICM evaluations
- Files: src/lib/preflop.ts:727.
- What's wrong: `tbp` and `fbp` lotteries are always built, and `srp` even when `allowRaise` is false. Each one makes two `U()` calls. Under ICM a new stack multiset costs about 23 ms (PREFLOP.md §9.5 figure). When `fourBet` is null (every stack ≤ ~40bb) `fbp` is never read, and its stacks (`live − y4` with y4 > E) are new multisets nobody else uses.
- Measured with `qa/scripts/b44b-icm-unused-lotteries.ts` (current vs a copy that skips them; strategies identical):

  | Spot | util calls | distinct multisets | solve time |
  |---|---|---|---|
  | 9-max 20bb, opener 6 | 39 → 27 | 24 → 20 | 1101 → 855 ms |
  | 9-max 30bb, UTG | 441 → 369 | 29 → 27 | (chain ~0.1–0.5 s faster, noisy) |

- Fix: `tbp: tb !== null ? lottery(x3, true) : EMPTY_LOTTERY`, `fbp: fb !== null ? lottery(y4, true) : EMPTY_LOTTERY`, `srp: allowRaise ? … : EMPTY_LOTTERY`, with one shared zero Lottery. Readers are already guarded by `threeBet` / `fourBet` / `allowRaise`.
- Status: CONFIRMED (measured).

## Scripts (all under qa/scripts/, read-only w.r.t. src/)
- `b44b-chipev-equiv.ts`: old vs new chipEV solver outputs (needs `git archive origin/main src | tar -x -C /tmp/oldsrc`).
- `b44b-chipev-perf.ts`: old vs new chipEV timing.
- `b44b-wta-exact.ts`: non-linear path vs chipEV under winner-take-all.
- `b44b-icm-approx.ts`: `approx` flag of the preflop ICM payoff on common settings.
- `b44b-icm-unused-lotteries.ts`: ICM request cost with and without the unused lotteries (patched copy in /tmp/patchsrc).

Run with `npx vite-node qa/scripts/<name>.ts [args]`.
