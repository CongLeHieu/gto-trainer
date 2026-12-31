# Performance: improve-loop cycle-2026-12-31 (dogfood step)

Scope: all of `npm run bench` (core, postflop, drillPreflop, tourneyRun, app, tourneyRun.app) on `main` @ e268608,
plus a production check of https://gto-trainer-hazel.vercel.app. No product code changed. Host: QA container, 4 vCPU,
Node 22.23, load 0.0-0.3 during the runs. `host.cpu.control` 143 ms (B-44b 128 ms, so the host is about 12% slower).
Raw results are in `qa/reports/cycle-2026-12-31/bench-results.json` (from `node bench/check.mjs cycle-2026-12-31`).

"Previous" is the latest committed value for each id: core/preflop from B-44b (2026-12-23), postflop from P4-1,
tourneyRun and app from T-7 (2026-12-24). No round between 2026-12-24 and today committed `bench-results.json`,
so all the work merged since then (UX-3, B-18/B-68, B-46, T-8/T-9/T-11, realism-1..3, P4-2/P4-3) shows up here at once.

## 0. Bench harness repairs (bench/ only)

- **`npm run bench` failed in this checkout.** `node_modules` was missing `@fontsource/phudu` (added by UX-3), so
  `vite build` failed. `npm ci` fixed it; the lockfile is unchanged.
- **`bench/app.bench.mjs` and `bench/tourneyRun.app.mjs` stopped working at UX-3.** They still clicked
  `nav button` "Ranges" / "Trainer", which UX-3 (2026-12-25) replaced with the five-section navigation. So there
  have been **no app timings at all since UX-3**. I ported both scripts:
  - `go(page, name)` clicks the view in `.section-nav` when it is already visible. To reach a different section, it
    takes a history step to the view (`pushState` + `popstate`, the same as the browser's Back/Forward in
    `places.ts`).
  - The tab check now reads `.section-nav [aria-current="page"]`. The tourney run opens through "Chơi" → "Chơi cả giải".
  - My first port clicked the section button and then the view. That doubled every `app.tab.*.tti` (for example
    Trainer 83 ms, PushFold 63 ms) and pushed `app.ranges.import.preflop` to 826 ms. The cause was that the section
    first mounts its entry view, which was a cost of the bench, not a product regression. See F-2 for the part that
    is real.
- `app.drill.satellite.next.1s` timed out once (120 s spot wait) in 3 runs. I played 30 hands at the 1 s cadence on
  the same build in a standalone probe and could not reproduce it. Treat it as flaky and watch it.

## 1. Benchmarks

### Budget failures (20)

| id | value | budget | previous | delta | cause |
|---|---|---|---|---|---|
| bundle.TourneyRun.js (raw / gz) | 38.03 / 14.17 KB | 29.2 / 11.6 | 25.38 / 10.12 | +50% / +40% | realism-1..3: side pots, every turn played, blind schedule. Lazy chunk |
| bundle.TourneyRun.css.raw | 1.09 KB | 1.05 | 0.39 | +178% | same, plus the phone nav bar padding |
| bundle.postflopWorker.js (raw / gz) | 7.41 / 3.48 KB | 6.2 / 2.85 | 5.38 / 2.47 | +38% / +41% | P4-3 action EVs, skew, preflop spots |
| bundle.worker.js (raw / gz) | 10.90 / 4.90 KB | 10.2 / 4.8 | 9.86 / 4.49 | +10.5% / +9% | new request kinds (exploit, limp) |
| bundle.pkoRatio.js (raw / gz) | 2.34 / 1.33 KB | 1.75 / 1.1 | 0.77 / 0.54 | +205% / +145% | Rollup put more shared code (FgsSelect and others) in this chunk |
| bundle.Glossary.js (raw / gz) | 12.24 / 5.21 KB | 11.6 / 5.1 | 10.24 / 4.49 | +20% / +16% | new glossary terms (copy) |
| bundle.drillFilter.js (raw / gz) | 1.39 / 0.82 KB | 1.2 / 0.8 | — | | T-9 custom drill filters |
| bundle.index.css (raw / gz) | 48.57 / 14.93 KB | 47 / 14.8 | 43.19 / 13.72 | +12.5% / +9% | **first-paint path**: UX-3 navigation and bottom bar |
| preflop.grid.file.max.gzip | 12.87 KB | 12 | 11.79 | +9% | B-46 SB limp tree in the shipped grid |
| preflop.grid.total.raw | 4,448 KB | 4,000 | 3,893 | +14% | same. gzip total 1,152 KB is still within 1,500 |
| postflop.river.wide.s3.r3.spr10.wasmMemory | 3.69 MB | 3.5 | 3.06 | +20% | all-in answers and the second flop c-bet size widen the tree (every wide river solve +12-25% memory) |
| run.hand.finalTable.9max.chipEV.reports | 9.04 ms | 5 | 2.08 | +334% | **only 2 hands sampled** (the realism rules end the chipEV final-table run early) and 8 hero nodes, up from 6. The absolute cost is small: 9 ms inside a 650 ms worker request |
| fgs.N6.hands1 | 4,019 ms | 4,000 | — | | 0.5% over on a host that is 12% slower. ICM code is unchanged since B-18. Noise |

