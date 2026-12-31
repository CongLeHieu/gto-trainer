# Performance: CLR-1 (clear verdicts), branch feat/CLR-1-clear-verdicts @ 55eac29

Scope (orchestrator): chunk size budgets, mainly `bundle.DrillFeedback.js`, which was at 99.2% of its raw budget, plus
any hot-path cost of the new formatting helpers in `src/lib/format.ts` (`fmtInt`, `fmtNum`, `fmtBuyIns`). Baseline:
origin/main, built the same way in a detached worktree. Host: QA container, 4 vCPU, Node 22. Sizes are `vite build`
without the Supabase env, with gzip at Node's default level, as in `bench/app.bench.mjs`. No product code was changed.
I added `bench/format.bench.ts` and four entries in `bench/budgets.json` (`_doc_clr1` and three budgets).

## Benchmarks

| id | CLR-1 | budget | origin/main | delta | status |
|---|---|---|---|---|---|
| bundle.DrillFeedback.js.raw | 5.95 KB | 6.05 | 6.00 | -0.8% | ok, **98.3%** (near) |
| bundle.DrillFeedback.js.gzip | 2.87 KB (2,939 B) | 2.9 | 2.78 (2,847 B) | +3.2% | ok, **98.9%** (near) |
| bundle.DrillStatsLine.js (raw / gz) | 2.90 / 1.15 KB | 3.65 / 1.5 | 2.82 / 1.13 | +3% / +1% | ok |
| bundle.DrillRun.js (raw / gz) | 15.97 / 6.95 KB | 17.9 / 7.75 | 16.08 / 6.99 | -0.7% / -0.5% | ok |
| bundle.DrillTab.js (raw / gz) | 22.58 / 8.17 KB | 24 / 8.7 | 22.60 / 8.18 | 0 | ok |
| bundle.PreflopStudy.js (raw / gz) | 22.64 / 8.38 KB | 23.9 / 9 | 22.49 / 8.36 | +0.7% / +0.2% | ok (94.7% raw) |
| bundle.StudyTab.js.raw | 28.26 KB | 28.8 | 28.35 | -0.3% | ok, 98.1% (near; it was already near on main) |
| bundle.index.js (raw / gz), first paint | 264.97 / 84.94 KB | 276 / 88.5 | 264.58 / 84.72 | +0.15% / +0.26% (+230 B gz) | ok (96%) |
| bundle.drillPreflop.js (no budget) | 14.51 / 5.84 KB | none | 14.04 / 5.65 | +3.4% gz | informational |
| bundle.drillReport.js (no budget) | 5.28 / 2.55 KB | none | 5.05 / 2.44 | +4.5% gz | informational |
| total JS + CSS gzip | 561.47 KB | none | 561.20 | +0.27 KB | |
| format.fmtInt.us (new) | 18.5-19.0 us/call | 1 | 0.27 | **x70** | **FAIL** (F-1) |
| format.fmtBuyIns.us (new) | 18.7-19.1 us/call | 1 | none | | **FAIL** (F-1) |
| format.customDrills.list100 (new) | 4.20-4.24 ms | 2 | 0.39 | **+990%** | **FAIL** (F-1) |
| format.fmtInt.cachedIntl.us (proposed fix) | 0.35-0.37 us/call | none | | | same text |

The developer's DrillFeedback figure (2,841 to 2,929 B gz) matches mine to within 10 B: I get 2,847 to 2,939 B.
The other 30 or so changed chunks moved by less than ±50 B gz. Most of them got smaller, because they no longer
carry inline `toLocaleString` calls. The `icm` / `icm.2`, `study` / `study.2`, `preflopGrid` and `preflopIcm` pairs
showed swapped sizes in my first comparison. That came from my ad-hoc script, which named same-name chunks by file
order; `app.bench.mjs` names them by size, so it reports no change for these pairs. Their sizes are unchanged.
Budget failures that already exist on origin/main (TourneyRun, index.css, pkoRatio, worker, postflopWorker, Glossary,
drillFilter) are unchanged by CLR-1 and out of scope. See `qa/reports/cycle-2026-12-31/perf.md`.

