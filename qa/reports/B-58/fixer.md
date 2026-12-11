# Fixer: B-58 package "Bàn của tôi" (B-58, B-60, B-61, B-65a)

Worktree `/home/user/wt-B-58`, branch `feat/B-58-my-table` (base 9acac3d). Nothing is committed; all changes are in the working tree.
Inputs: `qa/reports/B-58/{poker-critic,reviewer,tester,performance}.md`.

Duplicates merged: R-1 = T-1, R-2 = T-2, R-3 = P-4.

## Status

| Finding | Severity | Status | Files changed | Test |
|---|---|---|---|---|
| P-2 bounded unit flips on for the FT short stack | critical | fixed | `src/lib/drill.ts`, `src/lib/drillUnits.ts` (new), `src/components/DrillRun.tsx`, `src/components/DrillTab.tsx` (type) | `tests/b58-fix.test.ts` "P-2" (6 tests) |
| P-1 satellite safe seat almost never teaches fold-AA | major | fixed | `src/lib/drillSatellite.ts`, `tests/b60-satellite.test.ts` (spec update) | `tests/b58-fix.test.ts` "P-1" (3 tests); script `qa/scripts/fx-B58-sat-medium.mts` |
| P-3 premium dealing at nodes that call every premium; forced `hard` | major | fixed | `src/lib/drillPremium.ts`, `tests/b60-satellite.test.ts` (spec update) | `tests/b58-fix.test.ts` "P-3" (2 tests) |
| R-1 / T-1 rotation dies on a turn with no node; `resume` resets the turn | major | fixed | `src/lib/drillTable.ts` (`nextTableSpot`), `src/components/DrillRun.tsx` | `tests/b58-fix.test.ts` "R-1…" (6-max 15bb fixture, 12 turns); `b58-tester-explore rotateTrap` passes |
| R-2 / T-2 start disabled with rotation when the current button has no node | major | fixed | `src/components/DrillTable.tsx` (`planInfo`), `src/lib/drillTable.ts` (`rotationNodeCount`) | `tests/b58-fix.test.ts` (planInfo with and without rotation) |
| T-3 "bật Xoay button" suggested where rotation cannot help | minor | fixed | `src/lib/drillTable.ts`, `src/components/DrillTable.tsx` | `tests/b58-fix.test.ts` (all-deep table) |
| R-3 / P-4 bounty shown unrounded | minor | fixed | `src/components/DrillRun.tsx:419`, `src/lib/drillExplain.ts:50` (`fmtBb`) | (display only) |
| R-4 failed DrillTable chunk load cannot be retried | minor | fixed | `src/components/DrillTab.tsx`, `src/components/ErrorBoundary.tsx` (shared `LOAD_FAILED_TEXT`) | browser: `qa/scripts/fx-B58-r4.cjs` 5/5 |
| R-6 `spot.sat` not range-checked | minor | fixed | `src/lib/drillReport.ts` (`satOf`), `src/components/SessionReport.tsx` | `tests/b58-fix.test.ts` "R-6" (7 tests) |
| R-7 satellite ranges invert outside A ≈ 4..61 | minor | fixed | `src/lib/drillSatellite.ts` (`span` clamp) | `tests/b58-fix.test.ts` "R-7" (A = 2..100) |
| P-5 bounty ratio misses short stacks | minor | fixed | `src/components/MultiPushFold.tsx` | browser: smoke / b58-tester / explore studyPko pass |
| P-6 call vs a 15–19bb UTG–CO shover uses a jam range the open rule rejects | minor | fixed (label) | `src/components/DrillTable.tsx` | — |
| P-7 copy | minor | fixed | `src/components/DrillTable.tsx` ("không luyện tình huống ghế này shove") | — |
| T-4 stale `drillScenario.ts` comments | minor | fixed | `src/lib/drill.ts` | — |
| Perf F-5 169 report copies per hand | low | fixed | `src/lib/drill.ts` (one `ownAvg` per report, WeakMap; no spread in `heroScale`) | covered by the P-2 "one unit per node" test |
| Perf F-6 up to n cold solves before NO_TABLE_SPOT | low | fixed | `src/components/DrillRun.tsx` (`TABLE_ATTEMPTS = 3`) | — |
| Perf F-4 B-58 rules in index.css | medium | fixed | `src/styles.css` (rules removed), `src/components/drillTable.css` (new, imported by DrillTable and DrillRun) | build: index.css back to main's 11.28 / 3.31 KB |
| R-5 rotation cache loss on abort | minor | deferred | `docs/BACKLOG.md` ("Deferred from the B-58 QA round") | — |
| Perf F-3 lazy drillTable import | low | deferred | `docs/BACKLOG.md` | — |
| Perf F-7 satellite next-hand bench | low | deferred | `docs/BACKLOG.md` | — |
| Perf F-8 bench control under contention | info | deferred | `docs/BACKLOG.md` | — |
| Reviewer "Note" (table mode default with a blocked plan) | design | not changed (by spec) | — | — |