Every bundle failure is a lazy chunk except `index.css`. No timing budget fails.

### Near budget (> 97%)

- `bundle.DrillFeedback.js.raw` 6.00 of 6.05 KB (99.2%)
- `bundle.StudyTab.js.raw` 28.35 of 28.8 KB (98.4%)
- `bundle.HandsTab.js.raw` 27.82 of 28.5 KB (97.6%)
- `fgs.N5.hands2` 27.8 of 30 s (93%)

### Headline values

| id | value | budget | previous | delta |
|---|---|---|---|---|
| evaluator.7card | 6.06 M hands/s | ≥ 4.5 M | 6.42 M | -5.5% |
| equity.2way.hand-vs-range | 1.41 M samples/s | ≥ 1.0 M | 1.49 M | -5.3% |
| equity.6way.ranges | 238 k samples/s | ≥ 180 k | 276 k | -13.6% (host?) |
| pushfold.solve.10bb / 20bb | 1,009 / 1,000 ms | ≤ 1,400 | 814 / 802 | +24% (host?, pushfold.ts unchanged) |
| icm.malmuthHarville.N3 / N6 / N9 | 0.024 / 0.045 / 0.080 ms | ≤ 0.05 / 0.1 / 0.3 | 0.027 / 0.033 / 0.203 | -10% / +39% / -60% |
| icm.exact.N16 | 0.30 ms | ≤ 0.5 | 2.99 | -90% (B-18) |
| icm.finalTable.N9.payouts20000 | 1.19 ms | ≤ 2 | 1.10 | +8% |
| icm.largeField.approx.N1000 | 75 ms | ≤ 120 | 66 | +13% (host?) |
| multiway.solve.9max.chipEV / .pko | 463 / 1,460 ms | ≤ 3,000 | 388 / 1,221 | +20% (host? pushfoldMulti.ts changed, needs A/B) |
| multiway.solve.9max.icm.bubble151 | 350 ms | ≤ 1,000 | 1,111 | -69% |
| multiway.solve.9max.icm.pko.perSeat.left100k | 832 ms | ≤ 2,500 | 2,890 | -71% |
| preflop.solve.9max.60bb.utg | 1,976 ms | ≤ 6,000 | 1,840 | +7% |
| preflop.solve.liveMemory | 8.43 MB | ≤ 16 | 8.37 | +1% |
| postflop.river.wide.s3.r3 | 49 ms | ≤ 150 | 203 | -76% |
| postflop.turn.wide.s2.r1.st60 | 9.75 s, 54.4 MB | ≤ 13 s, ≤ 62 MB | 38.8 s, 53.3 MB | -75% time |
| postflop.flop.narrow | 2.68 s (28.7 ms/it), 20.9 MB | ≤ 4.6 s | — | new |
| postflop.flop.labDefault | 36.5 s (513 ms/it), **278 MB** | ≤ 57 s, ≤ 322 MB | — | new |
| run.hand.nearBubble.9max.icm | 291 ms (max 309) | ≤ 8,000 | 5,047 (max 8,202) | **-94%** |
| app.run.nearBubble.auto.first / next.p90 | 345 / 18 ms | ≤ 8,000 / 8,000 | 14,100 / 8,200 (T-7, failing) | T-7 F-1 resolved |
| app.firstLoad.tti / tbt | 101 ms / 0 | ≤ 300 / 50 | 107 / 0 | -6% |
| app.tab.* tti (Trainer, Ranges, Equity, PushFold, ICM, Study) | 42 / 16 / 34 / 28 / 27 / 36 ms | ≤ 150 | 42 / 45 / 34 / 27 / 31 / 36 | flat |
| app.worker.startup | 8.3 ms | ≤ 50 | 10.1 | -18% |
| app.drill.firstSpot / .bubble | 237 / 224 ms | ≤ 3,000 / 1,500 | 834 / 774 | -72% |
| app.drill.next.icm.1s.p90 | 32 ms | ≤ 500 | 70 | -54% |
| app.ranges.import.preflop | 204 ms | ≤ 500 | 217 | -6% |
| bundle.index.js.prod (raw / gz) | 271 / 86.5 KB | ≤ 283 / 91 | 202 / 67.4 (pre-React 19) | B-79 re-base. 86.5 is 95% of the gz budget |
| bundle.solver.wasm (raw / gz) | 163 / 61.5 KB | ≤ 182 / 67.5 | 76.9 / 31.0 | +112% (flop solver). Lazy |