## Findings

### F-1 (Minor, main-thread regression): `fmtNum` creates a new `Intl.NumberFormat` on every call
- `src/lib/format.ts:29`, `export const fmtNum = (x, d) => x.toLocaleString('en-US', { maximumFractionDigits: d })`.
  `fmtInt` (line 27) and `fmtBuyIns` (line 34) go through it.
- Cost: V8 caches the formatter for `toLocaleString(locale)` with no options. With an options object it builds a new
  ICU formatter on each call: 19 us per call against 0.27 us for the `toLocaleString('vi-VN')` / `('en-US')` calls it
  replaces (70x).
- Where it grows: the cost is O(calls per render). Most call sites format 1 to 4 numbers per render (DrillRun header,
  StudyTab, MultiPushFold, TourneyRun blinds, PlayMini stacks, DrillFeedback EV rows), which comes to under 0.1 ms.
  The exception is **`CustomDrills.tsx:201`**: it calls `drillSummary(d)` for each saved drill, and each call reaches
  `fmtInt` twice (`customDrill.ts:245` "còn N" and `tournament.ts:734` `fieldLabel`). At `DRILLS_MAX` = 100 drills,
  one list render costs 4.2 ms, up from 0.39 ms. On a phone about 4x slower that is about 17 ms, so one dropped frame
  each time the list renders (load, save, delete). The cost stays bounded, because `DRILLS_MAX` caps the list and the
  list is not rendered while the Builder is open. It does not affect any 13x13 grid or per-cell path: no grid or table
  cell calls these helpers.
- The same trap applies to any future per-row use, for example a payout table of up to `MAX_CUSTOM_PLACES` = 10,000
  rows, which would cost about 190 ms.
- Proposed fix (local, safe): cache one formatter per decimals count. In the bench, `nf.format(x)` gives the same
  text as `toLocaleString('en-US', { maximumFractionDigits: d })` for 100,000 values plus -0, NaN, ±Infinity, 1e21,
  0.005, 2.675 and -1234.5678, at 0.35 to 0.45 us per call.
  ```ts
  const NF = new Map<number, Intl.NumberFormat>();
  export const fmtNum = (x: number, d: number) => {
    let f = NF.get(d);
    if (!f) NF.set(d, (f = new Intl.NumberFormat('en-US', { maximumFractionDigits: d })));
    return f.format(x);
  };
  ```
  With this fix, `format.customDrills.list100` should drop back to about 0.4 ms. All three new budgets would then pass.

### F-2 (Info): DrillFeedback has no headroom left
- At 98.9% of its gzip budget (2.87 of 2.9 KB) and 98.3% raw, the next copy change will fail it. CLR-1 adds 92 B gz:
  verdict copy and the `fmtBuyIns` / `pctShare` buy-in line. The chunk is lazy and prefetched when the first spot is
  shown, so it is off the first-paint path.
- I do not propose a re-base in this round. If the next change needs one, document it in `budgets.json`, as the
  earlier T-A re-base was. The cheaper alternative is to move the ICM buy-in sentence builder into the lazy
  `drillReport` / `drillField` code that the chunk already imports.

### F-3 (Info): first-paint `index.js` +230 B gz
- `tournament.ts`, `icm.ts` and `drill.ts` are in the entry chunk, and they now import `fmtInt` / `fmtNum` and the
  new `spotTableLabel` / `stageLabelOf`. The `format` chunk shrank by 72 B in exchange. The entry chunk is at 96% of
  its 88.5 KB budget, so this is fine.

## Optimizations done
None in product code: the scope forbids changes outside `bench/`. Bench changes:
- New `bench/format.bench.ts`. It records per-call cost of the format helpers, the cost of rendering 100 saved custom
  drills, and the proposed cached-formatter variant. The variant is checked to give identical text, and the bench
  throws if it does not. The bench runs on origin/main too, using a fallback to the old call.
- `bench/budgets.json`: `_doc_clr1` and budgets `format.fmtInt.us` 1, `format.fmtBuyIns.us` 1,
  `format.customDrills.list100` 2 ms. All three fail on CLR-1 today and pass with the F-1 fix.
