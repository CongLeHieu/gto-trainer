# B-81 performance review (Ranges "Nạp range giải đấu")

Branch `feat/b81-range-import` at 1c7e7d7, compared with origin/main c15fa3b (the merge base). Container: 4 vCPU, Node 22,
headless Chromium. The host was shared with another session during the run (1-min load 2.2 to 4.8, median 2.96), so
absolute timings are about 1.5 to 2.5x the quiet-host numbers in `qa/reports/T-B-perf`. That is why the timing comparison
below is an interleaved A/B of origin/main against B-81 on the same host, and not the delta against the previous report.

Files: `bench/app.bench.mjs` (new block for the Ranges import), `bench/budgets.json` (re-based and new budgets,
`_doc_b81`), `qa/reports/B-81/bench-results.json`, `qa/reports/B-81/ab-main-vs-b81.cjs` (the A/B script).
`src/` was not changed.

## 1. Bundle sizes per chunk (KB raw / gzip, deterministic)

| chunk | origin/main | B-81 | delta gz | budget (new) | status |
|---|---|---|---|---|---|
| index.js | 179.80 / 60.14 | 180.66 / 60.43 | +0.29 | 200 / 65 (unchanged) | ok (the spec cap is +0.3) |
| RangeImport.js (new, lazy) | — | 12.59 / 4.89 | +4.89 | 14.5 / 5.65 (new) | ok (the spec expects ≤ 5 KB gz) |
| preflopStudy.js (new, shared) | — | 7.05 / 3.48 | +3.48 | 8.15 / 4.0 (new) | ok |
| shippedCharts.js (new, shared) | — | 6.83 / 2.71 | +2.71 | 7.9 / 3.15 (new) | ok |
| PreflopStudy.js | 19.79 / 7.91 | 13.69 / 5.40 | −2.51 | 22.8 / 9.05 → **15.8 / 6.25** | ok |
| NashChart.js | 16.62 / 6.80 | 10.26 / 4.50 | −2.30 | 19.7 / 7.9 → **11.8 / 5.2** | ok |
| SolverTab / StudyTab / pushfoldMulti.2 | | | +0.02 / +0.01 / 0 | unchanged | ok |
| worker, chartWorker, preflopService, drill chunks | | | 0 (same bytes) | unchanged | — |

Contents (from source maps): on main, `PreflopStudy` = preflop.ts + preflopGrid.ts + preflopStudy.ts + PreflopStudy.tsx,
and `NashChart` = nashChart.ts + chartPool.ts + chartStorage.ts + shippedCharts.ts + NashChart.tsx. On B-81, RangeImport
(rangeImport.ts + RangeImport.tsx) shares those libraries, so Rollup moved them out into `preflopStudy.js`
(preflop / preflopGrid / preflopStudy) and `shippedCharts.js` (nashChart / chartStorage / shippedCharts).

**Re-base reason (written in `_doc_b81`).** The code moved out of PreflopStudy and NashChart is not new code. Both
chunks lost about 2.3 to 2.5 KB gz. If the old budgets stayed, they would hide about 3.4 KB gz of future growth, so
both were re-based at 1.15x of the new size, which is the rule for sizes. The new chunks get budgets at 1.15x of their
measured size.

**What each view downloads** (its own chunk plus its shared chunk):

| view | origin/main | B-81 | delta |
|---|---|---|---|
| Study → Preflop 15–60bb | 19.79 / 7.91 | 20.73 / 8.88 | +0.97 KB gz |
| Push/Fold → Nash chart | 16.62 / 6.80 | 17.09 / 7.21 | +0.41 KB gz |
| Ranges import form (new) | — | 26.47 / 11.09 | RangeImport + both shared chunks |
| All emitted JS + CSS | 726.48 / 284.96 | 741.43 / 291.54 | +6.58 KB gz |

## 2. Benchmark table (relevant entries)

The "previous" column is `qa/reports/T-B-perf`. That is a stale baseline: several rounds have merged since, and the
host was loaded. The A/B in section 3 is the comparison that counts.

