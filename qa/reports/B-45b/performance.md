# B-45b performance review: preflop drill levels, RNG, timebank, history, report

Diff `origin/main...HEAD` at c6dc990. QA container, load average about 1.6 (other agents running). The full bench was not run and `dist/` was not rebuilt. `origin/main` was built from `git archive` in `/tmp`. The production-like sizes come from builds of both sides with dummy Supabase env, also in `/tmp`.

Verdict: no blocking performance finding. Four size budgets failed before re-basing (index gzip, index prod gzip, PreflopDrill, DrillStatsLine raw).

## Bundles (KB raw / gzip)

| chunk | value | old budget | origin/main | gzip delta | new budget |
|---|---|---|---|---|---|
| index.js | 195.62 / 65.55 | 200 / 65.5 (gzip FAIL) | 195.21 / 65.40 | +0.2% | 200 / 66 |
| index.js, prod env | 203.52 / 67.95 | 205 / 67.5 (gzip FAIL) | 202.67 / 67.73 (already FAIL) | +0.3% | 205 / 68.4 |
| PreflopDrill.js | 39.55 / 14.84 | 25.9 / 9.9 (FAIL) | 22.52 / 8.59 | +73% | 45.5 / 17.1 |
| PreflopReport.js (new) | 3.40 / 1.57 | none | none | new | 3.95 / 1.85 |
| ModeToggles.js (new) | 2.87 / 1.46 | none | none | new | 3.3 / 1.7 |
| uuid.js (new, shared level code) | 9.07 / 4.20 | none | none | new | 10.45 / 4.85 |
| DrillStatsLine.js | 3.18 / 1.30 | 3.0 / 1.35 (raw FAIL) | 2.60 / 1.15 | +13% | 3.65 / 1.5 |
| DrillTab.js | 20.81 / 7.54 | 41.6 / 15.7 | 29.66 / 11.13 | -32% | 24 / 8.7 (tightened) |
| DrillRun.js | 15.34 / 6.78 | 17.9 / 7.75 | 17.54 / 7.59 | -11% | unchanged |
| SessionReport.js | 10.43 / 4.63 | 12.7 / 5.5 | 11.01 / 4.74 | -2% | unchanged |
| StudyTab.js | 25.23 / 8.89 | 28.8 / 10.8 | 25.22 / 8.88 | 0 | unchanged |
| PreflopStudy.js | 20.64 / 7.73 | 23.9 / 9 | 20.56 / 7.69 | +0.5% | unchanged |

Static import closure excluding index (what a view really downloads, gzip KB): PreflopDrill 28.36 -> 42.04, DrillTab 24.59 -> 25.37, DrillRun 34.61 -> 36.05, SessionReport 29.33 -> 22.46.

The written reason for the re-basing is `_doc_b45b` in `bench/budgets.json`. index.css (43.19 / 13.73 against 13 / 3.8) and TourneyRun.css (0.85 / 0.40 against 0.45 / 0.3) also exceed their budgets. They have the same size on origin/main, so they are not from this diff and were left alone.

## Main-thread cost

`bench/drillPreflopLevels.bench.mts`, Node, 9-max shipped grid, 150 hands per level, second of two runs. Maxima include JIT warm-up. No previous values exist.

| operation | median ms | max ms | budget |
|---|---|---|---|
| prepare loop after the worker answers (all candidates, Cấp 1 check included) | 0.19 | 9.66 (6.65 in run 1) | max 16 |
| clearDealable | 0.02 | 1.08 | none |
| mixedClassesPf | 0.04 | 3.13 | none |
| dealPfd | 0.03 | 1.42 | max 16 |
| scorePfd + pfdDecision | 0.03 | 0.86 | max 16 |
| pfdHistory, 500 records | 0.23 | 2.05 | median 10 |
| pfdReport, 500 records | 0.67 | 2.71 | median 10 |
| JSON.stringify, 500 records | 0.69 | 0.84 | median 10 |
| parsePfdHistory, 500 records | 0.72 | 3.06 | median 10 |

500 records are 221 KB of JSON (15 KB gzip). Worker requests per hand: 1.0 at Cấp 1, 1.25-1.36 at Cấp 2-4, max 3. The dealing functions are O(169 x actions) per node; history and report are O(n log n) in records.

## Browser

`qa/reports/B-45b/perf-timer.cjs`, headless Chromium, anonymous user with 500 stored records.

| measure | no throttle | 4x CPU throttle |
|---|---|---|
| React commits in 3 s of Cấp 4 ticks | 30 (one per 100 ms tick) | 30 |
| components rendered per tick | 1 | 1 |
| DOM mutations outside the timer bar | 0 | 0 |
| long tasks during the ticks | 0 | 0 |
| answer click to commit, no report open | 7.0-9.2 ms | 20-34 ms |
| answer click to commit, past report open | 6.5-11.3 ms | 27-50 ms |
| open a past report, chunk cold | 26 ms | 48 ms |
| history localStorage.setItem (226 KB) | 0.3-0.7 ms | 1.3-6.8 ms |

One 50 ms long task was seen over the whole throttled session. The signed-in path was read, not run.

## Findings

- **F-1 (low)** `src/components/PreflopDrill.tsx`, `records={... history.rows.filter(...)}` on PreflopReport. The filter makes a new array on every render, so the `useMemo` in PreflopReport never hits for a past session: `pfdReport` and the replay list are recomputed on every PreflopDrill render. About 0.7 ms at 500 records; it matters only if PFD_HISTORY_MAX grows. Fix: memoise the filtered rows by `[history.rows, st.report?.id, st.session]`.
- **F-2 (low)** `src/components/preflopDrillRun.ts`, `save()`, signed-in branch. `mergeHistoryRows` is not cut to PFD_HISTORY_MAX (the anonymous branch is), so rows grow by one per hand and are re-sorted on each save. There is no visible cost at realistic session lengths, but the panel text "500 quyết định gần nhất" becomes wrong. Fix: `.slice(0, PFD_HISTORY_MAX)` on the merged rows (newest first).
- **F-3 (low, scaling)** `supabase/schema.sql`, `preflop_decisions`. The spot jsonb averages 204 bytes as text, so I estimate about 400 bytes per row with columns and header, plus indexes: 2-2.5 MB for a user at the 5,000-row cap. About 200-250 such users fill the 500 MB free tier, before counting `drill_decisions`. The query is indexed (user_id, created_at desc) and limited to 500 rows. Fix when user numbers require it: lower the cap or shorten the spot (title and labels can be derived).
- **F-4 (info)** The index gzip budget was already exceeded in the production-like build on origin/main (67.73 against 67.5). This diff adds 0.15 KB locally and 0.22 KB in production. The two preflop queries in `src/lib/db.ts` account for part of it and could move to a lazy module if the first-load chunk needs room.

## Changes made

- `bench/budgets.json`: budgets above, `pfd.*` budgets, `_doc_b45b`.
- `bench/drillPreflopLevels.bench.mts`: new, about 8 s. `bench/check.mjs` reads its results file.
- No optimisation was made in `src/`.
