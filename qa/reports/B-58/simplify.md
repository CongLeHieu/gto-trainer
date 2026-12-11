# B-58 simplify pass

Scope: the B-58 diff (`git diff origin/main...HEAD -- src`) on `feat/B-58-my-table`. These are quality changes only: nothing was committed, and the changes are in the working tree.

**Behaviour check.** A scratch harness compared HEAD against the working tree on 446,583 cases and found 0 differences. It covered:
- `generateSpot` and `generateDrillSpot` (5 events, 7 stages, 6 seeds, equal and random stacks, every set of node types);
- `satelliteSpot`;
- `tablePlan` on 36 tables, including 9-seat, HU and >100bb tables, with hero seats inside and outside the table and button seats 1, 2, n, 0 and 2.5, at turns 0, 1, 3 and 9. The comparison leaves out the new `rotation` field;
- `rotationNodeCount`, `nextTableSpot` (rotation on and off, turns 0, 2, 5 and 11) and `planInfo` (the old component against the new lib);
- `replaySpot` on 206 random, satellite and table records;
- `dealPremium`.

So the same seeds give the same spots, grades and units.

## Applied

| # | Change | Files |
|---|---|---|
| 1 | The table game is built once. `nodesAt(n, hero, types)` is the single node helper. `turnNodeCount(settings, types, t)` counts the drillable nodes of a turn from the rotated seat stacks with `pushFoldSkip` and builds no game. `tablePlan` uses it for the rotation count, and `nextTableSpot` uses it to skip empty turns. `rotationNodeCount` is now `tablePlan(…, rotate).rotation`. A rotation takes 1 game build instead of n+1. The seat order is now the shared `settingsSeatOrder(s, n)` in pushfoldMulti.ts, which `gameFromSettings` also uses. | `src/lib/drillTable.ts`, `src/lib/pushfoldMulti.ts` |
| 2 | The plan-preview cache (`planOf`) is keyed on the settings object plus `model\|pko\|nodes\|rotate`, so changing the hard share or another unread field reuses the plan. `TablePlan.rotation` stores the rotation count. | `src/lib/drillTableInfo.ts`, `src/lib/drillTable.ts` |
| 3 | `nextTableSpot` now builds the plan once, for the turn it deals. The skip loop counts nodes from stacks and builds no plan. | `src/lib/drillTableSpot.ts` |
| 4 | `tableMode` is removed. `tablePlan` uses `drillMode({ model, stage: drillStageOf(s.stage) })` (equivalent: early and mid both map to `'early'`). `planInfo` and `TablePanel` read `plan.game.mode`. `tablePko` is no longer used by the component. | `src/lib/drillTable.ts`, `src/lib/drillTableInfo.ts`, `src/components/DrillTable.tsx` |
| 6 | DrillRun dispatches the satellite scenario once: `satelliteScenario(stage, cfg) ? satelliteSpot(base, cfg, stage) : generateSpot(…)`, using the stage it already computed. `generateDrillSpot` stays as a thin wrapper documented as tests/bench only. `satelliteSpot`'s `rand` now defaults to `Math.random`. | `src/components/DrillRun.tsx`, `src/lib/drillSatellite.ts` |
| 7 | `spotFromStacks(base, c, bySeat, left, bounties, nodes)` in drill.ts is the shared tail of `generateSpot` and `satelliteSpot` (settings, then game, then the error check, then the spot). `toSeatOrder(xs, order?)` replaces the hand-written inverse seat order in `satelliteSpot` and `replaySpot` (table records pass their seats). | `src/lib/drill.ts`, `src/lib/drillSatellite.ts`, `src/lib/drillReport.ts` |
| 8 | Units are attached once, where a `Solved` is built, through `solved(spot, r, replay?)` in DrillRun. This covers random, table and replay spots. The Level-1 filter now runs on `s.r`, which carries the units as before. The ad-hoc `DrillSolution[number] & { sat?; floor? }` is replaced by `WithUnits<R>` from drillUnits.ts. | `src/components/DrillRun.tsx`, `src/components/DrillTab.tsx`, `src/lib/drillUnits.ts` |
| 9 (partly) | The pure `planInfo` and its cache moved out of the component into the lib. The hand-rolled `T` / `tableChunk{loaded,err}` / `tableReady` / `loadTable` / `retryTable` loader, its `useEffect` and its error line are gone. Only `TablePanel` is lazy, behind its `LazySlot`. The panel's lazy import also publishes `planInfo` to a one-field store that DrillTab reads. The R-4 behaviour holds: a failed load shows `LOAD_FAILED_TEXT` with "Thử lại" in the panel's LazySlot (inside Cấu hình), the retry loads the chunk, and table mode then works. `qa/scripts/fx-B58-r4.cjs` now opens Cấu hình and uses the LazySlot retry (5/5). `ErrorBoundary.tsx` went back to origin/main because `LOAD_FAILED_TEXT` no longer needs to be exported. See Skipped for why `planInfo` is not in `drillTable.ts`. | `src/components/DrillTab.tsx`, `src/components/DrillTable.tsx`, `src/lib/drillTableInfo.ts` (new), `src/components/ErrorBoundary.tsx`, `qa/scripts/fx-B58-r4.cjs` |
| 11 | The rotation turn now lives on `Active.turn` instead of the module global `tableTurn`. A `'resume'` start (Thử lại) keeps the previous run's turn, and every other start resets it to 0, as before. The table run raises one error: `new DrillSetupError(rotate ? NO_ROTATE_SPOT : NO_TABLE_SPOT, config.rotate)`. | `src/components/DrillRun.tsx`, `src/components/DrillTab.tsx` |
| 12 | `premiumNode` and the hard-class set used for premium deals are cached per report object (WeakMap, `perReport`). `playShare` is inlined as `rangeWeight(r.freq)`. The QA probe scripts that imported it define it locally. `TablePanel` uses `skipped.get(p.hero)` instead of `some` + `find`. | `src/lib/drillPremium.ts`, `src/components/DrillTable.tsx`, `qa/scripts/pc-B58-*.mts`, `qa/scripts/fx-B58-sat-medium.mts` |
| small | The `1.3` in DrillFeedback is now `SAT_SAFE_AVG` (drill.ts). The satellite buckets (`safe.lo`, `avg.hi`) and `SAT_MEDIUM.hi` use the same constant. | `src/lib/drill.ts`, `src/lib/drillSatellite.ts`, `src/components/DrillFeedback.tsx` |
| small | `pickDrillNodes` takes `R extends Pick<StudyReport,'rare'\|'forced'> & Parameters<typeof isDegenerate>[0]`, so the cast is gone. | `src/lib/study.ts` |

