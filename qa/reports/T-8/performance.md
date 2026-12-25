# T-8 training plan: performance review

Branch `claude/project-thread-s0asxn` vs `origin/main` (c91e663), 2026-12-25. Solvers unchanged, full bench not run.
**Verdict: no blocker. Four low-severity findings; no existing bundle budget fails.**

Method
- Node bench `bench/trainingPlan.bench.ts` (new, 8 s, not in `npm run bench`). It drives the real `planRun.ts` stores and subscriber.
- Data: synthetic, 5,000 decisions per drill, about 24% mistakes / blunders / replays. That gives 4,000 loaded rows (3,556 distinct).
- Warm medians; "cold" = first call. Phone figures are a plain 4x multiplication, not measured. React render and DOM time are not included.
- SQL plans: `supabase/schema.sql` on a local Postgres 16, 200,000 rows / 40 users, role `authenticated` with RLS.
- No earlier numbers exist for the plan functions, so there is no delta for them.

## Main-thread cost

| Work | Warm | Cold |
|---|---|---|
| JSON.parse + validate + rows, 4 responses | 24 ms | 47 ms |
| trainRows (includes joinRows twice) | 2.3 ms | 5.1 ms |
| joinRows (second join alone) | 1.6 ms | - |
| leakProfile (2,000 rows) | 1.0 ms | 4.3 ms |
| reviewCards (3,556 rows, 1,406 cards) | 5.1 ms | 15 ms |
| weekly / breakdown of both drills / stepDone | 2.1 / 1.7 / 1.2 ms | - |
| buildPlan, normal (12 `ready` calls, 1,403 due) | 11 ms | 16 ms |
| buildPlan, no due card rebuilds (1,403 `ready` calls; forced) | 210 ms | 277 ms |
| `ready`, one push/fold card / one preflop card | 0.33 ms / < 0.001 ms | - |

All of it is O(n) or O(n log n), and n is capped at 4,000 loaded rows plus the answers of this page load.

## Per answered hand (decisionLog subscriber)

| State | Cost |
|---|---|
| Plan view never opened | no subscriber (planRun.ts is only in the lazy TrainingPlan chunk) |
| Plan chunk loaded, no step active | 0.001 ms |
| Step running | 4.0 ms (first 8.6 ms) |
| Step running, 1,000+ answers in the page | 8.5 ms (6.4-8.5 over runs) |
| Step finished, player keeps playing | same as running (F-1) |

## Payload and queries

| Query (1,000 rows each) | Raw | gzip |
|---|---|---|
| push/fold recent / review | 495 / 508 KB | 50 / 58 KB |
| preflop recent / review | 437 / 442 KB | 25 / 29 KB |
| **Total, once per page load when the plan is opened** | **1,881 KB** | **162 KB** |

gzip is optimistic: the synthetic spots repeat more than real ones.

- `recent`: index scan on `drill_decisions_user_idx (user_id, created_at desc)`, 1,000 rows, 1.3 ms.
- `review` (`grade in (...) or spot->>'replay'`): the same index finds the user's rows, the OR is a filter. It reads all of the user's rows (at most about 5,000, by the trim trigger): 7.6 ms. Not a full-table scan.
- `preflop_decisions` has the same index and trim trigger; its plan was not run separately.
- No new index needed.

## Bundle (KB raw / gzip)

| | main | T-8 | Budget |
|---|---|---|---|
| index.js (first load) | 267.46 / 85.85 | 268.88 / 86.37 (+0.6% gz) | 276 / 88.5 ok |
| DrillTab.js | 20.97 / 7.59 | 21.68 / 7.85 (+3.4% gz) | 24 / 8.7 ok |
| DrillRun.js | 15.08 / 6.63 | 15.26 / 6.71 | 17.9 / 7.75 ok |
| PreflopDrill.js | 40.12 / 14.76 | 19.84 / 7.21 (split) | 45.5 / 17.1 ok |
| TrainingPlan.js + css | - | 20.41 / 7.95 + 0.54 / 0.32 | none yet |
| All JS + CSS, gzip | 473.3 | 486.0 (+2.7%) | - |

Static load beyond index.js, when a view opens:

| View | main | T-8 |
|---|---|---|
| DrillTab | 8 files, 25.4 KB gz | 12 files, 26.2 KB gz |
| PreflopDrill | 13 files, 41.7 KB gz | 19 files, 44.8 KB gz (+7%) |
| TourneyRun | 8 files, 24.9 KB gz | 9 files, 25.0 KB gz |
| TrainingPlan | - | 13 files, 38.2 KB gz |

Chunk graph: no lazy chunk was merged into index.js or added to the HTML. DrillTab does not load TrainingPlan, preflopDrillRun, preflopStudy or drillPreflopHistory. The extra files are small shared chunks, listed in the preload map, so they load in parallel. The plan chunk loads when its view opens or its button is hovered / focused.

## Findings

**F-1 (low) `src/components/planRun.ts:131` updateBar recounts everything on every answer, also after the step is over.**
Each answer re-converts the whole decisionLog, joins 4,000 rows by string key and parses every date, to count today's hands. `playing` is cleared only when the plan view opens again or the user changes. Breaks: a long session on a slow phone, about 16 ms per answer, 34 ms after 1,000 answers (4x estimate). Fix: set `playing = null` once `done >= of` (keep the bar shown); optionally, keep today's loaded rows from startStep and add only the new answers.

**F-2 (low) `src/lib/dailyPlan.ts:49` buildPlan has no limit on failed `ready` calls.**
The loop stops at 12 ready cards, so the normal cost is small. If none rebuilds, every due card is tried: 210-277 ms, about 1 s on a slow phone (estimate). This case was forced: PKO, satellite, 50,000-player and broken-payout settings all still gave 12 of 12. Runs only when the day has no stored plan. Fix: stop after about 60 tries.

**F-3 (low) `src/lib/db.ts:252` loadTrainingRows loads about 1.9 MB of JSON per plan load.**
About 11% of the rows arrive twice (`review` overlaps `recent`), and whole `spot` objects are sent. One load per user per day is about 56 MB raw or 5 MB gzip per user per month. Whether Supabase compresses the response was not checked. Fine at today's scale; watch egress as users grow. Fix when needed: cache the rows in IndexedDB and fetch only newer ones.

**F-4 (low) first opening of the plan can cause long tasks on slow phones.**
Parse 47 ms cold, then about 50 ms for the join, profile, cards and new plan: roughly 200 ms each at 4x (estimate). `weekly`, `breakdown` and `doneOf` in `TrainingPlan.tsx` are also outside useMemo (about 8 ms per re-render), but re-renders are rare. Fix if it shows in field data: compute `breakdown` when its `<details>` opens and memoise the rest.

## Changes made
None in `src/`. Added `bench/trainingPlan.bench.ts`. Budgets for the plan and its new chunks are not in `bench/budgets.json` yet; proposed: `plan.answer.step` 8 ms, `plan.build.normal` 20 ms, `bundle.TrainingPlan.js` 23.5 / 9.2 KB.
