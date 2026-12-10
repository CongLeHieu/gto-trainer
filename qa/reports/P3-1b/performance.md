# Performance review: B-43 / P3-1b shipped preflop grid (performance-engineer, 2026-12-10)

Branch `feat/P3-1b-preflop-grid` @ `dcc20e0` (worktree `/home/user/wt-P3-1b`). Grid `df9ff312dc`: 189 files, 945
sub-games. Spec: docs/PREFLOP.md §8 (budgets in §8.7). Container: 4 vCPU, Node 22, headless Chromium, preview port 4176.

**Verdict: every §8.7 budget passes.** The only budget failure in the run, `drill.spot.9max.icm.pko.bubble.p90`, was
already failing (B-6 F-1) and comes from code this branch does not touch. No blocking findings. F-1 and F-2 are worth
fixing before or right after merge, because they affect whether the immutable caching can be trusted and verified.

## 1. Benchmarks

`BENCH_PREV=P3-1a-perf npm run bench -- P3-1b-perf` → `qa/reports/P3-1b-perf/bench-results.json` (core from that run;
app section re-run 3 more times for the spread, see below; the saved file has the 4th app run). Columns: this run,
budget, previous (P3-1a-perf), delta vs P3-1a-perf, and the developer's run of the same code (`qa/reports/P3-1b/`).

| benchmark | value | budget | P3-1a-perf | Δ | dev run (P3-1b) | status |
|---|---|---|---|---|---|---|
| host.cpu.control | 104 ms | — | 104 | 0% | 116 | — |
| preflop.grid.file.max.gzip | 11.07 KB | ≤ 12 | — | new | 11.07 | ok (92%) |
| preflop.grid.total.gzip | 1,005 KB | ≤ 1,500 | — | new | 1,005 | ok |
| preflop.grid.total.raw | 3,732 KB | ≤ 4,000 | — | new | 3,732 | ok (93%) |
| **preflop.grid.prefetch.max.gzip** (new, this review) | 61.5 KB | ≤ 70 | — | new | — | ok |
| preflop.grid.decode.ring.b8 | 9.97 ms | ≤ 30 | — | new | 9.49 | ok |
| app.study.preflop.first | 129 ms (4 runs: 129–223) | ≤ 500 | 400 (solve) | −68% | 147 | ok |
| app.study.preflop.first.tbt | 0 ms | ≤ 50 | 0 | — | 0 | ok |
| app.study.preflop.switchStack | 71 ms (4 runs: 71–91) | ≤ 150 | — | new | 70.5 | ok |
| app.study.preflop.offGrid | 258 ms (4 runs: 258–374) | ≤ 4,000 | — | new | 243 | ok |
| app.study.preflop.switchHero | 12.6 ms (4 runs: 12.6–36) | ≤ 150 | 14.1 | −11% | 15.6 | ok |
| bundle.preflopService.js (worker) | 20.13 / 8.46 KB | ≤ 22.7 / 9.6 | 11.98+4.35 / 5.21+2.13 (two chunks) | +1.12 KB gz | same | ok |
| bundle.PreflopStudy.js | 17.87 / 7.15 KB | ≤ 20.1 / 8.0 | 14.61 / 6.02 | +1.13 KB gz | same | ok |
| bundle.PreflopStudy.css | 1.69 / 0.72 KB | ≤ 1.95 / 0.83 | 1.14 / 0.57 | +0.15 KB gz | same | ok |
| bundle.worker.js | 7.63 / 3.46 KB | ≤ 8 / 4 | 7.69 / 3.41 | +1.4% | same | ok |
| bundle.index.js | 182 / 60.98 KB | ≤ 200 / 65 | 182 / 60.80 | +0.3% | same | ok |
| preflop.solve.8max.25bb.utg | 530 ms | ≤ 4,000 | 995 | −47% | 556 | ok |
| preflop.solve.9max.60bb.utg | 1,092 ms | ≤ 6,000 | 1,951 | −44% | 1,098 | ok |
| preflop.solve.9max.40bb.utg | 806 ms | ≤ 6,000 | 1,937 | −58% | 823 | ok |
| preflop.solve.hu.40bb / hu.50bb | 107 / 128 ms | ≤ 500 | 399 / 382 | −73% / −67% | 108 / 130 | ok |
| preflop.solve.liveMemory | 2.08 MB | ≤ 16 | 0.98 | +113% | 0.34 | ok (see note) |
| drill.spot.9max.icm.pko.bubble.p90 | 9,685 ms | ≤ 8,000 | 9,432 | +2.7% | 9,585 | FAIL (pre-existing, B-6 F-1) |

