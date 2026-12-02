# Reviewer report: round B-2 (feat/B-2-icm)

Scope: `git diff origin/main...HEAD`. Covers the ICM engine (`src/lib/icm.ts`), the worker wiring and `src/components/IcmTab.tsx`.
Repro scripts (run with `npx vite-node <script>`):
- `/home/user/wt-B-2/qa/scripts/reviewer-B2-repro.ts`
- `/home/user/wt-B-2/qa/scripts/reviewer-B2-merged.ts`

## Checked and correct (no finding)
- **Exact subset DP with an aggregated field.** It matches a brute-force Malmuth–Harville run with the field expanded into explicit players. Max error was 1.1e-16 across 2–3 table players, field sizes 1–3, and more or fewer places than players.
- **Busted (0-chip) players in bubble-factor outcomes.** They take the lowest places and split them. `bubbleFactor([10,10,5,20], [.5,.3,.2], 0, 1)` gives 2.030186255619782, and brute force gives 2.030186255619781. The field version also matches.
- **Payout tables.** Tables longer than the number of players are truncated, and shorter ones are padded with zeros. The row limit `min(m+1, k)` drops only states where `d >= k`, which are unpaid.
- **Stale results in IcmTab.** A result is shown only if its `key` (stacks + others) and its `payouts` array (compared by identity) match the current inputs. The `live` flag and `clearTimeout` stop updates after unmount or after the inputs change. `payouts` keeps the same identity because the provider value is memoized. Worker errors, including a failed lazy `import('./icm')`, come back as `{error}` and show up as `calcErr`.
- **Validation.** It agrees with the settings validation: payouts must be non-increasing and sum to at most 1, and the player limit matches `MAX_FIELD_SIZE`.

---

## R-1 (major): The merged-field approximation is badly off at the bubble, and it is used for the bubble-factor matrix on common field sizes
**Where:** `src/lib/icm.ts:176-189` (`keepEquity`), `:171-174` (`fieldMode`, all-or-nothing switch), `:377` (`MATRIX_STATE_BUDGET = 1<<18`).

**What's wrong.** When `2^t × min(m+1,k)` is over the budget, all other table players are merged into the field at the average stack. The comment says this is safe because "m ≫ t … the exact stacks of the few merged table players barely matter". That is false near the bubble. There, what matters is whether the other **short** stacks at the table bust first, and averaging them away removes exactly that.

The matrix budget is 2^18. For a 9-handed table, the matrix therefore goes into merged mode as soon as more than 512 places are paid (fields of about 3,400 or more at top15). For t = 10 the threshold is 256 places. That covers most large online MTTs.

**Failure scenario (CONFIRMED, `reviewer-B2-repro.ts` §3):** 5,000-player field, top15 (750 paid), bubble (751 left), table stacks `[60,4,30,2.5,25,40,8,35,30]`, field average 30:

| BF | merged (shipped) | exact |
|---|---|---|
| 4bb vs 60bb, `bf[1][0]` | **1.638** | **2.124** |
| 30 vs 25, `bf[2][4]` | 1.233 | 1.156 |

For the 4bb stack, the equity needed to call is 62% with the merged value and 68% with the exact one. That is a large difference in a calling range. The UI adds "(xấp xỉ)" but nothing says how far off the numbers can be.

The equity engine has the same problem with the 4M budget (`reviewer-B2-merged.ts`): 30,000 field, 4,500 paid, bubble, t = 10. Short-stack $EV is understated by 8.4% (4bb), 8.1% (2.5bb) and 2.9% (8bb). The exact run for this case (4.6M states, just over the budget) took only **329 ms**.

**Fix:**
1. Merge gradually instead of all-or-nothing. Keep i (or i and j) plus as many other table players as fit in the budget: `2^(r) × rows ≤ budget`. Merge only the ones whose stack is closest to the field average, so short stacks stay explicit. With 2^18 and 750 rows that keeps 8 explicit players, which is almost exact.
2. Optionally raise `DEFAULT_STATE_BUDGET`: 4.6M states take about 0.3 s.
3. Add a regression test where table players have short stacks at the bubble (the current merged test uses benign stacks).

