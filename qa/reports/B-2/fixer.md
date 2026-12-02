# Fixer report: round B-2 (feat/B-2-icm)

Worktree `/home/user/wt-B-2`. Nothing committed. Inputs: `tester.md`, `poker-critic.md`, `reviewer.md`, `performance.md`.

Duplicate findings were merged:
- R-1 + P-1: the field model.
- R-2 = F-3: superseded ICM requests.
- R-4 = T-1: chip-total overflow.
- F-5 + P-6: plain-list engines and the Monte Carlo sample count.

## Status

| Finding | Status | Files changed | Test |
|---|---|---|---|
| **R-1 (major)** All-or-nothing merged field understates the short stack at the bubble | fixed | `src/lib/icm.ts` | `tests/b2-fixes.test.ts` › "R-1" (reviewer case 5000/750/751: report BF 4bb vs 60bb = 2.1244 vs 2.1244 exact; every cell within 0.02; tight-budget equity within 0.5%) |
| **P-1 (major)** "Rest of field at average stack" understates short-stack pressure | fixed for small and mid fields; partial for very large bubbles (see Deferred) | `src/lib/icm.ts`, `src/components/IcmTab.tsx`, `src/styles.css` | "P-1": multi-group DP vs brute force (120 cases, 1e-12); `realisticField` shape; the critic's uneven cases 1000/101 and 200/31 within 5% $EV and 0.1 BF; the average field is lower in both cases; the over-budget fallback is labelled and conserves the pool; validation |
| **P-2 (major)** PKO bounty column ignores progressive | fixed | `src/lib/icm.ts` (`bountyValue`), `IcmTab.tsx` | "P-2": `bountyValue(2,{.5,.5})` = {cash 0.5, toHead 0.5}; KO gives all cash |
| F-1 Exact matrix took about 1 s at 256 paid | fixed | `icm.ts` (`MATRIX_WORK`, `matrixStateBudget`) | "F-1..F-5": boundary case merged, all cells within 0.02 of exact; bench 814 → 172 ms |
| F-2 Matrix re-solves identical stack sets | fixed (memo keyed by sorted explicit stacks + groups) | `icm.ts` (`run`) | Matrix with tied stacks equals independent pairwise BFs to 1e-12 |
| F-3 / R-2 Superseded requests queue up in the worker | fixed (tab side: one ICM request in flight, the latest inputs are sent when it finishes; no debounce on the first compute) | `IcmTab.tsx` | Browser: b2-tester "rapid edits" passes; UI only, no lib test |
| F-4 O(t+m) allocations per evaluation | fixed: pay and tail sized to the paid places and built once per call or report; DP level buffers reused with no per-level allocation | `icm.ts` | 1M-field test conserves the pool; `tableField`/`report` benches |
| F-5 Plain-list matrix / MC scale badly | fixed: matrix work budget also applies to plain lists (16 players merged, within 0.05 of exact); matrix and report reject more than 18 seats; MC uses partial selection of the k paid places | `icm.ts` | "plain-list matrix", "Monte Carlo" |
| P-6 MC default samples too low | fixed: default = clamp(1e6/n, 1 000, 100 000) samples; `stdErr` still returned. A bigger default was too slow for the bench budget. | `icm.ts` | "Monte Carlo: default sample count ≥ 1000, within 4 SE of exact" |
| T-1 / R-4 Chip total overflows (1e308) | fixed: every stack is rescaled by an exact power of two before solving | `icm.ts` | the tester's 2 tests in `b2-icm-edge.test.ts` now pass; plus "huge / tiny stacks with a field" |
| T-2 Denormal stack gives Infinity / NaN | fixed: q = (stack/total)·p when 1/total overflows | `icm.ts` | the tester's test now passes; plus the tiny-stack test |
| R-3 Players left not capped by field size | fixed: "Số người còn lại tối đa {fieldSize} (số entry của giải)" | `IcmTab.tsx` | b2-tester probe updated (1001 > 1000 gives the error) |
| R-5 No validation of `samples` or exact size | fixed: Vietnamese errors for invalid samples, `stateBudget` ≤ 0, `method:'exact'` above 26 players | `icm.ts` | "R-5" |
| R-6 No test of the zero-stack DP paths | fixed (test only) | — | "R-6": BF with equal stacks vs a zero-aware brute force (4 sets, all pairs); bust with a field |
| T-3 Focus lost after deleting a seat | fixed: focus moves to the × of the row that moved up (or the previous row), else to "+ Ghế" | `IcmTab.tsx` | b2-tester: focus is not BODY |
| T-4 Touch targets < 24 px | fixed: radio 24 px and × 32 px; 32 / 40 px on `pointer: coarse` | `styles.css`, `IcmTab.tsx` | b2-tester "mobile tap targets ≥ 24px" passes |
| P-3 Tooltip ignores dead money | fixed: tooltip and panel say "all-in 2 người, không tính dead money như blind/ante" | `IcmTab.tsx` | b2-tester tooltip regex |
| P-4 Huge BF printed raw | fixed: "> 100" above 100, "∞" at ≥ 1e4 or Infinity; exact value and "đã gần như chắc vé / chắc thưởng" in the tooltip | `IcmTab.tsx` | — (display only) |
| P-5 Wrong test comment | fixed: comment corrected; the misleading 0.3842/0.329/0.2868 assertion removed (the exact asserts stay) | `tests/icm.test.ts` | — |
| P-7 Wording | fixed: "số entry" in the header and notes; line "Tổng $EV … < 100% vì đã trả thưởng cho N người bị loại (Y% pool)" after ITM; M-H bias note in the assumptions | `IcmTab.tsx` | — |
| Tester note: edits lost on tab switch | fixed: form cached per settings object (module level) | `IcmTab.tsx` | b2-tester "ICM edits survive switching tabs" |
| Tester note: empty "1bb =" silently uses 1000 | fixed: the unit change is refused and the 1bb error stays visible | `IcmTab.tsx` | b2-tester probe updated |
| Ideas (bounty in bb, what-if panel, …) | deferred (not in scope) | — | — |

