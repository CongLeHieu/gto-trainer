# Performance review: "Bàn của tôi" package B-58 + B-60 + B-61 + B-65(a) (performance-engineer, 2026-12-10)

Branch `feat/B-58-my-table` @ `434964a` (worktree `/home/user/wt-B-58`). Spec: docs/BACKLOG.md "## Next" (Budgets).
Container: 4 vCPU, Node 22, headless Chromium, preview port 4176. Baseline for sizes and A/B: origin/main `eddee64`.

**Verdict: no blocking finding.** After the re-base of three lazy drill chunks (applied in `bench/budgets.json`,
justified in `_doc_b58`), the only budget failure is `drill.spot.9max.icm.pko.bubble.p90`. It was already failing
(B-6 F-1), and this branch generates byte-identical games for those seeds. One bench defect introduced by B-61 is
fixed (F-1).

## 1. Benchmarks

`BENCH_PREV=P3-1b-perf npm run bench -- B-58-perf` → `qa/reports/B-58-perf/bench-results.json`.

There were two full runs:
- **Run 1 (discarded).** The host was shared with the tester, ux and poker-critic agents (load avg 4.9–7.5 on 4 vCPU). Unchanged code moved +20% to +105% (`preflop.solve.*`, `payouts.*`, `icm.*`, `nashChart.*`), with 4 spurious time failures (`icm.report.N9.left50000`, `app.nashChart.onDemand.6max` 13.1 s, …). `host.cpu.control` still read 103 ms, so the control missed the contention again (see P3-1b F-6).
- **Run 2 (saved).** Quiet host after a container restart.

The drill-path metrics that moved were then A/B-tested against origin/main, interleaved on the same host (scripts in
scratch, deleted).