Production (headless, this container): first load is 860 ms wall clock, 107 KB transferred, 2 requests. Visiting all
five sections transfers 292 KB, with no console or page errors. Flop files are served with brotli
(`hu40-srp-02.json` is 185 KB raw and 87 KB on the wire), `Cache-Control: immutable`.

Regressions over 10% marked "(host?)" are in code that has not changed (pushfold.ts, evaluator, equity) and stay
within the slower host control plus 10%, so they are most likely the host. `multiway.solve.9max.chipEV` (+20%) is in
changed code (pushfoldMulti.ts, about 330 lines). It needs an interleaved A/B against the B-44b commit before anyone
acts on it.

## 2. Findings and top scale risks

**F-1 (High, repo / deploy scale): generated flop sets are committed to git at 75 MB per generation.**
`public/flops/<FLOP_SET_ID>/` holds 560 JSON files: 75 MB raw, 33 MB gzip, 46-185 KB each. They have been
regenerated 4 times so far (T-11a, T-11b, T-11d, ea871be). The repository pack is already 171 MB, and every new
`FLOP_SET_ID` adds about 33 MB of compressed history that can never be removed: `main` is protected, so history
cannot be rewritten. Each Vercel deploy also uploads and stores the whole set.
- Where it breaks: about 25 more regenerations put the repo past 1 GB, where GitHub starts warning. Clones, CI
  checkouts and Vercel builds slow down long before that. The `ignoreCommand` does not help, because data commits
  trigger a build.
- Also: no budget covers the set. `preflop.grid.*` has budgets, but nothing equivalent exists for flops.
- Proposed fix:
  1. Add `flops.file.max.gzip`, `flops.total.gzip` and `flops.total.raw` to the bench, the way `preflop.grid.*` works.
  2. Shrink the format. `hands` is already base64. Quantize the strategies to u8 and drop the JSON wrapper, which
     should give about 2-3x less.
  3. Move the generated sets out of git into a build artifact or object storage (a GitHub release asset fetched at
     build time, or Vercel Blob / Supabase Storage), keyed by `FLOP_SET_ID`. Check this against the 1 GB free
     storage tier: one set is 33 MB gzip.
  4. Until then, regenerate only when the solver output really changes.

**F-2 (Medium, UX latency, introduced by UX-3): "Tra cứu" opens on "Lời giải", whose auto-solve keeps the shared
worker busy after the user leaves.**
`src/components/StudyTab.tsx:38,104-111`: the solve is module-level, kept while unmounted, and starts on mount through
`useAutoSolve`. UX-3 (`places.ts` `entryOf`) makes Study the first view of "Tra cứu". So on a first visit, a user who
wants Range, ICM or Equity mounts Study for a moment and starts a solve. Every worker request the user makes next
waits in line behind that solve.
- Measured: "Tra cứu" → Range → "Nạp vào lưới" took 816-823 ms over 4 runs. Opening Range directly takes 204 ms.
  The worker trace shows the `preflop` request answered after the `study` result.