| benchmark | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| app.ranges.import.open (new) | 115 ms | ≤ 200 | — | — | ok |
| app.ranges.import.preflop (new) | 378 ms | ≤ 500 | — | — | ok |
| app.ranges.import.preflop.tbt (new) | 0 ms | ≤ 50 | — | — | ok |
| app.ranges.import.nash (new) | 87.7 ms | ≤ 300 | — | — | ok |
| app.ranges.import.nash.tbt (new) | 0 ms | ≤ 50 | — | — | ok |
| app.firstLoad.tti | 179 ms | ≤ 300 | 146 | +22.6% (host) | ok |
| app.tab.Ranges.tti / tbt | 87.6 / 0 ms | ≤ 150 / 50 | 57.6 | +52% (host) | ok |
| app.tab.Trainer / Equity / PushFoldSolver / ICM tti | 78 / 52 / 51 / 69 ms | ≤ 150 | 42 / 29 / 29 / 28 | (host) | ok |
| all tab tbt | 0 ms | ≤ 50 | 0 | — | ok |
| app.study.preflop.first / tbt | 332 / 0 ms | ≤ 500 / 50 | — | — | ok |
| app.study.preflop.switchHero | 42 ms | ≤ 150 | — | — | ok |
| app.study.preflop.switchStack | 165 ms | ≤ 150 | — | — | **FAIL (host load; A/B: 123 → 122 ms)** |
| app.study.preflop.offGrid | 629 ms | ≤ 4000 | — | — | ok |
| app.nashChart.open / tbt | 132 / 0 ms | ≤ 150 / 50 | 97 | +35% (host) | ok |
| app.nashChart.switch / tbt | 72.6 / 0 ms | ≤ 150 / 50 | 50 | (host) | ok |
| app.nashChart.hover.max | 17.7 ms | ≤ 25 | 24.9 | −29% | ok |
| app.nashChart.onDemand.6max | 15,070 ms | ≤ 12,000 | 10,437 | +44% | **FAIL (host; chartWorker has the same bytes)** |
| app.drill.firstSpot, app.drill.satellite.next | 3392 / 608 ms | ≤ 3000 / 500 | | | **FAIL (host; drill + worker chunks unchanged; drill budgets not touched, see note)** |

What the new bench entries do (fresh browser context per run, default settings: 8-max, BB ante 1bb, average 40bb, hero BTN):
- `app.ranges.import.open`: click "Nạp từ Preflop 15–60bb" until the form's button is enabled (3 chunks cold).
- `app.ranges.import.preflop`: click "Nạp vào lưới" until the caption shows. This is BTN RFI 40bb, a grid hit, with
  a cold worker, a cold preflop chunk and the matrix. The bench **throws** unless the caption ends "Dữ liệu tính sẵn"
  and no "vòng lặp" progress ever appeared, so a regression to a live solve cannot pass silently.
- `app.ranges.import.nash`: "Xoá lưới", then the Nash form's "Nạp vào lưới" until the caption "Đã nạp: Nash chart…".
  The nash-8-bb-1 chunk is cold and no worker request is made.

## 3. Interleaved A/B, origin/main vs B-81 (same host, port 4176, servers alternated)

18 samples per side over two batches (7 + 11). Each sample is a fresh context. Values are medians in ms.

| metric | origin/main | B-81 | delta |
|---|---|---|---|
| first load | 204 | 200 | −1.9% |
| tab Trainer | 99 | 99 | +0.2% |
| tab Ranges | 79 | 80 | +0.1% |
| tab Equity | 55 | 60 | +8.0% |
| tab Push/Fold | 52 | 52 | +1.4% |
| tab ICM | 64 | 69 | +8.5% |
| Preflop Study first grid | 330 | 332 | +0.7% |
| Preflop switch hero | 46 | 46 | +0.7% |
| Preflop switch stack | 123 | 122 | −0.5% |
| Nash chart open | 101 | 97 | −3.8% |
| Nash chart switch | 68 | 65 | −4.4% |

