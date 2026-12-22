# B-66a / B-66b performance review (supabase-js as a lazy chunk; production-env bundle bench)

Branch `feat/b66a-lazy-supabase` at 2c65edf, compared with origin/main 9e8d26c (the merge base). Container: 4 vCPU,
Node 22, headless Chromium. `src/` not changed by this review. Scratch builds of origin/main came from `git archive`
(same package-lock), so the primary checkout and the worktree branch were not switched.

Files:
- `qa/reports/B-66a/bench-results.json`: full bench (core re-run at load 0.35, see §2; app part from the first run).
- `qa/reports/B-66a/ab-main-vs-b66a.cjs` / `.json`: interleaved A/B, both arms built WITH dummy Supabase env, gzip
  server on 4176, Supabase faked with `page.route`: anonymous first load, stored-session first load (unthrottled,
  Fast 4G, Fast 3G), sign-in click on a cold chunk (Fast 3G, with and without a 250 ms hover).
- `qa/reports/B-66a/ab-session-preload.cjs` / `.json`: stored-session first load, arms main / B-66a / B-66a + a
  conditional `modulepreload` prototype (F-1 fix candidate; index.html patched in a scratch copy only).
- Usage: `node <script> <scratch dir with dist-main-prod/ dist-b-prod/ [dist-c-prod/]> [N] [N3g]`.

## 1. Bundle sizes (KiB raw / gzip -6, deterministic)

| chunk | origin/main local | B-66a local | origin/main dummy env (= Vercel) | B-66a dummy env | budget (B-66a) | status |
|---|---|---|---|---|---|---|
| index.js | 188.71 / 63.08 | 188.71 / 63.09 | **419.70 / 123.31** | **193.96 / 64.80** | local 200 / 65; prod 205 / 67 | ok; local gz 97.1% = near budget (pre-existing) |
| supabaseClient.js (lazy) | not emitted | not emitted | (inside index) | 226.61 / 59.16 | 261 / 68 | ok (86.7% / 87.0%) |
| beginnerSync.js | - | - | 0.85 / 0.53 | 0.85 / 0.53 | - | unchanged |
| all other chunks | identical (±0.01 gz from hash strings) | | | | | |

- Spec numbers confirmed: first-paint JS in production drops by 58.5 KB gz (123.31 -> 64.80, -47.5%); index raw
  -225.7 KB, so parse/compile of ~226 KB of supabase-js leaves the anonymous critical path.
- Total JS of the production build +0.9 KB raw / +0.65 KB gz (lazy wrapper, `SupabaseLoadError`, retry UI): what a
  signed-in user pays in extra bytes. Negligible.
- Local (no env) build unchanged, as designed (`supabaseConfigured` constant-folds the account code away).
- With `VITE_VERCEL_ENV=production` as well (true Vercel prod), index.js is 194.07 / 64.83 (+0.03 gz for the
  VercelInsights lazy stub): the dummy-env bench is representative within 0.05%.
- The supabaseClient chunk is self-contained (no imports; hash `K-G9DRJP` identical in every build of this branch), so
  with the `immutable` asset header it survives app deploys in the browser cache: the restore-path cost of F-1 is paid
  mainly on a cold cache (new device, magic-link landing in a fresh / in-app browser, cache eviction, supabase-js
  upgrade).

## 2. Benchmark run (`bench/results` -> `qa/reports/B-66a/bench-results.json`)

Core: first run at host load 2.90 (other agents active) failed `pushfold.solve.5bb` (1,589 ms vs 1,400) with a broad
+10..100% slowdown although the CPU controls were flat. `src/lib/pushfold.ts` is identical to origin/main and B-66a
code is not imported by the core bench; a standalone re-measure gave 413-656 ms, and the full core re-run at load 0.35
gave 787 ms (-0.5% vs FIX-3, the last round with core results). The stored results are that re-run.

