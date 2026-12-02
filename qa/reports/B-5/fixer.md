# B-5 fixer report (feat/B-5-study, worktree /home/user/wt-B-5)

Inputs: `qa/reports/B-5/tester.md`, `reviewer.md`, `poker-critic.md`, `performance.md`. Nothing is committed.

Duplicates merged:
- R-1 and P-2: unreachable or rare call nodes.
- R-2, F-2 and F-3: a key change aborts the solve and empties the worker caches.
- R-6 and the B-3 P-2 rule: bounty comparison with uniform stacks.
- The tester's note about stacks above 20bb.

## Findings

| ID | Sev | Status | Files changed | Test / check |
|---|---|---|---|---|
| R-1 + P-2 | major | **fixed** | `src/lib/pushfoldMulti.ts`, `src/lib/study.ts`, `src/components/StudyTab.tsx`, `src/styles.css` | `tests/b5-fix.test.ts` (reviewer's 4-handed repro, critic's gg PKO example, normal node); `qa/scripts/fx-B5-ui.cjs` |
| P-1 | major | **fixed** | `src/lib/study.ts`, `src/lib/worker.ts`, `src/components/StudyTab.tsx`, `bench/core.bench.ts` | `tests/b5-fix.test.ts` (bands, tight-target solve); `fx-B5-ui.cjs` |
| P-3 | major | **fixed** (call nodes); open-node break-even deferred | `src/lib/pushfoldMulti.ts`, `src/lib/study.ts`, `StudyTab.tsx` | `tests/b5-fix.test.ts` (HU pot odds 45%, ICM > chipEV on an SNG bubble); smoke |
| T-1 | major | **fixed** | `StudyTab.tsx` | `qa/scripts/b5-tester-probe-pko.cjs` (now consistent); new smoke step |
| P-4 | minor | **fixed** | `src/lib/study.ts`, `StudyTab.tsx` | `tests/b5-fix.test.ts` (chip leader < table average, `formatDiff` format) |
| P-5 | minor | **fixed** | `src/lib/study.ts`, `StudyTab.tsx` | `tests/b5-fix.test.ts`; smoke and b5-tester updated |
| P-6 | minor | **fixed** | `src/lib/study.ts`, `StudyTab.tsx` | `tests/b5-fix.test.ts`; `fx-B5-ui.cjs` |
| P-7 | minor | **fixed (documented)**; changing the default bounty units is deferred | `StudyTab.tsx` | — |
| R-2 / F-2 / F-3 | minor / High | **fixed** | `StudyTab.tsx` | `fx-B5-ui.cjs` |
| R-3 | minor | **fixed** | `StudyTab.tsx` | reasoned; b5-tester debounce and Huỷ steps pass |
| R-4 | minor | **fixed** | `StudyTab.tsx` | `fx-B5-ui.cjs` |
| R-5 | minor | **fixed** | `StudyTab.tsx` | `fx-B5-ui.cjs` |
| R-6 | minor | **fixed** (disable and explain) | `src/lib/study.ts`, `StudyTab.tsx` | `tests/b5-fix.test.ts`; smoke and b5-tester updated |
| F-1 | Medium | **fixed** | `src/lib/study.ts` | `tests/b5-fix.test.ts` (same values as `bubbleFactor`); bench `study.report.9max.icm.cached.utgOpen` 0.75 ms ≤ 25 |
| F-4 | Low | **fixed** | `StudyTab.tsx` | b5-tester slider step |
| F-5 | Low | **fixed** (one direction) | `src/lib/worker.ts` | b3-tester passes |
| Tester note: stacks > 20bb | minor | **fixed** | `StudyTab.tsx` | `fx-B5-ui.cjs` |
| F-6 | Low | deferred | — | Measured fine today (TBT 0); only needed if hover cost grows. |
| F-7 / F-8 | Info | deferred | — | — |
| Critic "Ideas" | — | skipped | — | Per the instructions. |