## What changed, per finding

### P-2: at-risk own average, one decision per node
- `ownAvg(r)` is now `(EV(fold) − floor) / stack`.
  - EV(fold) is the combo-weighted mean over the classes, so there is one unit per node instead of one per class.
  - `floor` is the last paid place among the players left, from `icmFloor(game)` in `lib/drillUnits.ts`. It is 0 before the money, so satellite bubbles are unchanged.
- The unit stays limited the way the critic recommended:
  - it always applies in satellite spots (`sat`);
  - otherwise it uses the fixed `BOUNDED_RATIO` 0.3 rule (marginal ÷ at-risk average).
- The result is cached per report object in a WeakMap (perf F-5). `DrillRun` attaches `floor` and `sat` once per solved report with `withSpotUnits(r, spot)`: new, replayed and table spots.
- U-1 (MTT FT, ICM, hero seat 4 at 8bb), all 8 rotations:
  - `ownAvg` is null on every node;
  - all 3,000+ class grades equal the marginal-unit grades;
  - the at-risk ratio is > 0.7 (old ratio < 0.35);
  - UTG AKs fold = **1.71bb Blunder**, with the critic's no-tie matrix.
- The PC satellite example still gives **11.7% of a seat, 2.06bb, Blunder**.
- `ownAvg(r, h)` lost its per-class argument. `heroUnitAt` became `heroUnitOf(r)`. The tester's calls that still pass `h` are harmless and pass.

### P-1: "safe vs medium shover" satellite spots
- A safe-bucket call is now split 50/50:
  - **tiny shover**: the hero is 1.3–3·A, as before;
  - **safe vs medium** (`SAT_MEDIUM`): the hero is 1.0–1.3·A and the deepest seat at the table, and the shover is 0.55–0.75 × the hero (≤ 20bb). There are still ≥ 2 stacks ≤ 0.35·A.
- `SatDraw.medium` flags these spots, and `satRange(b, A, medium)` gives their range.
- These spots are dealt on the **stone bubble** (S + 1 left) through the new `satelliteTable`.
  - Measured with the drawn players left kept: AA folded 19/19 at S + 1 but only 2/21 at S + 2..3. Without this, the rate stayed around 50% (15/30, 7/12), and the critic's own prototype measured 19/30 at n = 30.
- **AA fold rate**, measured with `npx vite-node qa/scripts/fx-B58-sat-medium.mts <n> <seed>` on the shipped `satelliteTable` + `satelliteSpot`:

  | n | seed | AA folds |
  |---|---|---|
  | 12 | 99 | **12/12** |
  | 30 | 7 | **28/30** |
  | 40 | 11 | **40/40** (run before the script used `satelliteSpot`; same draw and stone-bubble rule) |

  - Total: **80/82 ≈ 98%**. The critic's target was about 10/12.
  - One of the two AA calls is a node where the hero calls 100% of hands. That node is degenerate, so `skipDegenerate` drops it in the app.
- The fold-AA margin is small (Δ −0.02 to −0.18 table-bb). A wrong AA call grades mostly Inaccuracy or Correct, so the lesson is right but carries little weight. That is a property of the ICM model, not of the draw.
- `tests/b60-satellite.test.ts` was updated to the new spec, and the updated checks are at least as strict as before:
  - the hero range comes from `satRange(bucket, A, medium)`;
  - a medium shover is checked against 0.55–0.75 × the hero instead of ≥ 0.5·A.

### P-3: premium dealing
- `premiumNode` also requires at least one PREMIUM class with solver freq ≤ 0.5. A node that calls every premium no longer deals premiums, and makes no PRNG draw.
- A premium deal is `hard` only when `hardClasses(r)` includes its class.
- The b60 premium test now expects `hard = false` for its fixture (every |diff| = 5bb). It used to assert the forced `hard`, which was the bug.

### R-1 / R-2 / T-1 / T-2 / T-3: rotation
- `nextTableSpot(settings, config, turn)`: with rotation it skips turns that have no node, for at most one full rotation, and returns the turn it dealt. It throws `NO_NODE` only when every turn is empty.
- `prepareTable`:
  - continues from `turn + 1`;
  - tries at most `min(n, 3)` turns (F-6);
  - with rotation, its "no spot" error is retryable, so Thử lại continues the rotation.
- `start(..., 'resume')` no longer resets `tableTurn`.
- `planInfo` with rotation drops `NO_NODE` while `rotationNodeCount > 0`, so Start is enabled.
- `tablePlan` adds "— thử bật Xoay button" only when another button position has a node.
- The panel hint "chỉ có N tình huống" needs 0 < N < 3.
- `qa/scripts/b58-tester-explore.cjs` `allDeep`: one check expected the rotate hint on an all-deep table, which is exactly what T-3 reports as wrong. It now expects the error without the hint.

