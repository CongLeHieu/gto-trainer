# B-44b performance review (preflop ICM on demand, generalized payoffs)

Checkout `/home/user/gto-trainer` @ 875aaaa (branch claude/project-thread-plq5ll), compared with origin/main (`/tmp/wt-main`,
copied to `/tmp/b44b-perf/main-src` for builds / benches so the worktree stayed untouched). QA container, 4 vCPU, Node 22.
Host was shared with other QA agents (load average 5.3 during the full `npm run bench`), so every branch-vs-main timing
claim below comes from **interleaved A/B runs, min of runs**, not from the full-bench deltas.

No `src/` file was changed: CLAUDE.md limits read-only QA agents to `qa/` and `bench/`, so the one optimization that is
ready (F-3) is delivered as a proven patch for the fixer: `qa/reports/B-44b/perf/lazy-terminals.patch`.

Files written: `bench/core.bench.ts` (new `preflop.icm.*` block, `BENCH_ONLY=preflopIcm`), `bench/budgets.json`
(`_doc_b44b` + 5 budgets), `qa/reports/B-44b/bench-results.json`, `qa/reports/B-44b/perf/*` (scripts, raw sweep data,
check table, patch).

## 1. chipEV parity vs origin/main

### Speed (interleaved, min of runs)

| Case (default target, full solve) | branch | main | delta | iterations |
|---|---|---|---|---|
| 9-max 60bb UTG | 1,641 ms | 1,628 ms | +0.8% | 540 / 540 |
| 9-max 40bb UTG | 1,220 ms | 1,230 ms | -0.8% | 410 / 410 |
| 8-max 25bb UTG | 697 ms | 686 ms | +1.6% | 300 / 300 |
| 8-max 25bb BTN | 204 ms | 196 ms | +4.1% | 210 / 210 |
| HU 40bb | 128 ms | 108 ms | noise (an earlier pair read 131 vs 146) | 180 / 180 |
| 9-max 19bb classic 0.5 UTG | 820 ms | 818 ms | +0.2% | 340 / 340 |

Per iteration (100 iterations, target 0, min of 8 × 3 interleaved processes): 9-max 19bb classic 2.76 vs 2.74 ms,
9-max 60bb 3.64 vs 3.51 (+4%), 9-max 40bb 3.45 vs 3.32 (+4%), 8-max 25bb BTN 0.99 vs 0.92 ms (+8%, the smallest case).
`BENCH_ONLY=preflop` A/B (2 runs each): branch and main stay within ±13% of each other, and the sign flips from run to run.
**Verdict: chipEV is at parity within the noise of this host (0-4% on the big sub-games). The claim holds.**

### Output
The output is **not bit-identical** to main, because the refactor changed the floating-point summation order. 9-max 60bb
and 8-max 25bb differ by ≤ 1e-9. On 9-max 40bb UTG the drift grows across the 410 iterations: frequencies move by up to
1.8e-3, one purified class at vs5bet (responder 6) flips 0 ↔ 1, and one EV row of vs4betRaise moves 3.2bb.
Exploitability moves by 7e-8 and the iteration counts are the same. The grid was regenerated (`af8d3ce178`), so this is
not a speed issue (see F-5).

### Bundle sizes (branch vs main build, KB raw / gz)

| chunk | main | branch | budget | status |
|---|---|---|---|---|
| bundle.preflopService.js (worker) | 27.92 / 11.40 | 32.34 / 13.26 | 32.1 / 13.1 | **FAIL (branch)** |
| bundle.PreflopStudy.js | 15.89 / 6.17 | 18.63 / 7.07 | 18.4 / 7.1 | **FAIL raw (branch)**, gz 99.5% |
| bundle.PreflopStudy.css | 2.21 / 0.91 | 2.44 / 0.98 | 2.6 / 1.06 | ok |
| bundle.preflopStudy.js | 11.52 / 5.07 | 12.70 / 5.64 | 13.2 / 5.8 | ok (gz 97%, near budget) |
| bundle.pushfoldMulti.js | 12.89 / 5.79 | 13.27 / 5.96 | 14 / 6 | ok (gz 99.3%, near budget) |
| bundle.worker.js | 9.21 / 4.31 | 9.29 / 4.34 | 10.2 / 4.8 | ok |
| bundle.preflopIcm.js (new, lazy worker chunk) | — | 1.01 / 0.62 | none | no budget yet |
| bundle.index.js / .prod | unchanged | unchanged | | |