## Details

### Unreachable and rare call nodes (R-1, P-2)
- `MultiEvs` now also carries the unrounded strategies (`pushRaw`, `callRaw`). It also carries `outcome[k][j]`: the utilities of j when j wins, j loses, or they tie.
- `studyReport` adds three fields:
  - `nodeReach`: P(the opener shoves and everyone in between folds), given that the action folded to the opener. It is computed from the unrounded strategies.
  - `rare`: true when `nodeReach < RARE_NODE` (0.1%).
  - `responders`.
- At a call node, `villainRange` is now the opener's range at the node. The weight of each class is P(shove h and the players in between fold), rounded to 3 decimals. The equity is computed against that range.
- The reviewer's repro gives `nodeReach = 0`. The critic's gg PKO example gives `nodeReach < 0.001`.
- On a rare node the UI shows "Tình huống không thể xảy ra / rất hiếm ở cân bằng …" instead of the grid, summary, detail and borderline list. In compare mode the diff grid is hidden.
- Open nodes are never flagged. Each opener sub-game is solved given that the action folds to it.

### Mixing noise (P-1)
- Study solves now use `STUDY_SOLVE`: target 0.0002 and at most 3000 iterations, like the Nash charts. The bench uses the same options.
- Each cell is shown according to its EV difference (`evBand`):
  - |ΔEV| < 0.05bb: hatched and marked "≈ hoà EV". The cell shows the solver's %.
  - Otherwise the pure action.
- The aria-label and the detail table follow the same rule. The summary counts "x tay shove, y ≈ hoà EV (hỗn hợp), z fold".

### Break-even equity and hero chips (P-3, P-4)
- `breakEven` at a call node = (average EV(fold) − U(lose)) / (U(win) − U(lose)), computed from the solver's own outcome utilities (bounty included).
  - In chipEV this is exactly the pot odds.
  - The SNG-bubble test confirms that the ICM value is higher than the chipEV value.
- The summary shows "equity cần để call ≈ X%". The ICM explanation leads with "chipEV X% → ICM Y% (+Z điểm %)". Bubble factor and risk premium are now secondary ("Thông tin phụ").
- `heroChipValue` is the central difference of the hero's ICM $EV for ±1bb.
- ICM differences read "(≈ +a bb chip TB bàn; ≈ +b bb chip hero)". The assumptions note explains both units.

### Settings and state consistency (T-1, R-5, R-6)
- The radios, the slider and the bounty checkbox are driven by `effectiveChoice`. `update()` writes the effective choice back.
- "Theo thiết lập" shows the settings seat and its position, plus "→ X" when the solved position is clamped.
- Switching to "Facing shove" no longer forces the BB. A `null` (settings) hero stays `null`, so Open → Facing → Open does not drift.
- New `bountyCompareAvailable`. The bounty compare button is disabled with uniform stacks, with a tooltip and a note. When the compare was already selected, it falls back to one solve.

### Performance (F-1 to F-5, R-2, R-3)
- The bubble-factor matrix and the hero chip values are cached per solve in a `WeakMap` keyed by the result object. The worker's `studySolved` entry carries them.
- `solve()` no longer aborts on a key change. All requests between two idle moments share one `AbortController`. "Huỷ" aborts both the running solve and the queued one. Otherwise `computeLatest` queues the latest spot, and it is answered from the cache.
- Manual Solve clears the pending auto timer. Both the timer and `solve()` read the live store, so a key already running is not started twice.
- The debounce (200 ms) applies only to the stack slider. Other changes start after 0 ms.
- `pushfoldMulti` requests are served from `studySolved` when the game key matches (EVs are not posted).
  - The Study solve is a superset at a tighter target.
  - The reverse direction is not possible: a Push/Fold solve has no EVs.