**Noise vs real change.** This branch changes only `preflop*.ts`, `worker.ts`, `PreflopStudy.tsx` and `preflop.css`.
- **Real.** The preflop solve speed-ups (−44% to −73% vs P3-1a-perf, within ±5% of the dev run) come from two changes: the P3-1a fix (alternating CFR+), and this branch's per-γ `stretchedEquities` memo. The bundle deltas are also real (sizes are deterministic).
- **Noise.** Several metrics for unchanged code were flagged "REGRESSION" by check.mjs: equity.2way −31%, equity.6way −13%, icm.report.N9.bubble1501 +60%, icm.tableField.N9.left50000 +71%, drill.report.1000 +127%, drill.generate +77%, and the first-run app tab TTIs +20–100%. All of this is noise. The app tab TTIs fell back to within the dev values on app runs 2–4: Ranges 34–62 ms, Equity 20–43 ms, firstLoad 108–176 ms.
- **The control missed it.** `host.cpu.control` read 104 ms, identical to P3-1a, so it did **not** flag this noise (F-6).
- **liveMemory.** The `preflop.solve.liveMemory` increase is the new γ memo (up to 8 × 228 KB, kept per matrix). It is not a leak, and it is 13% of its 16 MB budget.

## 2. Grid size, compression and caching

**Sizes** (all 189 files; `dist/preflop/` is byte-identical to `public/preflop/`):

| encoding | total | largest file | default file `pf-bb1-ring-o2-s25` |
|---|---|---|---|
| raw | 3,732 KB | 40.5 KB (`pf-cl0.125-9max-o2-s50`) | 38.1 KB |
| gzip -6 (vite preview) | 1,040 KB | 11.45 KB | 10.93 KB |
| gzip -9 (budget basis) | 1,005 KB | 11.07 KB (`pf-bb1-ring-o2-s30`) | 10.56 KB |
| brotli q5 / q11 | 984 / 880 KB | 10.82 / 9.72 KB | 10.27 / 9.36 KB |

There are 27 families (ante × table × open). The largest family, `pf-bb1-ring-o2` / `pf-cl0.125-9max-o2`, is 67.1 KB gz-9 for its 7 stacks.

**First-view download on a grid setting** (budget ≤ 15 KB gz on top of 1a):
- **Measured in Chromium** (Playwright request sizes, gzip-6 + headers): PreflopStudy.js 7.69 + PreflopStudy.css 1.10 + preflopService.js 9.04 + `pf-bb1-ring-o2-s25.json` 11.52 = 29.3 KB.
- **The same set in gzip-9 bodies:** 7.15 + 0.72 + 8.46 + 10.56 = 26.9 KB.
- **1a in gzip-9 bodies:** PreflopStudy 6.02 + css 0.57 + preflop 5.21 + preflopStudy 2.13 = 13.9 KB.
- **Δ = +13.0 KB:** file 10.6 KB + code 2.4 KB, against the ≤ 12 + ≤ 3 KB split. **ok.** With the largest file, +13.5 KB.

**Vercel behaviour** (from the Vercel docs and production observation). I could not check it on a real deployment, see F-1.
- **Compression: yes.** Per "Vercel CDN Compression", `application/json` is on the automatic compression allowlist, and brotli is preferred when the client sends `Accept-Encoding: br`. On production today, `/assets/*.js` comes back with `content-encoding: br`. The grid files are JSON, so the CDN will serve them as br, roughly 880–984 KB total and ≤ 10.8 KB for the largest file. That is below the gzip -9 budget basis.
- **Immutable caching: yes, as configured.** `vercel.json` sets `Cache-Control: public, max-age=31536000, immutable` on `/preflop/(.*)`. Per "Cache-Control headers", when `Cache-Control` is the only cache header, the CDN uses it and forwards it to the browser. Only `s-maxage` / `stale-*` would be stripped, and none is set here. The worker uses plain `fetch()`, so it reads the HTTP cache, and repeat visits make no request at all.
- **Caveat 1.** Immutability is only as safe as the directory name, and gridId is not a content hash (F-2).
- **Caveat 2.** The local `vite preview` sends `Cache-Control: no-cache`, so the header cannot be checked locally.

## 3. Runtime: first view, stack switch, prefetch, memory, decode