## R-2 (minor): Expensive worker jobs are never cancelled and queue up on the single shared worker
**Where:** `src/components/IcmTab.tsx:94-105`, `src/lib/compute.ts`.

**What's wrong.** Each debounced edit (150 ms) posts a full `icmReport`. Requests that are no longer current are ignored on arrival but still run in the worker. Measured costs:
- Exact equity plus matrix at the budget edges: t = 9 with about 450 rows takes 379 ms; t = 10 with 265 left takes **986 ms** on this machine (expect 2–4× on mobile).
- In merged mode, every `dpEquity` call also allocates and fills a `tail` array of length t + m: 100k entries × 135 calls.

**Failure scenario (PLAUSIBLE):** Typing "2650" into "Số người còn lại" at normal speed queues 3–4 jobs of about 1 s each. The final result appears after several seconds. Equity and push/fold requests from other tabs wait behind these jobs in the same worker.

**Fix:** Before computing, have the worker skip a queued `icm` request if a newer `icm` request is already pending. For example, keep the latest ICM id and check it after an `await Promise.resolve()`. Alternatively, debounce longer for large state counts. Compute `tail` only up to k.

## R-3 (minor): "Số người còn lại" is not limited by the tournament field size
**Where:** `src/components/IcmTab.tsx:55-56`.

**What's wrong.** `parseForm` allows any integer up to 100,000. Settings validation requires `playersLeft ≤ fieldSize`, but this form does not.

**Failure scenario (CONFIRMED by code):** In a 1,000-player event, the user types 5,000 players left. The payout table is padded with 4,000 unpaid places and $EV is still multiplied by a pool of 1,000 buy-ins. The result is a meaningless but valid-looking number for a game state that cannot exist.

**Fix:** Add the error `left > settings.fieldSize` → "Số người còn lại tối đa {fieldSize}". Pass `fieldSize` into `parseForm`.

## R-4 (minor): Huge stacks overflow silently and return 0 equity
**Where:** `src/lib/icm.ts:66` (validation only checks `finite && > 0`), `:118-122`, `:143`, `:384`.

**Failure scenario (CONFIRMED, `reviewer-B2-repro.ts` §6):** `icm([1e308, 1e308], [0.6, 0.4]).equity` returns `[0, 0]`. The chip sum is `Infinity`, so `inv = 0`. In the report, `chipShare` becomes `NaN`, which renders as "NaN%". The same happens in the UI if someone types 1e308 into a stack field.

**Fix:** Reject inputs where the total chips are not finite. Cheaper alternative: normalise stacks by the maximum stack before the DP (ICM does not depend on scale).

## R-5 (minor): Library-level option values are not validated
**Where:** `src/lib/icm.ts:199`, `:218`.

None of these can be reached from the UI. They are API hazards for future callers (trainer, benches).
- **`opts.method === 'exact'` with no size cap (PLAUSIBLE, exact reasoning):**
  - n = 25 allocates 2^25 × 25 bytes, about 800 MB.
  - n ≥ 31: `1 << t` is negative, so `new Float64Array` throws a RangeError, and the message is not in Vietnamese.
- **`opts.samples = NaN`:** `Math.max(200, NaN) = NaN`, so the loop runs 0 times and the equities are `NaN`, with no error raised.

**Fix:** Throw if `t > 26` in `dpEquity`, and sanitise `samples` with `Number.isFinite`.

## R-6 (minor): No regression test covers the zero-stack DP paths
**Where:** `tests/icm.test.ts`.

The brute-force oracle only uses stacks greater than 0. The busted-player branches are reached only through bubble-factor outcomes with equal stacks, and there they are checked only for sign or ordering. These branches are `stacks[i] === 0` skip, the `total <= 0` split, and the split in merged mode. They are correct today: I verified them against a brute force that handles zero stacks (R-repro §2). Add an oracle test, `bubbleFactor` with equal stacks vs brute force, so that a future refactor of the DP stays correct.