## How the field model works now (R-1 + P-1)

**Field groups.**
- `others` may be one group or up to `MAX_FIELD_GROUPS` = 3 groups `{count, stack}`.
- The DP is exact over (table subset) × (placed count per group, Σ < k paid). Max error against brute force is 1.4e-16.
- The work per level is bounded, and the state count is computed in closed form before running.

**"Phân bố thực tế" preset (`realisticField(count, avg)`, the UI default).**
- Shape: log-normal with CV 0.8, cut at the 30% / 75% quantiles.
- 30% short at ≈ 0.37× the average, 45% medium at ≈ 0.84×, 25% big at ≈ 2.05×.
- Stacks are rescaled so the field's chips equal count × avg exactly.
- The shape is documented in the code and in the UI's assumptions panel.
- UI options: "Đều nhau (mọi người = stack TB)", which shows a warning about the direction of its error, and "Tự nhập (tối đa 3 nhóm)", where the group counts must add up to the players not at the table.

**Over-budget fallback (`plan`).**
- The seats an evaluation needs (1 seat, a pair of seats, or an all-in pair) stay explicit.
- Field groups are kept for as long as possible. When groups must be merged, the biggest-stack groups go first, so the short group stays separate.
- Then as many other seats as fit stay explicit, farthest from the field first, so short stacks stay. The others are merged into the nearest group with chips preserved.
- The result is `method: 'merged'` plus `approx {explicitSeats, fieldGroups}`.
- The UI prints exactly what was merged, e.g. "xấp xỉ: sân gộp về 1 nhóm stack TB: stack ngắn bị đánh giá thấp".

**Budgets.**
- Equity: `DEFAULT_STATE_BUDGET` = 2^22 states in total across the merged evaluations of one call.
- Matrix: per-evaluation states = 6e7 / ((1 + t(t−1)) · t).

**Accuracy of the fallback against the exact 3-group model** (8 seats, ΔBF = worst over the checked pairs):

| Field | ΔBF | Note |
|---|---|---|
| 200/31 | 0.000 | |
| 400/61 | 0.002 | |
| 1000/101 | 0.014 | |
| 1000/130 | 0.042 | the matrix keeps only 2 groups there |

All of these are far smaller than the avg-vs-uneven gap of 0.15–0.3.