| benchmark | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| bundle.index.js.prod.raw (new) | 193.96 KB | ≤ 205 | (main: 419.70) | -53.8% vs main | ok |
| bundle.index.js.prod.gzip (new) | 64.80 KB | ≤ 67 | (main: 123.31) | -47.5% vs main | ok (96.7%) |
| bundle.supabaseClient.js.prod.raw (new) | 226.61 KB | ≤ 261 | - | - | ok |
| bundle.supabaseClient.js.prod.gzip (new) | 59.16 KB | ≤ 68 | - | - | ok |
| bundle.index.js.gzip (local) | 63.09 KB | ≤ 65 | 62.43 (B-66) | +1.1% | ok, near budget (from main, not B-66a) |
| app.firstLoad.tti (local build) | 112 ms | ≤ 300 | 161 (B-66) | -30% | ok (noise band) |
| app.term.open.cached | 13.2 ms | ≤ 50 | 11.8 (B-66) | +11.9% | ok; absolute +1.4 ms, code unchanged by B-66a: noise |
| bundle.Glossary.css.* | 0.662 / 0.356 KB | ≤ 0.8 / 0.43 | 0.509 / 0.300 (B-66) | +30% / +19% | ok; same file in origin/main (rebased in 83240f5), not B-66a |
| pushfold.solve.5bb (re-run) | 787 ms | ≤ 1,400 | 791 (FIX-3) | -0.5% | ok |
| drill.spot.9max.icm.pko.bubble.p90 | 9,946 ms | ≤ 8,000 | 9,283 (FIX-3) | +7.1% | **FAIL, pre-existing** (B-58-perf 12,458; FIX-3 9,283 already over). Drill code is not touched by B-66a; drill budgets left alone as instructed |

All other budgets pass. Regressions > 10% vs FIX-3 in core / app timings (preflop, drill, study, tab tti) are origin/main
changes since FIX-3 (11 days of merges) or host noise; none of those paths changed in B-66a (diff is db.ts, Auth.tsx,
main.tsx, beginner*.ts, three new small lib files). The A/B below is the relevant comparison.

### Review of the new bench block (B-66b)
- Output `bench/results/dist-prod` is gitignored (`bench/.gitignore: results/`); the shared `dist/` is not touched. OK.
- Deterministic: sizes of a build, no timing; repeat builds differ by ≤ 0.01 KB gz (hash strings). Not flaky.
- The "exactly one chunk" assertion fails loudly if Rollup renames or splits the chunk (good: a silent miss would
  read as 0 KB).
- Budgets sane: index.js.prod = local budget + the measured env-only account code (both index budgets run out
  together: 96.7% vs 97.1%); supabaseClient 1.15x catches a supabase-js upgrade. A regression that re-imports
  supabase-js statically shows as +58 KB gz and fails 67 at once. Cost: one extra vite build (~25 s) per bench run.
- Minor (not blocking): the block runs the build synchronously in the middle of the app bench, before the preview
  server starts; fine. Timing benches still run on the no-env build, so the production first-load timing is only
  covered by this report's A/B (see F-3).

## 3. Interleaved A/B, production-env builds (medians of 12 unthrottled / 6 throttled runs; ms from navigation start)

`render` = first `nav button`/header button in the DOM; `signedInHeader` = `.hdr-user` (email shown).

| scenario | origin/main | B-66a | delta |
|---|---|---|---|
| anon, unthrottled: FCP / render | 94 / 61.8 | 72 / 45.1 | -22 / -16.6 |
| anon: bytes transferred (gzip) | 168.6 KB | 110.1 KB | -58.5 KB |
| anon: supabaseClient requests / errors | 0 / 0 | 0 / 0 | |
| anon, Fast 4G: FCP / render | 540 / 515 | 466 / 444 | -74 / -70 |
| anon, Fast 3G: FCP / render | 1,908 / 1,882 | 1,582 / 1,554 | **-326 / -328** |
| session, unthrottled: render / signedInHeader | 57.3 / 85.9 | 50.8 / 87.5 | -6.5 / +1.5 (noise) |
| session, Fast 4G: render / signedInHeader | 515 / 542 | 448 / 701 | -67 / **+159** |
| session, Fast 3G: render / signedInHeader | 1,879 / 1,905 | 1,555 / 2,595 | -324 / **+690** |
| session: bytes transferred | 169.4 KB | 170.4 KB | +0.9 KB |
| TBT (all scenarios) | 0 | 0 | |
| console errors (all scenarios) | 0 | 0 | |

Spreads were tight (e.g. Fast 3G signedInHeader B-66a 2,592-2,598 ms). The signed-in path is unchanged on a fast
connection (and, by extension, with the chunk in the HTTP cache), but on a slow cold load the email appears 159 ms
(Fast 4G) / 690 ms (Fast 3G) later: the chunk request can only start after index.js has downloaded and run (one extra
RTT plus 59 KB in series). See F-1.

### Sign-in on a cold chunk, Fast 3G

| measure (ms after the click) | origin/main | B-66a cold click | B-66a after 250 ms hover |
|---|---|---|---|
| form usable (popover open, email focused) | 1.8 | 1.85 | 1.85 |
| chunk ready | (in index) | 889 | 615 |
| submit typed instantly -> "Đã gửi link" | 68 | 902 | 628 |