### Minor
- R-4: the effective stack of an open node = min(hero, the biggest stack behind).
- P-6: the villain view at an open node has a "Người call" selector with every responder.
- P-7: the assumption that each seat carries 1× the starting bounty is written in the bounty explanation and in the assumptions list.
- With per-seat stacks above 20bb, a warning says the push/fold model loses accuracy.

## Changes to scripts and budgets (intended UI changes)
- `qa/scripts/smoke.cjs`:
  - The pairs borderline list may now be empty, with an explicit message.
  - The bounty compare is checked as disabled with uniform stacks, then compared with per-seat stacks entered in the drawer (then cleared).
  - New T-1 check.
  - Smoke now has 110 checks (was 108).
- `qa/scripts/b5-tester.cjs`:
  - The Ax borderline list may be empty with a message. The sort and threshold checks run on "Tất cả".
  - The bounty compare is checked as disabled with uniform stacks, then run with per-seat stacks.
  - Now 62 checks.
- `bench/budgets.json`: lazy-chunk budgets re-based at 1.15× of the new sizes. The reasons are recorded in `_doc`.
  - `bundle.StudyTab.js`: 23 / 8.6 → 28.8 / 10.8 KB (now 25.0 / 9.35).
  - `bundle.study.js`: 6.1 / 3.1 → 8.1 / 3.9 KB (now 6.9 / 3.4).
- `bench/core.bench.ts`: the study benches use `STUDY_SOLVE`.
- New fixer scripts:
  - `qa/scripts/fx-B5-ui.cjs`: browser checks of the fixes.
  - `qa/scripts/fx-B5-timing.ts` and `fx-B5-cap.ts`: target cost and mixing.

## Final command results
| Command | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass: 23 files, 401 tests (new: `tests/b5-fix.test.ts`, 11 tests) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` (:4173) | 110/110 |
| `qa/scripts/b5-tester.cjs` | 62/62 |
| `qa/scripts/b4-tester.cjs` | 68/68 |
| `qa/scripts/b3-tester.cjs` | 75/75 |
| `qa/scripts/fx-B5-ui.cjs` | 11/11 |
| `qa/scripts/b5-tester-probe-pko.cjs` (T-1) | consistent: uniform radio checked and bounty box unchecked after the stacks are cleared; the box toggles the bounty |
| `BENCH_PREV=B-5 npm run bench -- B-5-fix` | **0 budget failures**. Results in `qa/reports/B-5-fix/`. The first run had one failure, `evaluator.7card`: host noise, evaluator code unchanged, 6.5 M ops/s on the rerun. |

Relevant bench values from the rerun:

| Benchmark | Value | Budget |
|---|---|---|
| `study.report.9max.icm.cached.utgOpen` | 0.75 ms (was ~35) | ≤ 25 |
| `study.report.9max.icm.cached` | 0.22 ms (was 4.4) | ≤ 25 |
| `study.solve.9max.icm.pko.bubble` | 2.3 s | ≤ 8 |
| `study.compare.9max.chipEV-icm.pko.bubble` | 8.6 s | ≤ 11 |
| `app.study.firstSolve` | 1.32 s | ≤ 3 |
| `app.study.compareIcm` | 2.36 s | ≤ 8 |

## Risks / notes
- **Compare cost.** The tight target makes the chipEV + PKO side of a 9-max compare much slower: about 6.5 s, mostly iterations of the bounty game. The compare bench is at 78% of its budget. If that is too slow or flaky, `STUDY_TARGET = 0.0005` (`qa/scripts/fx-B5-cap.ts`) gives 3.9 s, and the display bands come out the same in the measured spots.
- **Push/Fold results depend on the cache.** After the Study tab has solved the same game, the Push/Fold tab may show the Study solve, which is tighter: same ranges within about 0.5pp, and a different exploitability and target.
- **No browser test for R-3.** The manual Solve during the debounce is reasoned only, not exercised in a browser.
- **Unchanged files.** The preview server on :4173 is stopped. The B-3 screenshot that b3-tester overwrote was restored with `git checkout`.