- With ICM or PKO settings, the Study solve takes seconds (study budgets go up to 8 s), and the wait grows with it.
- Proposed fix (one of):
  - Abort the auto-solve when the view unmounts before the result arrives (HandsTab already passes a `signal`).
  - Or defer the auto-solve until the view has been shown for about 300 ms.
  - Or give Study its own worker, like the chart and FGS pools.
  - Then add an app case "Tra cứu → Range → import" to the bench so it stays guarded.

**F-3 (Medium, memory on phones): the Lab flop solve uses 278 MB of WASM linear memory.**
`postflop.flop.labDefault`: 66 M entries, 513 ms per iteration, 36.5 s. Its budget (322 MB) makes this accepted, but
WASM memory never shrinks, so the worker holds about 280 MB until it is terminated. Mobile Safari and low-RAM
Android tabs are often killed around this size.
- Where it breaks: a phone user opens the Lab and solves a wide flop.
- Proposed fix:
  - Gate flop solves in the Lab by an estimated entry count (the tree size is known before solving). Warn or refuse
    above about 100 MB on `navigator.deviceMemory` ≤ 4.
  - Terminate the postflop worker after a flop solve to give the memory back.
  - Longer term: suit isomorphism on the flop and u16-quantized regrets.

**F-4 (Low-Medium, memory growth): the flop-file cache in the bot game has no bound.**
`src/components/playBotRun.ts:82` (`files` Map). Each parsed file stays for the whole page session, at about 0.125 MB
of heap per file.
- One spot is 20-30 files (about 4 MB). The mini-tournament and matches change stacks, crossing up to 22 groups and
  560 files (up to about 70 MB).
- Proposed fix: an `lru(16-32)` like the `exploits` cache below it. Dropped entries are fetched again from the HTTP
  cache (immutable).

**F-5 (Low, bench coverage): the chipEV final-table run bench now samples 2 hands instead of 10.**
`bench/tourneyRun.bench.ts:25`: the realism rules (every turn played, blinds all-in) end the seeded run after 2 hands.
That makes `run.hand.finalTable.9max.chipEV*` medians of 2, and `.reports` fails on noise.
- Proposed fix: pick a seed or stacks that give at least 10 hero hands, or play several runs to collect 10 hands.
  Re-base `.reports`/`.reportReached` after that: 8 hero nodes now instead of 6, and the reached-node report costs
  5.4 ms cold.

**F-6 (Low, process): budgets and the saved baseline went 7 days without a round.**
Twenty budget failures piled up unnoticed because no perf round ran between T-7 (2026-12-24) and this one, and the app
bench had been broken since UX-3. CI runs only the smoke test.
- Proposed fix:
  - Have the developer step of `/improve-loop` run `npm run bench && node bench/check.mjs <round>` (or at least
    `app.bench.mjs` for UI changes) and commit `bench-results.json`.
  - Re-base the lazy-chunk budgets above with written reasons (TourneyRun, postflopWorker, worker, pkoRatio, Glossary,
    drillFilter, TourneyRun.css, the spr10 wasm memory and the preflop grid file max/raw).
  - Do not re-base `bundle.index.css` without trimming. It is on the first-paint path, and UX-2 already set it with
    only about 5% headroom.

**F-7 (Info): the first-paint JS has about 5% headroom left.**
`bundle.index.js.prod` is 86.5 of 91 KB gz. The next feature that imports into the main chunk (rather than a lazy
view) will fail it. Keep new views (Play*, TrainingPlan) lazy; they already are.

Supabase: there is no new unbounded growth. The new tables (`custom_drills`, `preflop_decisions`) have
`(user_id, created_at/updated_at desc)` indexes, `.limit()` on every read, and a per-user cap of 5,000 rows enforced by
a trigger. `db.ts:254` filters JSON (`spot->>replay`) after the user index, so its cost is bounded by the per-user cap.

## 3. Optimizations done

None in product code (this step allows no code changes). The only edits are the harness repairs in §0
(`bench/app.bench.mjs`, `bench/tourneyRun.app.mjs`) and this report.