**Cold first view.** Fresh browser context → Study tab → "Preflop 15–60bb (xấp xỉ)" → 169 cells. The matrix is warm from the Study tab, and the chunks and file are cold. 3 runs each:
- **Desktop:** 96 / 97 / 111 ms (bench metric, 4 runs: 129–223 ms).
- **Slow 4G + 4× CPU** (CDP; 150 ms RTT, 1.6 Mbps): 807 / 837 / 858 ms.

**Stack switch** (25 → 40bb, prefetched):
- **Desktop:** 67–80 ms. This is mostly React render plus a round-trip to the worker; the decode itself is 5 ms once warm.
- **Slow 4G + 4× CPU:** 133–150 ms. That sits at the budget only because of the 4× CPU throttle, and the budget is defined for desktop.

**Prefetch traffic per first view.**
- **Requests:** exactly the 6 other stacks of the family, sequential.
- **Default family:** 60.6 KB (gzip-6 + headers).
- **Worst family:** 61.5 KB gz-9 (new metric `preflop.grid.prefetch.max.gzip`, budget 70 KB = §8.4).
- **Timing:** on Slow 4G the whole family (viewed file + 6) is in by ~1.5 s after the first grid request. On desktop it takes 60–70 ms.
- **Mobile verdict: acceptable.** ~60 KB per family is about the size of `index.js` gz. Save-Data is honoured, and with the immutable header it is paid once per device per gridId.
- **Two caveats:**
  - Queues of earlier families are not cancelled (F-3).
  - iOS Safari and Firefox do not expose `navigator.connection`, so Save-Data never applies there.

**Worker memory** (Node, `--expose-gc`, heap + array buffers retained):
- **File LRU (32 parsed files):** 1.25 MB in the worst case (the 32 largest files; ≈ raw size, because the base64 strings are kept). One family is 0.23 MB.
- **Sub-game LRU (32 entries):** 7.6 MB for 32 ring sub-games (0.24 MB per entry).
- **γ memo:** ≤ 8 × 228 KB = 1.8 MB.
- **Total:** ≤ ~10.7 MB for the preflop caches. Fine.

**Decode per file** (decodeOpener + evaluatePreflopProfile + remap + equities):
- **Warm, all 945 openers:** median 4.5 ms, p95 9.8 ms, max 18.6 ms (a GC outlier; the bench-style medians of the slowest files are ≤ 10.7 ms). The worst case is ring b = 8 at 40bb, as the spec says. The 15bb files are 6 ms, with no γ-memo thrash.
- **JSON.parse:** ≤ 0.1 ms per file.
- **Cold (fresh process: cold JIT + empty γ memo):** 52–88 ms for the first decode. The second decode is 16–44 ms. The first decode of each new stack after warm-up is 14–24 ms, because of γ-memo misses. The first-view app budget covers all of this (F-4, informational).

## 4. Build time and determinism (`npm run build:preflop`, scratch copies of HEAD)

| jobs | wall | built in | CPU (user) | output |
|---|---|---|---|---|
| 4 | 2 m 22 s | 139 s | 8 m 21 s | byte-identical to the committed `public/preflop/df9ff312dc/` + same `preflopGridId.ts` |
| 3 | 2 m 49 s | 166 s | 7 m 55 s | byte-identical |

- **Budget:** ≤ 20 min with 4 jobs → **ok**, at 12% of the budget. The dev measured 120–148 s.
- **Parallel efficiency:** ≈ 88% with 4 jobs (501 CPU-s over 4 × 142 s).
- **Single-thread equivalent:** ≈ 8.4 min, inside the spec's 7–12 min estimate.
- **Determinism holds across job counts.**

## 5. Repo growth

- **Grid blobs:** 189 blobs, 3,732 KB raw, 1,244 KB as loose zlib objects, **1,039 KB packed** (git pack-objects, window 50; there are few cross-file deltas).
- **Whole repository pack:** `origin/main` 4.76 MB → branch HEAD 5.93 MB (**+1.16 MB, +24%**), almost all of it grid data. Each regeneration after a solver or model change rewrites most bytes, and base64 shifts break deltas. Budget ~1.0–1.1 MB packed per generation in history.
- **Only one generation is committed on this branch.** An earlier intermediate build (`232412f76e`, before P-1) stayed out of git, which is the right practice (F-5 makes it policy).

## Findings