The form never waits for the chunk (it is in the DOM; only the submit awaits `getSupabase()`), so the user can type at
once. Only a submit within ~0.9 s of the click (autofill + Enter) waits, and it then waits at most ~0.9 s on Fast 3G
with no error. A human types an email in several seconds, so the chunk is in long before the submit.
Verdict: **hover / focus prefetch is enough; an idle prefetch is not worth it.** It would make every anonymous visitor
download 59 KB gz (~0.33 s of Fast 3G bandwidth, competing with lazy tab chunks and preflop grid files) to save a wait
that almost no one sees. On touch devices `pointerenter` fires at the tap, so they get the "cold click" row, still
fine. If any prefetch is added, prefetching on `pointerdown` changes nothing (already covered); keep it as is.

## 4. Findings

### F-1 (medium) - cold signed-in restore / magic-link landing is serialized behind index.js
`src/main.tsx:11` starts `getSupabase()` only after index.js has downloaded, parsed and run, so the chunk fetch is a
second round trip in series. Measured: signed-in header +159 ms (Fast 4G), +690 ms (Fast 3G) vs origin/main on a cold
cache; same for the magic-link landing (same startup branch). Warm cache: no measurable cost (unthrottled +1.5 ms). The
spec requires the signed-in path not to get meaningfully slower: on slow mobile, cold, it does (this is a breach of the
spirit of the spec on slow networks, not of any budget).
Fix (prototyped and measured, `ab-session-preload.cjs`): a tiny inline `<head>` script that adds
`<link rel="modulepreload" href="/assets/supabaseClient-<hash>.js">` when a `sb-*-auth-token` key or auth callback
params exist. Results (median of 9, ms):

| | origin/main | B-66a | B-66a + conditional modulepreload |
|---|---|---|---|
| session Fast 3G signedInHeader | 1,899 | 2,593 | **1,907** |
| session Fast 4G signedInHeader | 543 | 702 | **530** |
| anon Fast 3G / Fast 4G render | 1,882 / 508 | 1,555 / 447 | 1,554 / 441 (no cost) |
| supabaseClient requests (session / anon) | - | 1 / 0 | 1 / 0 (no double fetch) |

It recovers the regression fully and keeps the anonymous gain. (Signed-in first render moves back to main's value,
since both downloads share the bandwidth, but the header is right at first paint.) Implementation suggestion: a small
Vite plugin in `vite.config.ts` (`transformIndexHtml`, `order: 'post'`, read the chunk file name from `ctx.bundle`)
that injects the inline script only when `VITE_SUPABASE_URL` is set; generate the key/param test from the same
constants as `src/lib/authBoot.ts` (export them) so the two lists cannot drift. No CSP in `vercel.json`, so an inline
script is allowed. Add a Playwright check: stored session -> the chunk request starts before index.js finishes.
Acceptable alternative if the team prefers not to add it now: ship as is and log it; the cost is cold-cache, slow
network only.

### F-2 (low, pre-existing) - drill p90 budget fails on origin/main too
`drill.spot.9max.icm.pko.bubble.p90` 9,946 ms vs 8,000 (FIX-3 9,283, B-58-perf 12,458). Not B-66a; drill budgets not
touched per instructions. Owner: the drill session.

### F-3 (low, suggestion) - no timing bench on the production-env build
`bench/app.bench.mjs` measures sizes of `dist-prod` but runs every timing scenario on the no-env build, so F-1 class
regressions (startup waterfalls only present with env) are invisible to `npm run bench`. Suggest one
`app.firstLoad.session.prod` scenario (preview of `dist-prod`, Supabase faked by `page.route`, CDP Fast 3G, time to
`.hdr-user`) with a budget around the origin/main value + 10% (~2,100 ms) once F-1 is fixed. Not added here because it
would need a second preview server in the bench and a budget that only makes sense after the F-1 decision.

### Scale review
- `lazyClient`: O(1) per call, one load in flight, waiters cleared after use; a failed load is retried on demand only
  (no retry loop / storm). Data functions now await a resolved promise: microtask cost, nothing per keystroke.
- `shouldLoadAuthAtStartup`: O(localStorage keys) once at startup; fine (the app stores a handful of keys; even the
  100k-field settings are one key).
- No new main-thread work for anonymous users; TBT 0 everywhere; no growth in users / data dimensions.

## 5. Optimizations done
None in `src/` (read-only review). Added the two A/B scripts and their JSON under `qa/reports/B-66a/`. Preview port 4176
was used only by these scripts and the bench and is closed (servers exit with the scripts).
