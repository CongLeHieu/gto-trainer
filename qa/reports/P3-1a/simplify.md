# P3-1a simplify: cleanups applied to the P3-1a diff

Branch `feat/P3-1-preflop-solver`, working tree only (not committed). Baseline = commit 3312f5e.
Note: a WIP commit `d47732f` ("simplify cleanups in progress") appeared on the branch while this task was running. I did not make it. It snapshots part of this work, including two temporary scripts (`qa/scripts/_tmp-dump.ts`, `_tmp-sim.ts`). Both are deleted in the working tree, so that deletion needs to be committed.

## Solver output

- **Golden test:** passes. Its fixture had to be regenerated (see item 8). Before any code change, `tests/fixtures/p3-preflop-golden.json` was rewritten by `qa/scripts/fx-p3-golden.ts` from the unchanged 3312f5e solver (alternating updates). The golden test now checks the refactored solver against that output, with the same tolerances as before (freq 1e-8, EV 1e-6, exploitability 1e-8).
- **Full before/after dump:** 6 sub-games, including HU, 9-max classic, `flats: 'all'`, `allowRaise: false` and an iteration cap, plus `preflopEquities`.
  - Every frequency, EV, iteration count and equity table is **bit-identical**.
  - `exploitability` differs only in the last bits (≤ 1e-13 relative, about 1e-16 bb absolute). Item 7 now computes the best response as `SRP + best(later)` instead of `(SRP + later) − later + best(later)`, which drops one floating-point cancellation.

## Applied

| # | Change | Files |
|---|---|---|
| 1 | The preflop worker path no longer loads pushfoldMulti / icm / study. `matrices.ts` gets `withTies` from `./chips` through a **dynamic** import: a static import put chips.ts into `worker.js`, which then went over its 8 KB budget (10.6 KB). `vsRange`, `callProb` and `seatOrder` moved to chips.ts; study.ts and pushfoldMulti.ts re-export them. preflopStudy.ts and PreflopStudy.tsx import `positionLabels`, `TieEquityMatrix`, `vsRange`, `callProb` and `seatOrder` from chips. | chips.ts, matrices.ts, study.ts, pushfoldMulti.ts, preflopStudy.ts, PreflopStudy.tsx |
| 2 | `latestSolver<S extends { key: string }, R>`. `useAutoSolve(key, { blocked, slider, debounceMs, start })` with no `isSolved` (built-in check `st.solved?.key === key`). | latestSolve.ts, StudyTab.tsx, PreflopStudy.tsx |
| 3 | `computeLatest` returns `CancelLatest = (opts?: { ifWaiting?: boolean }) => boolean`. `onStart` is gone. `started` is now local to each call inside computeLatest, and the module-level `started` in latestSolver is removed. One `cancelLatest` handle stays in the latestSolver closure: it is needed to cancel. Behaviour is the same: a queued request for a spot the user left is cancelled, and one already started finishes into the cache. IcmTab and MultiPushFold work unchanged (a plain `cancel()` still drops the result). | compute.ts, latestSolve.ts |
| 4 | `clamp` moved to num.ts (study.ts, chips.ts). There is one node-clamping helper, `nodePositions` in chips.ts, used by `studyNode` and `preflopNode`, and one `RARE_NODE` in chips.ts (`PF_RARE` removed; study.ts re-exports `RARE_NODE`). `signed` moved to format.ts with a `{ forceSign }` option; study.ts re-exports it, and `fmtEvBb` is now `signed(x, 2, { forceSign: true }) + 'bb'`. `settingsHero` moved to chips.ts and now takes `{ seats }`; `settingsHeroPosition` uses it. | num.ts, chips.ts, format.ts, study.ts, preflopStudy.ts |
| 5 | Added `handFocus()` (setHover / select / useFocused) next to `moduleStore`, and `initialSolveState<S>()` in latestSolve.ts. StudyTab and PreflopStudy use both. | moduleStore.ts, latestSolve.ts, StudyTab.tsx, PreflopStudy.tsx |
| 6 | `preflopReport(res, node, eqs?)`: equities come from `eqs` only, and the `m` branch is gone. Tests call `preflopEquities` first. Dropped the assertion that only compared the m path with the eqs path. Kept the check "no eqs → null". | preflopStudy.ts, PreflopStudy.tsx, bench/core.bench.ts, tests/p3-preflop-study, p3-edge, p3-fix |
| 7 | The best response (`brRaise`) is computed only when evaluating `'avg'`. `raiseSum` is split into `srpPart` and `laterPart`; `evRaise` uses `srp + later`, the same arithmetic as before. | preflop.ts |
| 8 | Removed `updates: 'simultaneous'` and its loop body. `allowRaise` stays: the push/fold parity test needs it. See the test changes below. | preflop.ts, tests |
| 9 | `terminalCtx(g, k)` (chip game, posts, sizes) is computed once per solve and passed to `terminalStacks` (new optional last parameter). `preflopSizes` accepts precomputed posts. I chose this over closed forms so that every value stays bit-identical. | preflop.ts |
| 10 | StudyTab wraps PreflopStudy in `LazySlot`, so a failed chunk load or render error shows "Thử lại" instead of breaking the tab. | StudyTab.tsx |
| 11 | `openerRanges(m, res, kind)` builds the fold-through product seat by seat, one pass instead of O(n²). It replaces `foldThrough` / `openerRange`, and `preflopEquities` maps over it. The products are computed in the same order, so the result is identical. | preflopStudy.ts, tests/p3-preflop.test.ts |

### Test changes for item 8 (the golden and R-4 tests used `updates: 'simultaneous'`)