| benchmark | value | budget | P3-1b-perf | delta | origin/main A/B (same host) | status |
|---|---|---|---|---|---|---|
| host.cpu.control | 104 ms | — | 104 | 0% | — | — |
| drill.table.plan (new) | 0.008 ms | ≤ 2 | — | new | — | ok (0.4%) |
| drill.satellite.generate (new) | 0.271 ms | ≤ 2 | — | new | — | ok |
| app.drill.table.first (new) | 765 ms (2 runs: 550–765) | ≤ 8,000 | — | new | — | ok |
| app.drill.table.next (new) | 18.2 ms (10.1–18.2) | ≤ 500 | — | new | — | ok (cache hits) |
| app.drill.firstSpot | 1,839 ms (1,333 in run 3) | ≤ 3,000 | 841 | +119% | main 1,332 / 1,332 | ok: noise, bimodal on both branches |
| app.drill.next | 33.2 ms (10.5) | ≤ 500 | 8.7 | +282% | main 17.1 / 12.4 | ok: noise |
| app.drill.next.icm | 26.2 ms (14.6) | ≤ 500 | 17.1 | +53% | main 14.6 / 14.4 | ok: noise |
| app.drill.report.open | 86.8 ms (73.8) | ≤ 300 | 59.3 | +46% | main 75.9 / 69.8 | ok: noise |
| drill.rng.hand | 0.036 ms | ≤ 1 | 0.006 | +532% | main 0.0038 vs B-58 0.0137 ms (same checksum) | ok, **real ×3.5** (F-5) |
| drill.report.1000 | 1.31 ms | ≤ 10 | 3.50 | −63% | main 1.4 vs 2.1–2.7 ms | ok, real ~+50% (F-5) |
| drill.replay.rebuild10 | 0.92 ms | ≤ 10 | 1.05 | −12% | main 1.0–1.1 vs 1.0–1.6 | ok |
| drill.generate.9max.icm.pko.bubble | 0.397 ms | ≤ 2 | 0.692 | −43% | ≈ equal | ok |
| drill.spot.8max.chipEV.early | 1,447 ms | ≤ 3,000 | 1,166 | +24% | identical games (sha1 of gameKeys + candidates) | ok: noise |
| drill.spot.9max.icm.pko.bubble | 5,022 ms | ≤ 8,000 | 4,328 | +16% | identical games | ok: noise |
| drill.spot.9max.icm.pko.bubble.p90 | 12,458 ms | ≤ 8,000 | 9,685 | +29% | identical games, solver unchanged | **FAIL, pre-existing (B-6 F-1)** |
| multiway.solve.9max.chipEV.pko | 1,170 ms | ≤ 3,000 | 1,295 | −10% | 1,550 it. = P3-1b | ok (after F-1 fix) |
| multiway.solve.9max.icm.pko.bubble1501 | 614 ms | ≤ 8,000 | 663 | −7% | 540 it. = P3-1b | ok (after F-1 fix) |
| multiway.solve.9max.icm.pko.perSeat.left100k | 2,833 ms | ≤ 8,000 | 2,850 | −1% | 1,070 it. = P3-1b | ok (after F-1 fix) |
| study.solve / compare .9max.icm.pko.bubble | 2,136 / 7,269 ms | ≤ 8,000 / 11,000 | 2,203 / 7,314 | −3% / −1% | — | ok (after F-1 fix) |
| bundle.DrillRun.js | 13.42 / 5.90 KB | ≤ 15.45 / 6.8 (was 12.8 / 5.7) | 10.89 / 4.84 | +22% | main 11.84 / 5.28 (+0.63 gz) | ok after re-base (F-2) |
| bundle.DrillFeedback.js | 5.25 / 2.50 KB | ≤ 6.05 / 2.9 (was 4.85 / 2.35) | 4.67 / 2.23 | +12% | main 4.63 / 2.22 (+0.29 gz) | ok after re-base (F-2) |
| bundle.SessionReport.js | 11.04 / 4.78 KB | ≤ 12.7 / 5.5 (was 11.3 / 4.8, 99.5%) | 10.07 / 4.38 | +9% | main 10.07 / 4.38 (+0.39 gz) | ok after re-base (F-2) |
| bundle.DrillTab.js | 35.64 / 13.61 KB | ≤ 37.1 / 14.4 (unchanged) | 31.60 / 12.38 | +10% | main 32.56 / 12.68 (**+0.93 gz**, spec cap +1.0) | ok |
| bundle.DrillTable.js / drillTable.js | 3.20 / 1.65 · 1.96 / 1.13 KB | ≤ 3.7 / 1.9 · 2.25 / 1.3 | — | new | — | ok |
| bundle.drillSatellite.js / pkoRatio.js | 2.50 / 1.37 · 0.77 / 0.55 KB | ≤ 2.9 / 1.6 · 0.9 / 0.65 | — | new | — | ok |
| bundle.worker.js / study.js | 7.73 / 3.57 · 7.59 / 3.71 KB | ≤ 8 / 4 · 8.1 / 3.9 | 7.63 / 3.46 · 7.40 / 3.63 | +3% / +2% | main 3.56 / 3.63 gz | ok (spec < 0.2 KB gz: +0.01 / +0.08) |
| bundle.index.js | 184 / 61.65 KB | ≤ 200 / 65 | 182 / 60.98 | +1.1% | main 183.4 / 61.53 | ok |
| bundle.index.css | 11.44 / 3.35 KB | ≤ 13 / 3.8 | 8.77 / 2.63 (pre-UX-1) | +27% | main 11.28 / 3.31 (+0.16 / +0.04) | ok; merged with fix-1: see F-4 |

Total emitted JS + CSS: +16.2 KB raw / +7.6 KB gz vs origin/main. Of this, 4.7 KB gz is in new lazy chunks.

**Noise vs real.** Sizes are deterministic. Every time delta on code this branch does not change is host noise:
- run 2 vs run 3 of the app bench, and main vs B-58 on the same host, differ by less than the run-to-run spread;
- `drill.spot.*` solve byte-identical games on both branches.

Two real changes remain:
- `drill.rng.hand` (×3.5) and `drill.report.1000` (~+50%). Both are µs-scale and far under budget (F-5).
- The PKO bench inputs that B-61 silently changed (F-1).

## 2. Bundle budgets (task step 2)

Byte attribution comes from sourcemaps of HEAD vs origin/main builds.

- **DrillRun +1.58 KB raw / +0.63 KB gz.**
  - DrillRun.tsx +1.06 KB: prepareTable, NO_TABLE_SPOT, the satellite branch and its `memoImport` loader, `withSat`, the seat number / stage label of the table summary.
  - drillPremium.ts +0.32 KB, inlined (only the run deals).
  - This is inside the spec's "≤ +1.0 KB gz" allowance. Past 12.8 / 5.7, the spec says to re-base at 1.15×: 13.42 × 1.15 = 15.43 → **15.45**, 5.904 × 1.15 = 6.79 → **6.8**.