### F-1 (Medium; deploy and verification): Vercel skipped every preview build of this branch, because `ignoreCommand` diffs only the last commit
- **Where:** `vercel.json:7`: `git diff --quiet HEAD^ HEAD -- . ':(exclude)docs' ':(exclude)qa' … ':(exclude)bench'`.
- **What happened:** both pushes of `feat/P3-1b-preflop-grid` ended CANCELED.
  - `dpl_533D9d8…` at f26e355: a docs-only spec commit.
  - `dpl_56Q9rt…` at dcc20e0: a bench + docs commit.
  - The second push carried 14 commits with src/, public/preflop/ and vercel.json changes, but its last commit was docs + bench only. So the PR has **no preview**. The `/preflop` immutable header, br compression and the 189 static files have never been served by Vercel before production.
- **Why production is fine:** a merge commit's `HEAD^` is the previous main, so the production deploy does build.
- **Scenario where it breaks:** any branch whose last pushed commit is docs / QA / bench only. That is the normal shape of this project's branches, because results and notes commits come last.
- **Fix:** `git diff --quiet ${VERCEL_GIT_PREVIOUS_SHA:-HEAD^} HEAD -- …`.
  - Vercel exposes `VERCEL_GIT_PREVIOUS_SHA` (the last successful deployment of the branch) to the Ignored Build Step.
  - If that SHA is missing from the clone, `git diff` exits 128 → the build proceeds, which is the safe side.
- **Before merge:** trigger one preview, for example with a redeploy, and check `curl -sI -H 'Accept-Encoding: br' <preview>/preflop/df9ff312dc/pf-bb1-ring-o2-s25.json`. Expect `content-encoding: br` and `cache-control: public, max-age=31536000, immutable`.

### F-2 (Medium; correctness of the immutable cache): the `/preflop/<gridId>/` directory is not content-addressed
- **Where:** `src/lib/preflopGridBuild.ts:62-63`, `gridIdOf()`. The id hashes only:
  - the 40-iteration probe fingerprint (2 probe sub-games);
  - `PREFLOP_GRID_FORMAT`;
  - the build target and cap;
  - quant;
  - `PF_GRID`.
- **Changes that leave it unchanged:** several changes alter the file bytes without changing any of those inputs:
  - encoder rules in `encodeOpener` / `quantizeRow`;
  - the decoded-exploitability re-solve loop;
  - the stopping rule or the exploitability computation (iteration counts);
  - a P-1-style publication rule that only bites after 40 iterations;
  - anything that affects only sub-games other than the two probes.
- **What CI catches:** it rebuilds just the three HU files of (open 2, 25bb) (`tests/p3-grid.test.ts:248`).
- **Scenario where it breaks:** a developer regenerates under the same gridId and ships. Browsers that cached the old files keep them for up to a year, because `immutable` means no revalidation:
  - layout changed → `decodeOpener` rejects → `gridNote: 'stale'` → an on-demand solve, i.e. seconds instead of ~0.1 s per spot, for a year on that device;
  - layout unchanged → old strategies are served silently.
- **Fix (cheap):**
  - name the directory by a **content hash**: the orchestrator hashes the sorted file names + bytes after writing, renames `<gridId>.tmp` to it, and writes it to `preflopGridId.ts`;
  - keep the fingerprint check in CI for staleness, stored separately, e.g. `PREFLOP_GRID_FINGERPRINT`;
  - the CI test also re-hashes `public/preflop/<dir>`.
- **Effect:** the immutable header is then correct by construction.

### F-3 (Low; network on mobile): prefetch queues of earlier families keep running
- **Where:** `src/lib/preflopService.ts:52-56`. Each grid answer starts a new sequential loop and overwrites `prefetching`. The older loops are not stopped.
- **Measured** (Node, mocked 300 ms fetch): a user tries 5 settings families ~0.5 s apart → 35 fetches / 263 KB gz-9. Up to **3 prefetch chains run at once**, competing with the foreground file on a slow link.
- **Fix:**
  - keep a generation counter, so a loop exits when a newer prefetch started (the files it already fetched stay in the LRU);
  - optionally, order the queue by distance from the current stack (the neighbours first), because the slider moves one step at a time.

### F-4 (Info; budget coverage): `preflop.grid.decode.ring.b8` measures a warm decode
- **What it measures:** the warm case (JIT warm, γ memo warm): 10 ms.
- **What a user actually pays:**
  - the first decode in a fresh worker: 52–88 ms in Node;
  - the first decode of each new stack: 14–24 ms.