**Single-group partial merge** (the bubble cases the reviewer and the performance review flagged):

| Case | Error vs exact |
|---|---|
| Reviewer 5000/751 | ≤ 1.3e-4 |
| Boundary 256 | ≤ 1.1e-4 |
| 30k/4501 equity | < 1e-5 relative (was 8.4% for 4bb) |

## Deferred / limits
- **P-1 on very large bubbles (thousands left, thousands paid).** The exact multi-group state space (about 4.7e5 tuples × 2^t at 10k/1501) does not fit an interactive budget. Both the matrix and the equity then fall back to one average group, labelled explicitly in the status line and the matrix heading. On 10k/1501 the short stack's $EV is understated by about 7%.
  - A proper fix needs another algorithm, for example the 1-D integral form of the exponential race, where the field enters as binomial factors.
  - Mid-size fields (up to about 1,000 entries, or a few hundred left) are covered.
- The critic's Ideas are not implemented.

## Bench budget changes (`bench/budgets.json`, all with a reason)

| Budget | Change | Reason |
|---|---|---|
| `icm.report.N10.matrixBoundary256` | 1500 → **300 ms** (tightened) | measured 154–172 ms |
| `icm.report.N8.realistic.bubble101` (new) | ≤ 700 ms | new benchmark for the UI default with 3 field groups; measured 325 ms |
| `icm.report.N8.realistic.bubble1501` (new) | ≤ 1200 ms | new benchmark; measured 171 ms |
| `icm.tableField.N9.left50000` | 20 → 80 ms | intended cost of R-1: up to 5 seats stay explicit instead of 1; measured 36 ms |
| `icm.report.N9.bubble1501` | 60 → 300 ms | same reason (5–6 explicit seats in the matrix, needed for the reviewer's 2.12 vs 1.64); measured 91 ms |
| `icm.largeField.approx.N1000` | 80 → 120 ms | P-6: 1,000 instead of 401 samples; measured 56 ms |
| `bundle.IcmTab.js` | 12/5 → 19/7.5 KB | field-group UI, bounty split, notes |
| `bundle.icm.js` | 7/3 → 13/6 KB | multi-group DP, planner, quickselect; still a lazy worker chunk; first-load bundle unchanged at 59.29 KB gzip |

`bench/core.bench.ts`:
- Added the two realistic-field benchmarks.
- Fixed the stale note on the boundary bench.

## QA script updates (intended UI changes)
`qa/scripts/b2-tester.cjs`:
- sums every field-group row
- new bounty headers and values: PKO 1× = 0.25 cash + 0.25 to own head; 2.5× = 0.63 cash
- new status labels
- the field-mode select, plus the "đều nhau" warning and the custom-sum error
- R-3: 1001 > 1000 entries
- empty-1bb refusal
- focus after delete
- tab-switch persistence
- tooltip wording (P-3)
- its own 1e308 probe, which wrongly compared against 100% with 10 of 150 places left (the tester noted this). It now compares with the pre-edit Σ$EV.

`smoke.cjs` is unchanged.

## Final command results
- `npx tsc -p .`: pass
- `npm test`: **245/245** pass, 11 files. That includes the 3 tester tests that failed before (T-1 ×2, T-2) and the new `tests/b2-fixes.test.ts` (18 tests).
- `npm run build`: pass
- `node qa/scripts/smoke.cjs` (vite preview :4173): **75/75**
- `node qa/scripts/b2-tester.cjs` (:4173): **73/73**
- `BENCH_PREV=B-2 npm run bench -- B-2-fix`: **0 budget failures**. Results are in `qa/reports/B-2-fix/bench-results.json`. Highlights:
  - matrixBoundary256: 814 → 172 ms
  - app.icm.result.field100k: 821 → 108 ms
  - realistic bubble101: 325 ms

## Files
- `src/lib/icm.ts`
- `src/components/IcmTab.tsx`
- `src/styles.css`
- `tests/b2-fixes.test.ts` (new)
- `tests/icm.test.ts`
- `bench/budgets.json`
- `bench/core.bench.ts`
- `qa/scripts/b2-tester.cjs`
- `qa/reports/B-2/fixer.md`
- `qa/reports/B-2-fix/` (bench output)