Spot generation moved to its own module, `src/lib/drillTableSpot.ts` (`generateTableSpot`, `nextTableSpot`). DrillRun is the only importer, so this code now sits in the DrillRun chunk. The plan chunk `drillTable.js`, which DrillTable shares with DrillRun, keeps only the plan. Without the move, item 1 put `drillTable.js` over its budget (2.36 / 1.26 KB against 2.25 / 1.3; HEAD was already at 2.246, 99.8%). The test imports changed paths only.

A new regression test, `tests/b58-simplify.test.ts` (7 tests), checks:
- on 25 random tables with odd button seats, `plan.rotation` equals the sum of the turn plans' nodes;
- `nextTableSpot` equals the old plan-per-turn loop;
- the plan cache is reused across unread draft fields and rebuilt for read fields;
- `toSeatOrder` inverts the seat order;
- `spotFromStacks` throws a `DrillSetupError` on an invalid game;
- `premiumNode` is cached per report, and `dealPremium` deals the same hands for the same seeds.

## Skipped

- **Item 5 (drop the `MAX_STACK_BB` pre-check).** Tests depend on its seat number, and `sg.errors` does not give one. `tests/b58-table.test.ts:128` expects the exact `Stack trên 100bb (ghế 5): …` and `tests/b58-edge.test.ts:120` expects `/ghế 5/`; `multiGameErrors` only says "Mỗi stack phải lớn hơn 0 và không quá 100bb". The pre-check stays.
- **Item 9, the "into lib/drillTable.ts" part.** In `drillTable.ts`, the plan chunk measured 2.52 / 1.33 KB, over the 2.25 / 1.3 budget. A static import from DrillTab would also add about 1.2 KB gz to DrillTab, past its 14.4 KB gz budget. `planInfo` and its cache therefore live in `lib/drillTableInfo.ts` instead: still a pure lib module, which only the lazy DrillTable chunk imports. One trade-off: the load-failure message now shows inside the (closed) Cấu hình disclosure, not next to Bắt đầu. Start stays disabled until the retry succeeds.
- **Item 10 (split ConfigPanel into RandomConfig / TableConfig).** The random-only and table-only controls are interleaved with the shared rows: row 1 (stage, table size, then the shared EV model), the stage note, the stacks rows, the node row with a different PKO checkbox per mode, then the panel or notes, then the shared hard-hand slider and modes. A split keeps that order only with about 4–5 slot props or a layout change. It would grow the code.
- **Merging `drillTable.css` into the drill stylesheet.** The drill styles are in `styles.css`, which is the eager `index.css`, and moving these rules there would grow `index.css`. The file stays as it is: lazy, with the DrillTable and DrillRun chunks.