## 2. Benchmark table (`npm run bench` + the new ICM cases; previous = B-44a, `BENCH_PREV=B-44a`)

The full table is in `perf/check-table.md` and `bench-results.json`. Rows relevant to this round:

| id | value | budget | previous (B-44a) | delta | status |
|---|---|---|---|---|---|
| preflop.solve.9max.60bb.utg | 1,840 ms | ≤ 6,000 | 2,659 | -30.8% | ok |
| preflop.solve.9max.40bb.utg | 1,321 ms | ≤ 6,000 | 2,156 | -38.7% | ok |
| preflop.solve.8max.25bb.utg | 672 ms | ≤ 4,000 | 923 | -27.3% | ok |
| preflop.solve.8max.25bb.btn | 213 ms | ≤ 1,000 | 299 | -28.7% | ok |
| preflop.solve.hu.40bb / hu.50bb | 120 / 180 ms | ≤ 500 | 204 / 284 | -41 / -37% | ok |
| preflop.solve.9max.19bb.classic.utg | 1,018 ms | ≤ 6,000 | 1,216 | -16.3% | ok |
| preflop.solve.liveMemory | 8.37 MB | ≤ 16 | 8.07 | +3.7% | ok |
| preflop.grid.decode.ring.b8 / .s60 | 22.8 / 23.5 ms (A/B min) | ≤ 30 | — | parity with main (22.7 / 23.5) | ok |
| **preflop.icm.9max.nearBubble.60bb.utg** (new) | 4,223 ms | ≤ 8,000 | — | — | ok |
| **preflop.icm.9max.nearBubble.60bb.utg.nextOpener** (new) | 1,290 ms | ≤ 2,200 | — | — | ok |
| preflop.icm.9max.nearBubble.60bb.utg.peakMemory (new) | 31.9 MB | n/a (GC-dependent) | — | — | — |
| **preflop.icm.9max.bubble.30bb.utg** (new) | 3,454 ms | ≤ 5,500 | — | — | ok |
| **preflop.icm.9max.bubble.30bb.btn** (new) | 2,062 ms | ≤ 3,600 | — | — | ok |
| **preflop.icm.9max.finalTable.30bb.utg** (new) | 919 ms | ≤ 1,400 | — | — | ok |
| app.study.preflop.first | 241 ms (A/B: 222 vs main 214) | ≤ 500 | 167 | +44% (host; A/B parity) | ok |
| app.study.preflop.switchHero | 40.9 ms (A/B: 30.4 vs 33.0) | ≤ 150 | 23.9 | +71% (host; A/B parity) | ok |
| app.study.preflop.offGrid | 342 ms (A/B: 331 vs 289) | ≤ 4,000 | 279 | single run, noise | ok |
| bundle.preflopService.js raw / gz | 32.34 / 13.26 KB | ≤ 32.1 / 13.1 | 27.52 / 11.22 | +17.5 / +18.2% | **FAIL (branch, F-1)** |
| bundle.PreflopStudy.js raw | 18.63 KB | ≤ 18.4 | 14.79 | +25.9% | **FAIL (branch, F-1)** |
| bundle.LabPage.js / .css (4 ids) | 10.58 / 4.42, 1.28 / 0.59 KB | ≤ 10 / 4.3, 0.85 / 0.5 | — | — | FAIL, already on main (F-9) |
| bundle.index.css raw / gz | 42.1 / 13.5 KB | ≤ 13 / 3.8 | 40.1 / 13.05 | +4.9% | FAIL, already on main (F-9) |
| bundle.index.js.prod.gzip | 67.00 KB | ≤ 67.00 | 65.57 | +2.2% | FAIL, already on main: identical 200.29 / 67.00 build (F-9) |

10 budget failures in total: 4 caused by the branch (preflopService ×2, PreflopStudy raw; the fourth is the same chunk's
near-budget gzip), the other 7 already fail on origin/main. The ~30% "improvement" of the preflop solves vs B-44a is the
host (B-44a was measured under load), not code. The other timing "REGRESSION" flags (settings.keystroke, drill.rng.hand,
app.drill.*) are in code this diff does not touch, and the load average was 5.3 during that run.