- **DrillFeedback +0.62 KB raw / +0.29 KB gz.**
  - DrillFeedback.tsx +0.45 KB: the B-60 "≈ x% một ghế" loss text and the satellite paragraph.
  - drillExplain.ts +0.10 KB: the B-65(a) tie verdict.
  - All of it is copy required by the spec. The only trim would move the satellite copy into a chunk loaded on the answer path: about 0.2 KB gz saved for one more request at feedback time. Not worth it. Re-based at 1.15×: **6.05 / 2.9**.
- **SessionReport +0.98 KB raw / +0.39 KB gz.**
  - drillReport.ts +0.80 KB: `readTable`, `tableSettings`, the "Bàn của tôi" level group, the table-aware fingerprint.
  - SessionReport.tsx +0.14 KB: the "% ghế" column.
  - It passes at 97.7% raw / 99.5% gz, so the next change fails it. The developer's earlier 11.18 / 4.82 was measured before `c9ba8a2` trimmed the replay rebuild.
  - The replay rebuild must sit next to the report (AC 9/10). Re-based at 1.15×: **12.7 / 5.5**.

Applied in `bench/budgets.json` (6 values), with the reason in the new `"_doc_b58"` key. It is the last key, after
`budgets` and `_doc_ux1`, and fix/backlog-bugs-1 does not touch `bench/`, so the merge is clean.

## 3. Findings

**F-1 — Medium (fixed in bench). B-61 silently changed what four benchmarks measure.**
- Files: `bench/core.bench.ts:159-166` (multiway), `:206-207` (study).
- Cause: B-61 turns PKO off with uniform stacks, and per-seat stacks without bounties now default to the stage's `bountyMean` instead of 1×.
- Effect in the developer's run and in run 1:
  - `multiway.solve.9max.chipEV.pko` solved the **non-PKO** game: 910 iterations, exploitability 0.0079, identical to `multiway.solve.9max.chipEV`; P3-1b had 1,550 / 0.0041.
  - `icm.pko.bubble1501` was a non-PKO game (650 instead of 540 iterations).
  - `perSeat.left100k` became a different bounty game (390 instead of 1,070 iterations).
  - `study.*.pko` used ≈ 2.6× bounties.
  - The IDs said "pko", but the PKO solve cost was no longer measured or comparable.
- Fix (done): the PKO cases pass per-seat 10bb stacks and explicit 1× bounties.
- Proof: the iteration counts and exploitability equal P3-1b-perf exactly (1,550 / 0.0041, 540 / 0.0085, 1,070 / 0.0059), so the games are restored.

**F-2 — Low (applied). Three lazy drill chunks re-based at 1.15×** (DrillRun, DrillFeedback, SessionReport). See §2 and `_doc_b58`.

**F-3 — Low. DrillRun statically imports `lib/drillTable` (`src/components/DrillRun.tsx:35`).**
- Every random-drill user downloads the 1.96 / 1.13 KB gz `drillTable` chunk with DrillRun, though only table mode uses it. DrillRun is prefetched on mount, so there is no latency cost, only bytes.
- This matches spec AC 16 ("shares lib/drillTable.ts with DrillRun"), so it is not a defect.
- Optional fix: `const tableChunk = memoImport(() => import('../lib/drillTable'))` in `prepareTable`, which is already async, like `satChunk`.
- Separately, DrillTab is at +0.93 of its +1.0 KB gz cap: the next DrillTab change of this package must come out of it.

**F-4 — Medium (merge order). index.css with fix/backlog-bugs-1: 12.91 / 3.71 KB = 99.3% raw / 97.7% gz of 13 / 3.8.**
- Measured on a real trial merge (`git merge-tree` HEAD + origin/fix/backlog-bugs-1; src merges cleanly, only docs/BACKLOG.md conflicts):

  | | index.css raw / gz |
  |---|---|
  | main | 11.28 / 3.31 |
  | B-58 | 11.44 / 3.35 (+0.16 / +0.04) |
  | fix-1 | 12.76 / 3.68 (+1.47 / +0.36: header B-70, equity bar B-74, chart placeholder) |
  | **merged** | **12.91 / 3.71** |

- Both pass. Whichever merges second gets "near budget" warnings on raw and gz, and any further app-wide CSS fails.
- Do not re-base again: UX-1 already re-based this budget.
- Proposed fix, optional: move B-58's three rules (`src/styles.css:134-136`, `.dr-seatno` and `.dr-table-plan`), used only by the lazy DrillRun / DrillTable chunks, into a lazy CSS file imported by those components. index.css then stays at main's size, and the merged size becomes 12.76 / 3.68 KB (98.1% / 96.8%).
- The larger lever is fix-1's header CSS (+1.47 KB): its owner should keep tab-specific rules (equity bar, chart placeholder) in their lazy chunks.

