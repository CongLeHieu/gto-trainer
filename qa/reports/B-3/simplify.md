# B-3 /simplify cleanups (feat/B-3-pushfold-multiway)

Quality-only pass. The solver output is unchanged (see "Output equivalence"). Nothing is committed.

| # | Item | Status | Files |
|---|------|--------|-------|
| 1 | One `effectiveChoice(settings, choice)` ('settings' source without ≥2 stacks → uniform + PKO off), plus `hasSeatStacks(s)`. gameFromSettings applies it itself; MultiPushFold memoises it (`useMemo`, returns `c` itself when nothing changes). The `\|\| !hasStacks` / `&& hasStacks` checks are gone. | done | src/lib/pushfoldMulti.ts, src/components/MultiPushFold.tsx |
| 2 | MultiPushFold: `busy = controller !== null`; one module-level `done(patch)` reset; opener/caller clamped only in Results; `effStack = Math.min(...stacks)`; `Results` is `memo` and uses the module-level `setOpener`/`setCaller` directly; per-row shove / BB-call percentages memoised per result. | done | src/components/MultiPushFold.tsx |
| 3 | Abort API: `compute(req, { onProgress, signal })`, `computeLatest(channel, req, onDone, { onProgress, signal })`; `Cancel(abort?)` and the `ABORTED` sentinel are removed (rejects with `signal.reason`). The component holds an `AbortController`; the dead `store.get().cancel?.()` is removed. worker.ts notes that aborting restarts the worker and drops the lazy chunks and caches. | done | src/lib/compute.ts, src/lib/worker.ts, src/components/MultiPushFold.tsx |
| 4 | SolverTab view state in a `moduleStore` (`let savedView` removed). | done | src/components/SolverTab.tsx |
| 5 | pushfoldMulti internals: shared `stackKey(sorted)`; `posts(g)` computed once and passed down (optional trailing `pg` parameter on stealStacks/showdownStacks/tieStacks/forcedCaller, so the public signatures still work); one IcmCtx per solve (`icmStateCap` once; the chipValue base evaluation reuses the payoff cache, and `icmApprox` is still taken from the payoffs only); `icmStates` uses icm.ts `fieldGroups`/`fieldCount`; icm.ts `groupLevels` is now exported and `solverField` uses it (`fieldMemo` dropped: closed-form counts with early exit); `bountyWorth()` shared by `utilities` and `bountyBb`, with `bbPerBuyIn()` shared by `gameFromSettings` and `bountyBb`; forced callers skip the call/fold-value work in `evaluate`; one `decides` list for every forced-caller skip; no redundant final `evaluate` after the CFR loop (the loop always ends right after an exploitability check of the average strategies, with a guard for `maxIterations < 1`). | done | src/lib/pushfoldMulti.ts, src/lib/icm.ts |
| 6 | Hot loop: `pr[h] = push[h]·R[c][h]` in one reused buffer; `w·win`, `w·tie` and `1/rowW` precomputed once per matrix (WeakMap `matrixTables`); the worker builds the TieEquityMatrix once (`getTieMatrix`), so the WeakMap hits. | done | src/lib/pushfoldMulti.ts, src/lib/worker.ts |
| 7 | `src/lib/lru.ts`: `lru(max)` (worker `multiSolved`, tournament `payoutCache`: it was FIFO and is now true LRU) and `lazy(load)` (getMatrix / getTieMatrix, retry after a failed chunk load). | done | src/lib/lru.ts, src/lib/worker.ts, src/lib/tournament.ts |
| 8 | No longer exported: DEFAULT_MAX_ITERATIONS, DEFAULT_TARGET, Payoffs, MultiSolveOptions, SOLVER_WORK_BUDGET, icmEvaluations, icmStateCap; ABORTED and Cancel are removed. `MultiPushFoldResult.chipValue` is dropped because only a test read it; that assertion now checks the exploitability it fed (`>= 0`). Aliases inlined (`steps`, `push = avg`, `cache`, `share/pool/chips`, the `c = ch` channel alias). SOLVER_STATE_BUDGET, icmStates and solverField stay exported because tests and qa scripts import them. | done | src/lib/pushfoldMulti.ts, src/lib/compute.ts, tests/pushfoldMulti.test.ts |
| 9 | `BB_ANTE`, `chip()` and `pct()` moved into tests/helpers.ts; the three B-3 test files import them. | done | tests/helpers.ts, tests/pushfoldMulti.test.ts, tests/b3-fix.test.ts, tests/b3-pushfold-multi-edge.test.ts |
| — | Keep tabs mounted instead of module stores; typed ComputeError codes | skipped (as instructed) | — |

New test: tests/b3-simplify.test.ts covers the LRU order and refresh, lazy retry after a failure, and effectiveChoice (it returns the same object when nothing changes; with 'settings' and no stacks, gameFromSettings gives uniform stacks and no bounty).

## Output equivalence
- qa/scripts/b3-simplify-snapshot.mts (new) hashes `gameFromSettings` and the solve for: chipEV 9-max 10bb, ICM bubble (stars freezeout, 151 left), PKO per-seat chipEV, PKO per-seat ICM, and HU 10bb.
- push / call / reach / iterations / forced / icmApprox / settings game: **identical** before and after (the "rounded" hashes are equal; the HU hash is equal).
- The exploitability numbers differ only in the last ulp (e.g. 0.00793176005110358 → 0.007931760051103569), because `w·win`, `w·tie` and `1/rowW` are precomputed (a different floating-point association). That does not change any strategy or any iteration count.
- `solverField` vs the old loop, 20,000 random inputs (0–4 groups, empty groups, caps from 10 to 1e9): 0 differences.

## Performance note
The first version looped `for (const c of decides)` inside `evaluate`. That made the solve 5–15% slower in V8, measured A/B against HEAD in the same process. With indexed loops over an Int32Array `decides`, a direct A/B over 11 interleaved runs (median) gave chipEV 9-max 440 → 378 ms, PKO 494 → 467 ms and ICM bubble 1391 → 1360 ms. A comment in the code records why the loop is indexed.

## Other change
qa/scripts/b3-fixer-ui.cjs: the P-2 check expected "stack hiệu dụng", but HEAD 30efb46 deliberately changed the label to "stack ngắn nhất" when per-seat stacks are used. So that check already failed on HEAD. Its expectation now matches the intended label.

## Results
- `npx tsc -p .`: pass
- `npm test`: 15 files, 299 tests, all pass
- `npm run build`: pass
- vite preview :4173: `qa/scripts/smoke.cjs` 86/86, `qa/scripts/b3-tester.cjs` 75/75, `qa/scripts/b3-fixer-ui.cjs <fixtures>` 17/17 (abort, re-solve, cache label and progress included)
- `BENCH_PREV=B-3-fix npm run bench -- B-3-simplify`: **0 budget failures** (qa/reports/B-3-simplify/bench-results.json). multiway.solve.9max.chipEV 416 → 364 ms; the other multiway solves are within noise. The HU `pushfold.solve.*` numbers moved ±19% on code nobody changed, which is machine noise. `bundle.icm.2.js` (main-thread icm chunk) grew 1.23 → 1.42 KB gz because `solverField` now pulls in `groupLevels`/`fieldGroups`. That is still under its 1.50 KB budget, but close.