### R-4
- A module store `tableChunk { loaded, err }` is set by any successful load, including the panel's own error-boundary "Thử lại". A failed load shows `LOAD_FAILED_TEXT` with a "Thử lại" button under the start row.
- Verified in Chromium with `qa/scripts/fx-B58-r4.cjs`:
  1. With the chunk blocked, the error and button show and Start is disabled.
  2. After unblocking and clicking Thử lại, the summary shows "… 3 tình huống" and Start is enabled.
  3. A table spot is dealt with 8 "ghế N" labels, and there are no page errors.

### P-5, P-6, P-7
- **P-5** (Push/Fold): the line now reads "Bounty TB ≈ … ≈ 0.76× stack TB ở bàn, ≈ 2.47× stack ngắn nhất (9bb)".
  - When the mean ratio is ≤ 1 and the short ratio is > 1, a separate warning shows: "Bounty TB lớn hơn stack ngắn nhất (9bb): …".
  - The wording is kept distinct from the mean-ratio warning, so the explore check "warning iff ratio > 1" still holds.
- **P-6** (plan preview): "Đối thủ shove từ UTG–CO với stack hiệu dụng trên 12bb (UTG+1, HJ): range shove ở đây là Nash push/fold, thực tế stack này thường min-raise hơn là shove."
  - It is a separate line, so the b58-tester "Sẽ drill: …" check is unchanged.

## Command results (final tree)

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass: 57 files, 1,039 tests (including `tests/b58-edge.test.ts` 39/39 and the new `tests/b58-fix.test.ts` 26/26) |
| `npm run build` | pass |

Browser checks against `npx vite preview --port 4177`, with the base URL passed in:

| Script | Result |
|---|---|
| smoke.cjs | 150/150 |
| b58-tester.cjs | 31/31 |
| b58-tester-explore.cjs (all parts; rotateTrap passes) | 38/38 |
| b6-tester.cjs | 79/79 |
| ta-tester.cjs | 41/41, no failures. The tester's run showed 43/43; the count varies with the random spots. |
| tb-tester.cjs | 56/56 |
| ux1-tester.cjs | 70/70 |
| p3-tester.cjs | 31/31 |
| p3b-tester.cjs | 27/27 |
| b2-verify.cjs | 34/34 |
| fx-B58-r4.cjs (new) | 5/5 |

Screenshots: `qa/reports/B-6/tester-mobile.png` was overwritten by b6-tester and restored with `git checkout`.

### Bundle sizes vs `bench/budgets.json`

KiB, gzip default level, as in `bench/app.bench.mjs`.

| Chunk | Raw / gz | Budget | Note |
|---|---|---|---|
| DrillTab.js | 36.11 / 13.82 | 37.1 / 14.4 | ok |
| DrillRun.js | 14.01 / 6.13 | 15.45 / 6.8 | ok |
| DrillTable.js | 3.50 / 1.77 | 3.7 / 1.9 | ok |
| drillTable.js | 2.246 / 1.24 | 2.25 / 1.3 | ok, 99.8% raw: near-budget warning |
| drillSatellite.js | 2.874 / 1.54 | 2.9 / 1.6 | ok, 99.1% raw: near-budget warning |
| SessionReport.js | 11.09 / 4.80 | 12.7 / 5.5 | ok |
| DrillFeedback.js | 5.25 / 2.51 | 6.05 / 2.9 | ok |
| pkoRatio.js | 0.77 / 0.54 | 0.9 / 0.65 | ok; the short-stack copy is in MultiPushFold, not here |
| index.js | 183.8 / 61.7 | 200 / 65 | ok |
| index.css | 11.28 / 3.31 | 13 / 3.8 | ok, = origin/main (F-4) |
| drillTable.css (new, lazy) | 0.16 / 0.13 | — | no budget |
| worker.js | 7.73 / 3.57 | 8 / 4 | ok |

- **DrillTab is over the spec's growth allowance.** It is still inside its budget, but it is now +1.14 KB gz over origin/main (12.68). The perf report gave the spec allowance as +1.0, and HEAD was already at +0.93.
  - This round adds +0.21 gz: the at-risk `ownAvg` (it lives in `lib/drill.ts`, shared with the panels) and the R-4 retry state.
  - `icmFloor` / `withSpotUnits` were moved to `lib/drillUnits.ts` (DrillRun chunk) and the load-error text is shared with ErrorBoundary to keep it this small.
- **No budget was re-based.**

## Notes for the orchestrator
- New files:
  - `src/lib/drillUnits.ts`
  - `src/components/drillTable.css`
  - `tests/b58-fix.test.ts`
  - `qa/scripts/fx-B58-sat-medium.mts`
  - `qa/scripts/fx-B58-r4.cjs`
- QA scripts edited:
  - `qa/scripts/b58-tester-explore.cjs`: the T-3 expectation.
- Tests edited (spec changes from P-1 / P-3):
  - `tests/b60-satellite.test.ts`
- The heavy new test is the 10 solved safe-vs-medium spots, about 24 s. The whole suite still runs in about 50 s.
