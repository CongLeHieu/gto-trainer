# Fixer — P3-1a (B-42) QA findings

Worktree `/home/user/wt-P3-1`, branch `feat/P3-1-preflop-solver`. Nothing is committed. Inputs: `poker-critic.md`,
`reviewer.md`, `tester.md`, `performance.md` (this folder).

## New numbers (8-max, BB ante 1bb, open 2bb, chipEV, shipped solver)

`npx vite-node qa/scripts/pc-P3-baseline.ts 20,25,40,60 bb` (the critic's script, now running the shipped model):

| BB defence (call + 3-bet + jam) | vs UTG | vs HJ | vs CO | vs BTN | vs SB |
|---|---|---|---|---|---|
| 20bb | 37.7 | 53.0 | 59.4 | **64.1** | 61.7 |
| 25bb | 39.2 | 54.5 | 60.4 | **65.4** (call 46.7 / 3-bet 0.0 / jam 18.6) | 61.0 |
| 40bb | 44.1 | 60.4 | 63.2 | **70.3** | 65.7 |
| 60bb | 43.1 | 59.6 | 64.7 | **71.9** (call 57.8 / 3-bet 13.1 / jam 1.0) | 66.3 |

Before the fix, every cell was 98–100%.

| RFI % (jam %) | UTG | UTG+1 | LJ | HJ | CO | BTN | SB |
|---|---|---|---|---|---|---|---|
| 20bb | 15.7 | 17.4 | 21.1 | 25.2 | 31.0 (0.5) | 41.0 (2.5) | 60.2 (27.5) |
| 25bb | 17.1 | 19.7 | 22.4 | 27.1 | 31.9 | 41.2 (0.9) | 60.5 (17.0) |
| 40bb | 19.5 | 21.9 | 26.1 | 30.2 | 36.1 | 47.6 | 61.8 (1.4) |
| 60bb | 19.0 | 21.5 | 25.1 | 29.9 | 37.7 | 49.4 | 63.5 (0) |

- BB vs BTN at 25bb, EV of call vs fold: 72o −0.38, 32o −0.34, T2o −0.30 (all fold 100%); K2o +0.34 and A2o call.
- Reshoves over an open at 60bb: BB vs BTN 1.0%, BTN vs CO 0.0%, SB vs BTN 2.3%.
- These numbers match the poker-critic's prototype within ±1.4 points; the difference comes from the alternating
  updates, which find a different 0.002 bb equilibrium.

## Findings

| ID | Status | Files changed | Test |
|---|---|---|---|
| P-1 BB defends ≈ 100% (ship blocker) | **fixed**: logit realization exactly as specified. GAMMA 2.3 with γ = 1 + depth·(GAMMA − 1); SPR_NONE 0, SPR_FULL 3; role factors and δ unchanged. `gamma` added to `RealizationModel`, `REALIZATION` and (through `model(g)`) `preflopKey`. New `stretchEquity` | src/lib/preflop.ts, docs/PREFLOP.md §2.1 / §5.4 / §6, docs/PARITY.md | tests/p3-preflop.test.ts: the `it.fails` test is replaced by a band test, BB vs BTN in [55, 78] at 20 / 25 / 40 / 60bb and above BB vs UTG; 72o / 32o / T2o fold ≥ 95%; stretch identities; realization-off test with `gamma: 1`; SPR ramp |
| P-2 BB-only flats must be named | **fixed**: `flats: 'bb'` kept. The critic's flat sentence is in "Vì sao xấp xỉ?". A `.pf-notice` appears on every non-BB "Gặp open raise" node ("{HERO} không có lựa chọn call…"). The deviation is recorded in PREFLOP.md §1.3 | src/components/PreflopStudy.tsx, docs/PREFLOP.md §1.3 / §4.6 | p3-tester.cjs checks the panel text |
| P-3 60bb reshoves with small pairs / suited connectors | **fixed at 60bb** (by P-1); panel line on post-3-bet truncation added. The 40bb remainder (BB jams 14.8% vs BTN) is **deferred to B-44**: it comes from the post-3-bet truncation, not from P-1 | PreflopStudy.tsx, docs/BACKLOG.md | p3-preflop.test.ts: 60bb reshove ≤ 2% for BB vs BTN and BTN vs CO, **≤ 3% for SB vs BTN** (see "Bands" below) |
| P-4 "Vì sao xấp xỉ?" misstated the model | **fixed**: the first bullet is replaced with the critic's wording (stretch, IP ×1.05 / OOP ×0.88, full effect at SPR ≥ 3). The "BB defend có thể quá rộng" sentence is dropped. The badge tooltip (`WHY`) is updated too | PreflopStudy.tsx, PREFLOP.md §4.6 | p3-tester.cjs (×1.05, ×0.88, "kéo giãn", truncation line, no "BB defend có thể quá rộng") |
| P-5 small 3-bets rare at 20–25bb | **deferred → B-44** (2.5× IP at ≤ 40bb, UI hint, 25bb knife-edge comment) | docs/BACKLOG.md | — |
| P-6 RFI vs references, SB raise-only | **deferred**: notes in BACKLOG under B-46 (SB notice line) and B-47 (UTG 40–60bb ~1–3 points wide). With P-1, all positions are within the reference bands except that UTG | docs/BACKLOG.md | — |
| P-7 15bb parity | no action (the critic confirms 0 band violations with P-1). Parity tests kept green, see R-4 | — | — |
| P-8 copy | **fixed**: node label "Open (RFI)" (as the Trainer's "RFI"), title "{HERO} open (RFI) — {S}bb — chipEV", "hỗn hợp: N loại tay", "equity all-in, chưa tính hiện thực hoá". Smoke regex and tester scripts updated | src/lib/preflopStudy.ts, PreflopStudy.tsx, qa/scripts/smoke.cjs, p3-tester.cjs, p3a-tester-*.cjs, bench/app.bench.mjs | p3-preflop-study / p3-edge tests updated; p3-fix.test.ts (title, "loại tay") |
| Critic Ideas 1–5 | **deferred** → B-49 (break-even display, realization-off toggle, calibration hook), B-43 (sanity dashboard), B-47 (IP-flat penalty) | docs/BACKLOG.md | — |
| R-1 Huỷ does not stop the running solve | **fixed**: new `src/components/latestSolve.ts` (`latestSolver` + `useAutoSolve`), used by both StudyTab and PreflopStudy. One AbortController is shared by every request in flight or queued since the channel was last idle; Huỷ aborts them all | src/components/latestSolve.ts (new), PreflopStudy.tsx, StudyTab.tsx, src/lib/compute.ts (`onStart` option, exported `ComputeRequest`) | browser: p3a-tester-explore "Huỷ (queued request)", p3a-tester-probe-stale 3/3, smoke Huỷ |
| R-2 hero change resets the opener | **fixed**: `keepOpener(n, choice, heroFromBb)` keeps the picked opener while it still acts before the new hero | src/lib/preflopStudy.ts, PreflopStudy.tsx | tests/p3-fix.test.ts (same opener and key for BB → BTN / HJ / SB; fallbacks) |
| R-3 / T-1 / T-2 wrong cancelledKey, stale status | **fixed**: `cancelledKey = running.key`. Status and Huỷ are shown only when `running.key === key`. On a cache hit, a request for a left spot that is still queued is cancelled (`computeLatest` cancel + `onStart` tracking) | latestSolve.ts, PreflopStudy.tsx | p3a-tester-probe-stale.cjs 3/3 (was 1/3): no "Đang giải…" on a cached spot, no Solve button after Huỷ |
| T-3 / F-5 superseded solve keeps running | **fixed for queued requests** (cancelled on a cache hit; a newer request already replaces a queued one). A solve that has **started** finishes and lands in the cache, as documented. Aborting it restarts the worker and drops every cache (F-4). Proper fix = cooperative cancellation → **B-44 note** | latestSolve.ts, BACKLOG.md | p3a-tester-probe-stale (BTN after superseded UTG+1: 674 ms, was 1,469 ms, mostly from the faster solver) |
| R-4 / F-1 worst-case solve time | **fixed**. F-6 (a) derived complements, (b) fused `sums` (one pass, 2 or 3 tables), plus **alternating CFR+ updates**. Worst case found: 9-max classic 0.5bb 19bb UTG, 1,800 it / 6.5 s → 370 it / 0.75–1.2 s. A scan of 270 worst-case sub-games peaks at 480 iterations. The HU budget is **not** re-based (HU 40 / 50bb: 113 / 166 ms vs 500). F-6 (c) Float32 tables measured and **rejected**: no gain, EVs moved by up to 5e-5 bb | src/lib/preflop.ts, bench/core.bench.ts (`preflop.solve.9max.19bb.classic.utg`), bench/budgets.json | tests/p3-fix.test.ts: golden output written by the pre-speedup solver (`tests/fixtures/p3-preflop-golden.json`, 4 sub-games at fixed iterations, simultaneous mode), frequencies within 1e-8 and EVs within 1e-6 (measured max 6e-10 / 5e-8, i.e. the fixture's rounding); alternating vs simultaneous converged on 3 sub-games (ranges within 1 point, played-action EVs within 0.1bb, fewer iterations) |
| R-5 empty share table read | **fixed**: `sums` treats a table shorter than 169² as 0 (no out-of-bounds NaN) | src/lib/preflop.ts | covered by the golden test (flats 'bb' and 'all' cases). There is no input that triggers it today |
| R-6 duplicated code | **fixed**: `foldThrough` / `equityVs` use `study.ts callProb` / `vsRange`; the solve / abort / auto-solve logic is in `latestSolve.ts`, shared by both views. The preflop vs pushfoldMulti CFR code is left alone, as the reviewer advised | preflopStudy.ts, latestSolve.ts, StudyTab.tsx, PreflopStudy.tsx | existing equity tests (p3-preflop realization-off EV, p3-preflop-study) |
| R-7 / T-5 push/fold link from "Gặp open raise" | **fixed**: the link is hidden on vsRaise nodes. The note keeps its first sentence. PREFLOP.md §4.5 updated | PreflopStudy.tsx, smoke.cjs, p3a-tester-explore.cjs, p3a-tester-mobile.cjs | smoke (no link facing a raise, link facing all-in), explore |
| T-4 "−0.00bb" in red | **fixed**: `shownEv` rounds to 2 decimals (−0 → 0), as study.ts `signed`. `fmtEvBb` and the ok / error colour use the shown value | preflopStudy.ts, PreflopStudy.tsx | tests/p3-edge.test.ts (now green), p3-fix.test.ts; p3a-tester-probe-zero: 0 rows |
| T-6 "★ tốt nhất" clipped at 390px | **fixed**: at ≤ 480px the detail table uses 13px text, wrapping headers and 4/5px padding | src/components/preflop.css | p3a-tester-mobile.cjs new check: table right 357 = box right 357 |
| F-2 benches | already added by perf; 19bb classic case added (above) | bench | — |
| F-3 allocation churn (optional) | partly: the per-call `[w, wWin, wTie]` array literals in `sums` are gone. liveMemory 0.84 MB, peakMemory 9.0 MB | preflop.ts | — |
| F-4 Huỷ drops every cache | **deferred → B-44** (cooperative cancellation) | BACKLOG.md | — |
| F-7 canonical keys | **deferred → B-43** | BACKLOG.md | — |
| F-8 / F-9 1b format, budget, lazy EV recompute | **deferred → B-43** | BACKLOG.md | — |
| F-10 pushfoldMulti chunk at 97% | **fixed**: positions, chip accounting and combo-pair tables moved to `src/lib/chips.ts`, re-exported by pushfoldMulti. The preflop solver no longer imports the push/fold chunk: `bundle.pushfoldMulti.js` 12.82 / 5.83 → 11.07 / **5.16 KB** (86%). New `bundle.chips.js` (2.00 / 0.97) budget 2.3 / 1.15. `bundle.display.js` budget 0.35 / 0.3 | src/lib/chips.ts (new), pushfoldMulti.ts, preflop.ts, bench/budgets.json | all pushfoldMulti / p3 tests unchanged and green |
| F-11 | info, no action | — | — |

### Bands
- **SB vs BTN 60bb reshove: ≤ 3%, not 2%.** The critic proposed ≤ 2% for all three spots. Its own measurement with this
  model is 2.4% for SB vs BTN, and the shipped solver gives 2.3%. The SB may not flat, so a few more hands go to the
  jam. BB vs BTN and BTN vs CO keep ≤ 2%.
- **Push/fold parity (§5.1).** The existing test is unchanged and passes. It now runs with `updates: 'simultaneous'`,
  because that is the same algorithm as `solveMultiPushFold`, so the iterates match.
  - The shipped alternating solver reaches another 0.0002 bb equilibrium. On it, per-class freq of near-indifferent
    hands at rarely-reached nodes differs by up to 0.13, for example KTs with a 0.067bb margin.
  - It gets its own new test: push / call ranges within 1 point, push EVs within 0.02bb, classes with |margin| ≥ 0.25bb
    within 0.02.
  - No existing band was widened. The 15bb parity band and every §5.4 band pass unchanged.

### New tests
- `tests/p3-fix.test.ts` (11 tests) with `tests/p3-golden-cases.ts` and `tests/fixtures/p3-preflop-golden.json`
  (160 KB). The fixture comes from `qa/scripts/fx-p3-golden.ts`, run on the solver before the speedups.
- `tests/p3-preflop.test.ts`: 5 new or changed tests (bands, folds, reshoves, stretch, alternating parity).

### Helper scripts (qa/scripts)
- `fx-p3-timing.ts`: iterations / time of worst cases.
- `fx-p3-scan.ts`: the 270-case scan.
- `fx-p3-altcmp.ts`: alternating vs simultaneous.
- `fx-p3-golden.ts`: writes the fixture.

### Not done / notes
- `preflop.equities.8max.utg` (informational, worker, once per solve) went from 2.5 to 4.6 ms, because `vsRange` /
  `callProb` look up `matrixTables` per class (R-6 reuse). Still negligible.
- `bundle.PreflopStudy.css.raw` is 1.27 / 1.30 KB. That is 97.7%, which triggers a "near budget" warning. The T-6 rule
  was already compacted. The next preflop.css change will need a re-base.
- `computeLatest`'s new `onStart` has no unit test: there is no worker test harness. It is covered by the browser
  probes.

## Check results
- `npx tsc -p .`: pass.
- `npm test`: pass, 43 files / 716 tests, including `tests/p3-edge.test.ts` (17/17; the T-4 test is now green).
- `npm run build`: pass.
- Browser runs against `npx vite preview --port 4177`, base URL as the first argument:

  | Script | Result |
  |---|---|
  | smoke.cjs | 137/137 |
  | b6-tester.cjs | 79/79 |
  | ta-tester.cjs | 41/41 |
  | tb-tester.cjs | 56/56 |
  | p3-tester.cjs | 31/31 |
  | p3a-tester-matrix | 175/175 |
  | p3a-tester-stacks | 95/95 |
  | p3a-tester-explore | 41/41 |
  | p3a-tester-probe-stale | 3/3 (was 1/3) |
  | p3a-tester-probe-zero | 1/1 (0 "−0.00bb" rows) |
  | p3a-tester-mobile | 10/10 |

  - Updated expectations, all for intended changes only: "Open (RFI)", "loại tay", no push/fold link facing a raise,
    the new panel wording, and the new T-6 / R-7 checks.
  - The overwritten screenshots were restored with `git checkout`: `qa/reports/B-6/tester-mobile.png` and
    `qa/reports/P3-1a/tester-mobile-{rfi,bb15}.png`.
- `BENCH_PREV=P3-1a-perf npm run bench -- P3-1a-fix`: results are in `qa/reports/P3-1a-fix/bench-results.json`.
  - The first full run found the stale "Mở bài (RFI)" selector in `bench/app.bench.mjs` (fixed) and the CSS budget
    (compacted).
  - The app bench and `check.mjs` were then re-run on the same core results.
  - **1 budget failure: the known B-22 `drill.spot.9max.icm.pko.bubble.p90`** (11.8 s; code not touched).
  - Preflop solve times (median):

    | Bench case | P3-1a-fix | P3-1a-perf |
    |---|---|---|
    | 8-max 25bb UTG | 886 ms | 995 ms |
    | 9-max 60bb UTG | 1,851 ms | 1,951 ms |
    | 8-max 25bb BTN | 179 ms | 338 ms |
    | HU 40bb | 113 ms | 399 ms |
    | 9-max 40bb UTG | 944 ms | 1,937 ms |
    | HU 50bb | 166 ms | 382 ms |
    | 9-max 19bb classic UTG | 1,204 ms | — (new case) |

    In the isolated Node runs the 19bb classic case took 0.75–0.83 s.
  - The "REGRESSION" flags on ICM / settings / payout cases are in code this branch does not touch. Host noise, as in
    the perf report.