## 3. ICM request cost (`preflopService.getIcm`, cold service, freezeout, 1,000 runners, BB ante 1bb, open 2bb)

Script: `perf/icmcost.ts` (raw data: `perf/icm1.jsonl`, `perf/icm2.jsonl`). "ICM evals" = distinct stack multisets
actually evaluated. "ms/eval" = chain time in `util` divided by the evaluations.

| table, stage, stack, opener | left / paid | total (e2e) | ICM evals (chain + solve) | ms / eval | ICM solve | its ICM / chip | ms/it ICM / chip | next opener |
|---|---|---|---|---|---|---|---|---|
| 9, bubble, 30, UTG | 151 / 150 | 3.55 s | 29 + 0 (+1 init) | 66 | 1.01 s | 330 / 360 | 3.06 / 2.43 | 1.00 s |
| 9, bubble, 30, BTN | 151 / 150 | 2.00 s | 10 + 14 | 61-64 | 1.18 s | 250 / 260 | 1.11 / 0.97 | 0.12 s |
| 9, bubble, 30, SB | 151 / 150 | 0.87 s | 1 + 9 | 61-65 | 0.66 s | 160 / 210 | 0.70 / 0.60 | — |
| 9, bubble, 15, UTG | 151 / 150 | 2.46 s | 28 + 0 | 62 | 0.77 s | 310 / 190 | 2.48 / 2.09 | 0.52 s |
| 9, bubble, 40, UTG | 151 / 150 | 3.91 s | 29 + 0 | 59 | 1.79 s | 450 / 410 | 3.98 / 3.11 | 1.42 s |
| 9, bubble, 60, UTG | 151 / 150 | 4.25 s | 29 + 0 | 59 | 1.81 s | 410 / 540 | 4.40 / 3.23 | 1.55 s |
| 9, nearBubble, 30, UTG | 165 / 150 | 4.22 s | 29 + 0 | **89** | 1.67 s | 460 / 360 | 3.62 / 3.52 | 1.21 s |
| **9, nearBubble, 60, UTG** (bench worst) | 165 / 150 | **4.2-4.8 s** | 29 + 0 | ~85 | ~1.9 s | 390 / 540 | | 1.29-1.45 s |
| 9, early, 30, UTG | 1000 / 150 | 2.88 s | 29 (merged, approx) | 40 | 1.08 s | 320 / 360 | 3.38 / 2.71 | 1.14 s |
| 9, mid, 30, UTG | 500 / 150 | 2.53 s | 29 (approx) | 43 | 1.06 s | 320 / 360 | 3.31 / 2.50 | 1.06 s |
| 9, itm, 30, UTG | 113 / 113 | 2.28 s | 29 | 40 | 1.07 s | 300 / 360 | 3.57 / 2.39 | 1.14 s |
| 9, ftBubble, 30, UTG | 10 / 10 | 0.91 s | 29 | 0.1 | 0.83 s | 230 / 360 | | 1.04 s |
| 9, finalTable, 30, UTG | 9 / 9 | 1.01 s | 29 | 0.1 | 0.80 s | 220 / 360 | 3.64 / 2.51 | 0.87 s |
| 9, finalTable, 60, UTG | 9 / 9 | 1.79 s | 29 | 0.1 | 1.59 s | 310 / 540 | 5.12 / 3.51 | 1.34 s |
| 8, bubble, 30, UTG | 151 / 150 | 2.06 s | 29 | 33 | 0.96 s | 300 / 310 | 3.20 / 2.58 | 0.99 s |
| 6, bubble, 30, UTG | 151 / 150 | 1.12 s | 29 | 8 | 0.69 s | 310 / 280 | 2.21 / 1.97 | 0.76 s |
| 6, finalTable, 30, UTG | 6 / 6 | 0.63 s | 29 | 0 | 0.53 s | 240 / 280 | | 0.31 s |
| HU, finalTable, 30 | 2 / 2 | 0.19 s | 8 | 0 | 0.10 s | 90 / 170 | | — |
| 9, bubble, 30, UTG, 10k field | 1501 / 1500 | 2.42 s | (approx) | | | 380 | | 1.38 s |
| 9, bubble, 30, UTG, 100k field | 15001 / 15000 | 2.63 s | (approx) | | | 450 | | 1.19 s |
| 9, early, 30, UTG, 100k field | 100k / 15000 | 2.05 s | (approx) | | | 330 | | 1.04 s |