**F-5 — Low. Per-hand dealing / scoring is ×3.5 slower (0.0038 → 0.0137 ms per hand), with identical output (same checksum on fixed seeds).**
- Location: `src/lib/drill.ts:411`. `heroScale` builds `{ ...r, chipValue }` and calls `ownAvg` for every class.
- `heroDiffBb` runs it over all 169 classes in `dealHand` / `dealRng` / `level1Dealable`, so each hand allocates 169+ report-sized object copies.
- Scenario: still 14 µs per hand against a 1 ms budget, so nothing breaks today. It scales with classes × hands, e.g. a future batch re-grade of 1,000 records.
- Proposed fix: compute `heroUnit(r)` once and pass `chipValue` without spreading, e.g. `heroUnitAt(r as …, h)` after a single `chipValue !== undefined` guard. The per-class `ownAvg` is only `evFold[h] / stack`.
- `drill.report.1000` +~50% (1.4 → 2.1–2.7 ms; the `levelGroupOf` table check and record parsing) is within noise of its 10 ms budget. No action.

**F-6 — Low. Rotation: worst-case cold solves and shared cache pressure (`DrillRun.tsx:137`, `worker.ts:43`).**
- Probe of the U-1 table with `rotate`:
  - 8 distinct games (one per button position);
  - each is a cold ICM solve of 0.34–0.46 s in Node;
  - all nodes non-degenerate.
- The worker LRU (24 entries) keeps a full 9-seat orbit, so from the second orbit every spot is a cache hit.
- Risks:
  1. A 9-max rotation uses 9 of the 24 entries shared with the Study and Push/Fold tabs, so it can evict a user's Study solves (a re-solve of 2–7 s when they go back).
  2. With rotation, `attempts = n`. When every node of every turn is degenerate, the user waits up to n cold solves (9 × 2–12 s on a 9-max ICM PKO table) before NO_TABLE_SPOT.
- Proposed fixes:
  1. Cap the table retries at `min(n, 3)`.
  2. Optional: a separate small LRU for drill-table games.

**F-7 — Low. Satellite scenario: fewer hands per solve.**
- Probe: 24 seeds, 8-handed ICM bubble, `skipDegenerate`.
  - 0 spots with no drillable node, so the skip adds no NO_SPOT retries.
  - 10 of 24 spots return fewer than `handsPerSolve('icm') = 3` reports.
  - Cold solve: median 2.5 s, p90 3.7 s, max 4.7 s (Node, quiet host; satellite spots are uncached, correctly).
- So satellite drills need a new solve more often than other ICM drills. A user who answers in under ~3 s will see the progress bar between hands.
- There is no app bench for this path. Proposed: add `app.drill.satellite.next` (budget 500 ms, like `app.drill.next.icm`) in the next perf round.

**F-8 — Info (bench method).** `host.cpu.control` (a single-thread loop) again read normal (103–104 ms) under heavy multi-agent contention that slowed unchanged code by up to 2×. Until the control measures contention (e.g. a 4-thread worker loop, or the load average recorded with each run), drill/app deltas must be confirmed with an interleaved origin/main A/B, as done here.

## 4. Scale review of the new code (task step 4)

| path | complexity | measured | verdict |
|---|---|---|---|
| `tablePlan` (drillTable.ts) | O(n) node rule + one `gameFromSettings` (ICM payouts) | 0.008 ms (U-1) | ok |
| DrillTable summary with rotation | n × tablePlan, memoised (WeakMap + useMemo) | < 0.1 ms per config change | ok |
| `satelliteDraw` | ≤ 51 tries × O(n) | 0.27 ms per spot incl. retries | ok |
| premium dealing `playShare` | O(169) per deal | inside drill.rng.hand | ok |
| table spot solve | one game per (table, button); cached | first 550–765 ms, next 10–18 ms | ok |
| `isDegenerate` in worker | O(169) per candidate report | negligible | ok |
| `spot` jsonb record (table + sat + prem) | ≤ 4,000 bytes (spec) | unchanged DB load (no new columns, no new queries) | ok |

## 5. Changes made by this review
- `bench/core.bench.ts`: F-1 fix (PKO bench games restored to their pre-B-61 definition; verified by iteration counts).
- `bench/budgets.json`: 6 bundle values re-based (F-2) + `"_doc_b58"` after `budgets`.
- `qa/reports/B-58-perf/bench-results.json`: the quiet run's results.
- No `src/` edits. Scratch files deleted.