No metric regresses by more than 10%. Equity and ICM at +8% are within run-to-run spread (single batches swung ±15 to
22% in both directions), and B-81 does not change their code: their chunks have the same sizes. The extra shared-chunk
request does not slow down Preflop Study or the Nash chart, because Vite preloads a chunk's dependencies in parallel.

## 4. Findings

**F-1 (Low)** `src/components/RangeImport.tsx:14-17`. The form imports nashChart / shippedCharts and preflop /
preflopGrid / preflopStudy statically, so either form downloads both shared chunks: 11.09 KB gz in total. The Nash
form does not need `preflopStudy.js` (3.48 KB gz), and the Preflop form does not need `shippedCharts.js` (2.71 KB gz,
which holds only the loaders, not chart data). This happens once per session and is preloaded on hover / focus.
Proposed fix, not recommended now: split into `RangeImportPreflop` / `RangeImportNash` lazy parts. That saves about
3 KB gz on one path, but costs one more request and more code.

**F-2 (Low)** Split-chunk tax. Opening Preflop Study now costs +0.97 KB gz and the Nash chart +0.41 KB gz. This comes
from gzip losing context across the split, and from the shared chunk keeping the union of the exports both importers
use (for example `preflopSizes` / `preflopGameErrors` for rangeImport.ts). There is no measurable time cost (A/B
above). Accepted. The budgets are re-based so that the next growth shows.

**F-3 (Info) paint while the form is open.** `RangeImport` subscribes to `rangesWork`, so it re-renders on every
painted cell and rebuilds the preflop game, node and action list each time (O(n seats), independent of the range).
I measured a 169-cell paint sweep, 3 runs per mode. Per event, median / p95 / max in ms: form closed 4.6 / 8.5–9.3 /
10–14; Preflop form open 4.5–4.6 / 8.4–12.6 / 14–37 (one outlier); Nash form open 4.5–4.6 / 9.1–10.8 / 11–15.
The median is the setTimeout floor in every mode, so there is no measurable cost. If it ever matters, subscribe to
`range` identity + `owner` only.

**F-4 (Info) scale review of the worker / data path.** No problems found.
- A grid spot is never solved. The bench asserts this.
- The separate `rangeImport` channel does not supersede the Study channel.
- Huỷ does not abort the worker, so the caches survive (perf F-4).
- Off-grid stacks are not offered, so the form cannot start unbounded solves. Off-grid *settings* (for example open
  2.3bb) do solve, but within the existing preflop solve budget (≤ 6 s at 9-max) and are cached.
- The Nash import is O(169 × islands) with no worker request.
- `storedCharts()` reads at most 6 stored charts once per mount and decodes them lazily per key.
- The result message carries the same equities payload as Study.
- There is no Supabase or schema change.

**F-5 (Medium, environment, not B-81)** Four budgets fail in this run: `app.study.preflop.switchStack` 165/150,
`app.nashChart.onDemand.6max` 15.1 s/12 s, `app.drill.firstSpot` 3.39 s/3 s and `app.drill.satellite.next` 608/500 ms.
The evidence points to host load (load average up to 4.8 from another session):
- the worker, chartWorker and preflopService chunks are byte-identical to main;
- the drill chunks have the same sizes (only their hashes changed, through index);
- the A/B gives switchStack 123 → 122 ms.

Drill budgets were deliberately not touched, because another session owns drill / worker changes. Re-run
`node bench/app.bench.mjs && node bench/check.mjs` on a quiet host before acting on any of them.

## 5. Optimizations

None needed. No budget is breached by B-81 itself.

## Commands

- Build: `npx vite build --outDir bench/results/dist --emptyOutDir`, and the same for origin/main into a scratch
  detached worktree.
- `node bench/app.bench.mjs` (10 min, 5 runs), then `node bench/check.mjs B-81`.
- A/B: `node qa/reports/B-81/ab-main-vs-b81.cjs <main dist> <b81 dist> <rounds>` (needs port 4176 free).
- Core benchmarks were not re-run: B-81 changes no core path. `chartRangeAt` is new and runs once per import.