## Checks

- `npx tsc -p .`: pass.
- `npm test`: 60 files, 1091 tests, all pass. This includes b58-table, b58-edge, b58-fix, b60, b61, b65 and the new b58-simplify.
- `npm run build`: pass.
- Browser scripts against `npx vite preview --port 4177`, each given the base URL as its first argument:

| script | result |
|---|---|
| smoke | 153/153 |
| b58-tester | 31/31 |
| b58-tester-explore | 38/38 |
| fx-B58-r4 (adapted to the LazySlot retry) | 5/5 |
| b6-tester | 79/79 |
| ta-tester | 41/41 |
| tb-tester | 56/56 |
| ux1-tester | 70/70 |
| fix1-tester | 34/34 |
| p3-tester | 31/31 |
| p3b-tester | 27/27 |
| b2-verify | 9 PASS, then SCRIPT ERROR (exit 2) |

The b2-verify failure is in the ICM tab: the script calls `fill("NaN")` on `input[type=number]`, which Playwright refuses. HEAD built unchanged (port 4178) stops at the same step with the same 9 passes, so this change did not cause it.
- The overwritten screenshot `qa/reports/B-6/tester-mobile.png` was restored.

**Bundles.** Sizes are in KiB, measured the way `bench/app.bench.mjs` does (file size / 1024 and default gzip).

| chunk | HEAD raw / gz | now raw / gz | budget raw / gz |
|---|---|---|---|
| DrillTab | 36.053 / 13.799 | **35.921 / 13.795** | 37.1 / 14.4 |
| DrillRun | 13.947 / 6.107 | 14.584 / 6.364 (now holds table spot generation) | 15.45 / 6.8 |
| DrillTable | 3.470 / 1.750 | 3.456 / 1.742 | 3.7 / 1.9 |
| drillTable (plan, shared) | 2.246 / 1.240 | 1.856 / 1.033 | 2.25 / 1.3 |
| drillSatellite | 2.841 / 1.524 | 2.620 / 1.402 | 2.9 / 1.6 |
| SessionReport | 11.091 / 4.801 | 11.031 / 4.763 | 12.7 / 5.5 |
| DrillFeedback | 5.214 / 2.485 | 5.219 / 2.484 | 6.05 / 2.9 |
| index.js / index.css | 186.085 / 62.325, 11.936 / 3.541 | 186.062 / 62.312, 11.936 / 3.541 | 200 / 65, 13 / 3.8 |

- Every chunk is within its budget.
- DrillTab shrank slightly.
- The drill chunks together went from 74.86 / 31.71 to 74.69 / 31.58.