Observations:
- The worst case is the **exact** ICM region of a 1,000-runner field around the bubble (150-165 left, 150 paid):
  60-90 ms per evaluation. Bigger fields are cheaper because `icmBudget` makes `icm.ts` merge the field (approx). Final
  tables are almost free (~0.1 ms per evaluation), so the solve is everything there.
- A whole 9-max table needs only **~29 distinct ICM evaluations**. UTG's fold-value chain already covers every multiset
  of UTG's own sub-game (the solve adds 0). After the first opener, every other opener at the same table and stack needs
  no new ICM evaluation (next opener ≈ the solve only: 0.1-1.5 s).
- ICM iterations take 3-46% longer than chipEV iterations (continuations + win / tie sums), and iteration counts are
  within ±30% of chipEV's. So the solve part is ~1.0-1.3x chipEV.
- Memory: peak growth 9-40 MB during a cold request (GC-dependent: it includes grid decode and short-lived arrays).
  Retained ICM state is negligible (≈ 30 entries × n doubles per payoff, `payoffs` LRU 4). One UTG request adds up to
  8 entries (7 later openers + the ICM answer) to the shared `solved` LRU(32) (~0.4 MB each).
- Main thread: `preflopIcmGame` in PreflopStudy's `useMemo` costs 0.3-0.7 ms even at 100k runners / 15,000 paid. The ICM
  game posted to the worker is at most ~120 KB (15,000 payouts). Both are fine.

## 4. Findings

### F-1 (Medium, branch-caused): two lazy-chunk budgets fail and three more are within 3% of their budget
`bundle.preflopService.js` 32.34 / 13.26 KB vs 32.1 / 13.1 (+4.42 / +1.86 KB vs main: the general-payoff evaluation,
lotteries, continuations, `getIcm`); `bundle.PreflopStudy.js` 18.63 KB raw vs 18.4 (gz 7.07 / 7.1 = 99.5%: model
choice, comparison line, chipEV column). Within 3%: `bundle.preflopStudy.js` gz 97.2%, `bundle.pushfoldMulti.js` gz 99.3%
(+0.17 KB for `gameUtility` / `tableChipValue`). The new `bundle.preflopIcm.js` (1.01 / 0.62 KB) has no budget.
All of these are lazy and off the first-paint path, and the app timings are at parity with main (A/B: preflop.first
222 vs 214 ms, switchHero 30 vs 33 ms).
**Proposed fix:** re-base with a written reason in `_doc_b44b` (preflopService 1.15x → 37.2 / 15.3 KB; PreflopStudy.js
1.15x → 21.4 / 8.15 KB; preflopIcm.js 1.15x → 1.2 / 0.75 KB), or trim first. `MASS` builds 22 typed arrays per responder
via `Object.fromEntries`, and the four specialised inner loops of `raiseMasses` are the bulk of the worker growth. I am
not changing the budgets of chunks this round grew (the fixer / orchestrator decides). Only the new ICM ids got budgets.