- **Gating:** both are covered by `app.study.preflop.first` (≤ 500) and `switchStack` (≤ 150), which stay the gating metrics. No action needed.
- **If wanted:** add an informational cold decode measured in a child process.

### F-5 (Low; repo growth): ~1 MB packed per generation, and the merge-commit strategy keeps every grid commit made on a branch
- **Size:** 3.7 MB raw / 1.04 MB packed per generation. This generation alone grew the repository pack by 24%.
- **Why it accumulates:** PRs are merged with `merge_method=merge`, so every intermediate data commit on a branch lands in main history forever.
- **Recommended policy:**
  1. Keep only the latest gridId in the tree. The builder and `p3-grid.test.ts` already enforce this.
  2. **One data commit per PR, built last**, after the code is final. If the grid must be rebuilt on the branch, replace the earlier data commit rather than stacking another. Squash-merge is not available for that, so drop or redo it with a non-interactive `git reset` + recommit.
  3. Regenerate only when CI says the gridId changed. Do not regenerate for cosmetic or debug reasons, and never commit exploratory grids.
  4. Each data commit message should carry the gridId and its sizes, as 5ac06dd does.
  5. **Revisit triggers:**
     - cumulative grid history > ~25 MB packed (≈ 20 generations), or
     - a single generation > ~5 MB raw (e.g. an ICM / PKO or extra-stack grid extension).

     At that point, move the data out of git: build in GitHub Actions and publish per gridId to Vercel Blob, Cloudflare R2 or Supabase Storage (1 GB free), with the hash committed. Or use an orphan `data` branch.
  6. CI and most clones use shallow checkouts, so build times are unaffected by history; only full clones grow.

### F-6 (Low; bench tooling): `host.cpu.control` did not see this run's noise
- **Observation:** the control read 104 ms, identical to P3-1a-perf. Yet code this branch does not touch moved −31% (equity.2way) and +60–127% (icm.report.*, drill.report.1000, drill.generate).
- **App metrics:** the first app run had tab TTIs +20–100%. Runs 2–4 came back to the dev values.
- **Cause:** the integer loop measures ALU throughput. The noise here is allocation, GC and memory bandwidth, plus browser scheduling.
- **Proposal:**
  - add a second, allocation-heavy control (e.g. build and JSON round-trip a 1 MB object graph, or stream a 64 MB Float64Array);
  - for app metrics, raise `RUNS` from 3 to 5, or report min-of-medians across two passes;
  - flag "REGRESSION" only when the metric's delta exceeds the controls' delta plus 10%.

### F-7 (Low; outside B-43, same vercel.json): hashed `/assets/*` are served `max-age=0, must-revalidate`
- **Observed:** production `assets/index-zLyUi7KK.js` returns `cache-control: public, max-age=0, must-revalidate` (the Vercel default for static files without a rule).
- **Effect:** every repeat visit revalidates every chunk it loads (index, worker, matrices, tab chunks), at one conditional round-trip each. On mobile that adds a few hundred ms to repeat-visit start-up.
- **Fix:** a second `headers` rule, `{ "source": "/assets/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] }`. The file names are content hashes from Vite. Verify on a preview (F-1).

### F-8 (Info; headroom): two size budgets are at 92–93%
- **Values:** `preflop.grid.file.max.gzip` is 11.07 / 12 KB and `preflop.grid.total.raw` is 3,732 / 4,000 KB, just under the 97% near-budget warning.
- **Risk:** the next model changes (B-44 / B-47 / B-49: more mixing) can cross them.
- **Options:** the §8.2 fallbacks are ready (1/100 rows for late nodes; split `ring`). One more measured data point: the same bytes as a binary payload would be 771 KB gz-9 / 681 KB br vs 1,005 KB as JSON + base64 (−23%). Keeping JSON is still the right call for CDN compression. This is only an option if both fallbacks run out.

## Changes made in this review (bench only)
- `bench/app.bench.mjs`: new metric `preflop.grid.prefetch.max.gzip`, the worst family prefetch (largest family minus its smallest file, gzip -9). It is computed in the existing grid-size block.
- `bench/budgets.json`: budget 70 KB (§8.4 "at most ≈ 70 KB gz"), with a `_doc` sentence. Measured 61.5 KB.
- `qa/reports/P3-1b-perf/bench-results.json`: this round's results.
- No src changes. Scratch scripts and scratch build copies were deleted.