- **Golden test** (`tests/p3-fix.test.ts`): now runs the default (alternating) solver against the regenerated fixture. The original fixture (simultaneous solver before the F-6 speedups) is still in git history, and `fx-p3-golden.ts` documents this.
- **R-4 test** (alternating vs simultaneous):
  - The simultaneous solver's converged results at 3312f5e (iterations 250 / 440 / 510; range % per action; EVs where it plays an action ≥ 5%) are frozen in the new `tests/fixtures/p3-preflop-simref.json` (28 KB), written by the new `qa/scripts/fx-p3-simref.ts` (its usage comment explains how to rerun it from 3312f5e). The cases are in `tests/p3-golden-cases.ts` (`SIMREF_CASES`).
  - The test compares with the same tolerances as before (range within 1 point, EVs within 0.1 bb) and asserts fewer iterations.
  - I first tried a 4× tighter target as the reference instead. It failed (ranges up to 1.6 points apart), so the frozen reference is the faithful rework.
- **Push/fold parity** (`tests/p3-preflop.test.ts`):
  - The simultaneous-iterate test with tight per-class parity is merged into the alternating tolerance test, which already existed.
  - That test now also checks the action set (`fold` / `allin`, no raise nodes) and the call per-class frequency for clear decisions (margin ≥ 0.25 bb, tolerance 0.05; measured worst 0.021).
- **New `tests/p3-simplify.test.ts`:**
  - `computeLatest` with a stubbed Worker: a waiting call is cancelled by `{ ifWaiting }` and never sent; a running one is not; a plain cancel drops the result.
  - `nodePositions`, `settingsHero`, `signed({ forceSign })`, `clamp`.
- **New test in `tests/p3-preflop-study.test.ts`:** `openerRanges` equals frequency × Π callProb.

## Skipped / deviations

- **Item 3:** the closure-level `cancelLatest` in latestSolver stays: one handle is needed to cancel the queued request. Only the `started` flag and the `onStart` callback are gone.
- **Item 9:** I passed precomputed context instead of closed forms, so that every value stays bit-identical.
- **Exploitability:** not bit-identical (see "Solver output"). It is well within the golden test's 1e-8 tolerance, and iteration counts are unchanged in every case checked.
- **qa/scripts/fx-p3-altcmp.ts:** it still asks for `updates: 'simultaneous'`. I added a header line saying it must be run against the 3312f5e solver.

## Chunk graph (built worker, `dist/assets`)

```
worker.js (7.63 KB) --dynamic--> chips, equity-matrix, equity-ties, preflop, preflopStudy, pushfoldMulti, icm, study
preflop.js       -> chips, num, worker
preflopStudy.js  -> chips, format, worker
chips.js         -> num, worker
study.js         -> chips, format, icm, num, pushfoldMulti, worker
pushfoldMulti.js -> chips, icm, num, worker
icm.js           -> num, worker
```

The preflop request (`preflop` + `preflopStudy` + `getTieMatrix`) loads worker, preflop, preflopStudy, chips, num, format and the two matrix JSONs. It does **not** load pushfoldMulti, icm or study. Before this change, preflopStudy imported pushfoldMulti and study (→ icm), and `getTieMatrix` imported pushfoldMulti.

## Checks

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | 44 files, **720 / 720 passed** |
| `npm run build` | pass |
| Bench size step (`vite build --outDir bench/results/dist` + the bundle-size part of app.bench, compared with budgets.json; the committed `bench/results/*.json` were not overwritten) | 0 failures after re-basing `bundle.chips.js` (see below). `bundle.worker.js` 7.63 / 3.41 KB (budget 8 / 4), `bundle.preflop.js` 12.72 / 5.56, `bundle.preflopStudy.js` 3.99 / 1.99, `bundle.study.js` 7.33 / 3.58, `bundle.pushfoldMulti.js` 11.08 / 5.15, `bundle.StudyTab.js` 24.40 / 8.57, `bundle.PreflopStudy.js` 14.72 / 5.98, `bundle.index.js` 181.88 / 60.98. One "near" warning: `PreflopStudy.css` 1.27 / 1.3 KB (CSS unchanged). |
| `bundle.chips.js` budget | **Raised from 2.3 / 1.15 to 3.3 / 1.6 KB** (1.15x of 2.84 / 1.36), reason written in `bench/budgets.json` `_doc`. The growth is code moved from study / pushfoldMulti / preflopStudy (both of those shrank). New tiny chunks without budgets: `bundle.num.js` 0.14 KB, `bundle.format.js` 0.18 KB. |
| Browser scripts, `vite preview --port 4177` | smoke 137/137 · b6-tester 79/79 · ta-tester 41/41 · tb-tester 74/74 · p3-tester 31/31 · p3a-tester-explore 41/41 · p3a-tester-matrix 175/175 · p3a-tester-mobile 10/10 · p3a-tester-probe-zero 1/1 · p3a-tester-stacks 95/95 · p3a-tester-probe-stale 3/3 in 2 of 4 runs (see below) |
| p3a-tester-probe-stale "superseded solve is stopped" | Flaky timing check (wall < BTN solve + 0.5 s). It depends on whether the superseded UTG+1 solve had already started; that is the documented T-3 / B-44 behaviour, where a started solve finishes into the cache. This tree: 645 / 642 ms pass, 736 / 1255 ms fail. **Same flakiness on a build of 3312f5e** (port 4178): 629 ms pass, 759 / 715 / 727 ms fail. Not a regression. |
| Screenshots | The scripts overwrote `qa/reports/B-6/tester-mobile.png` and `qa/reports/P3-1a/tester-mobile-{bb15,rfi}.png`; all three were restored with `git checkout`. |