### F-2 (Medium): the ICM evaluations of a request run serially in the solving worker; the existing icmPool is not used
`src/lib/preflopService.ts:187-219` (payoffs LRU + getIcm) → `src/lib/preflopIcm.ts:15` (`gameUtility`) →
`src/lib/pushfoldMulti.ts:229` (`icmUtilities`, one `icmSortedEquity` per new multiset). On 9-max with 150 paid,
29-30 evaluations × 60-90 ms take **1.7-2.6 s of the 2.5-4.8 s request** (55-60%). This is the same work the push/fold
path already spreads over the helper pool (`src/lib/icmPool.ts`: own loop + up to 3 helpers, bit-identical values).
It breaks on near-bubble 9-max tables with 150-300 paid (exact region). At 60bb UTG this is 4.2-4.8 s on this 4-vCPU
container; a slower phone would be 2-3x that, over the 8 s ICM spec.
**Proposed fix:** before the chain, enumerate the distinct terminal multisets of openers k … n−2. They depend only on
the game: posts, open / 3-bet / 4-bet sizes, pots, showdown and tie stacks, and the BB walk. Build an `IcmTable` with
`icmTable`-style pooling. `newIcmCtx(g, pre)` already takes a precomputed table, so `gameUtility(g, pre?)` is a one-line
extension. Expected on 4 cores (own loop + 2 helpers): ICM part ÷ ~2.5-3 → 9-max bubble 30bb UTG ≈ 3.5 → ~2.2 s;
nearBubble 60bb UTG ≈ 4.4 → ~2.8 s. Since one table has only ~30 multisets, compute them for the whole table on the
first request at a (table, stack, ICM game), so every later opener is "solve only". A cheaper variant with no worker
change is to prefetch that table in the worker (idle time) when the user switches the model to ICM, before an opener
is requested.

### F-3 (Low-Medium, cheap, proven): utilities of terminals that do not exist are evaluated
`src/lib/preflop.ts:725-728`: `tbp: lottery(x3, true)` and `fbp: lottery(y4, true)` (2 utilities each), and
`kWins3bet` / `kLoses4bet` / `kLosesOpen`, are computed for every responder even when there is no 3-bet (`tb === null`),
no 4-bet to size (`fb === null`, most spots ≤ 40bb) or no raise (`allowRaise === false`). `x3` / `y4` fall back to
default sizes, so these are real, distinct ICM multisets. Under ICM each one costs 60-90 ms. They also feed the
`approx` flag, so a never-played terminal can mark the answer as "merged".
**Patch (not applied, CLAUDE.md read-only role):** `qa/reports/B-44b/perf/lazy-terminals.patch` (3 lines). It builds a
zero lottery / zero vector when the terminal cannot be reached (`srp` unchanged).
- **Proof of unchanged output:** `perf/dumpicm.ts` dumps chipEV results, ICM fold values and ICM results at fixed
  iterations for 4 spots (9-max 15bb UTG bubble, 9-max 30bb BTN bubble, 6-max 20bb CO nearBubble, HU FT). The dumps
  are **byte-identical** (`cmp`) with and without the patch. `tests/b44b-icm.test.ts` + `tests/p3-fix.test.ts` (golden)
  pass. The full suite has 1611 / 1612 passing; the one failure is the tester's new `tests/b44b-edge.test.ts` icmComparison
  case, which fails identically without the patch.
- **Distinct evaluations:** 9-max bubble UTG 30bb 29 → 23, 15bb 28 → 17, 60bb 29 → 29 (4-bets exist); BTN 30bb 24 → 19.
- **Before / after (`BENCH_ONLY=preflopIcm`, 2 interleaved runs, min):**

| id | before | after | delta |
|---|---|---|---|
| preflop.icm.9max.bubble.30bb.utg | 3,454 ms | 2,817 ms | -18% |
| preflop.icm.9max.bubble.30bb.btn | 2,062 ms | 1,751 ms | -15% |
| preflop.icm.9max.nearBubble.60bb.utg | 4,223 ms | 4,533 ms | noise (0 evaluations saved at 60bb) |
| preflop.icm.9max.finalTable.30bb.utg | 842 ms | 797 ms | noise |

### F-4 (Low, docs): PREFLOP.md §9.5 "Cost" misstates where the time goes
The doc says "≈ 23 ms each with 150 places … ≈ 60 distinct stack multisets per opener". Measured here: ~29 distinct
evaluations per **table** (a UTG request; BTN 24, SB 10), with the opener's own sub-game adding none after the chain.
The cost per evaluation is 60-90 ms in the exact bubble region (40 ms when merged, ~0.1 ms at final tables). The totals
(BTN ≈ 2.0-2.7 s, UTG ≈ 3.5-4.6 s) match.
**Fix:** restate with the table in §3 and point to the `preflop.icm.*` budgets.

### F-5 (Info): chipEV output drifts from main by floating-point summation order
The numbers are in §1 "Output". Only the iterates diverge, and exploitability and iteration counts are the same.
The grid was regenerated, so the shipped data is consistent with the solver. Two consequences: cross-version golden
comparisons need a tolerance, and "reproduces the default solve exactly" (PREFLOP.md §9.5) holds against the same build
only. For the poker-critic / reviewer: one 9-max 40bb vs5bet class flipped its purified action. This looks like an
indifferent hand and is the expected kind of change.

### F-6 (Low): cancelling an ICM request throws away ~2 s of ICM work; the chain phase has no progress and no cancel point
`src/lib/worker.ts:150-153` and `compute.ts:25` COOP set: preflop is not cooperative (P3-1a F-4), so Huỷ terminates the
worker. That drops the ICM payoff cache, the decoded grid entries and the `solved` LRU. `preflopFoldValue`
(`preflopIcm.ts:32-39`) runs 0.6-2.6 s with no `onProgress` and no `check()`. The UI shows "(tính giá trị fold theo ICM)",
so users see a status, but a progress bar stuck at 0 for up to 2.6 s. Spot changes do not abort
(`latestSolve.ts:40`), so caches survive normal browsing.
**Proposed fix:** make `preflop` requests that carry `icm` cooperative: call `check()` between chain openers and in
`onProgress`, and report chain progress (e.g. `[j, n−1]` openers) before the solve's iterations.

### F-7 (Info): ICM solve iterations cost 3-46% more than chipEV iterations; warm start is untried
The iteration counts (220-460) are of the same order as chipEV's. A warm start of the ICM CFR+ from the chipEV answer
(already loaded as `chipEv`) could cut iterations. It changes output within the target, so it needs a tolerance test.
Recommendation only. The solve is 0.7-1.9 s of each request and is everything at final tables (60bb FT UTG 1.6 s).

### F-8 (Info, scale review)
- Complexity per request ≈ (distinct multisets ≈ O(n²) small constant, ~30 at 9-max) × ICM eval (exact: 2^t × field
  tuples, capped by `icmBudget`) + chain O(n · nc · N²) + solve iterations × O(nc · N² + nc² · N). Nothing grows
  factorially. Big fields and big payout tables are bounded by the merged-field budget (10k / 100k runners are *cheaper*
  than 1k).
- The "ICM only on grid stacks / settings" gate (`PreflopStudy.tsx:38-39`) matters: off-grid, every later opener would
  first be a chipEV solve (up to 7 × 0.2-2 s at 9-max UTG). Keep it until F-2 exists.
- No Supabase / persistence change; no unbounded UI state (answers LRU 8, solved LRU 32, payoffs LRU 4).

### F-9 (Info, not from this branch): failures inherited from origin/main
`bundle.LabPage.js/.css` (postflop lab grew on main after P4-0: 10.58 / 4.42 KB and 1.28 / 0.59 KB vs 10 / 4.3 and
0.85 / 0.5). `bundle.index.css` (42.1 / 13.5 KB vs a 13 / 3.8 budget that has been stale for several rounds).
`bundle.index.js.prod.gzip` (67.00 KB, at its budget by rounding; the main build is identical, 200.29 / 67.00). These need
their own re-base task. They are listed so they are not blamed on B-44b.

## 5. Bench / budget changes made
- `bench/core.bench.ts`: new block `preflop.icm.*`. It runs in `npm run bench`, with `BENCH_ONLY=preflop` and with
  `BENCH_ONLY=preflopIcm`. Each case is `getIcm` on a fresh service (grid read from `public/`), and the headline case
  takes the best of 2 runs.
- `bench/budgets.json`: `_doc_b44b` (reason) and budgets: nearBubble 60bb UTG 8,000 ms (the B-3 ICM spec limit),
  .nextOpener 2,200 ms, bubble 30bb UTG 5,500 ms, bubble 30bb BTN 3,600 ms, finalTable 30bb UTG 1,400 ms (~1.5x the
  worst measured run). peakMemory has no budget (GC-dependent).

## 6. Optimizations done
None applied to `src/` (role limits). Proposed and proven: F-3 patch (-15 to -18% on 30bb 9-max requests, byte-identical
output). Recommended: F-2 (pool / prefetch of the table's ICM set, est. -35 to -40% on the worst cases), F-6 (cooperative
cancel + chain progress), F-7 (warm start, needs a tolerance test).
