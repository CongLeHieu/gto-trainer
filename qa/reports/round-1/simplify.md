# Round 1: /simplify cleanups

These are quality cleanups only. On the same matrix and seed, solver and matrix-builder output is unchanged. Checked by a before/after snapshot: `buildEquityMatrix` eq/w, shipped-matrix weights, and `solvePushFold` push/call/sbEV at 5/10/15bb on the shipped matrix and at 8bb on a built matrix are all identical. The generator's `part` output is byte-identical to the old script.

| # | Item | Status | Files |
|---|------|--------|-------|
| 1 | `N_CLASSES`, `blockingWeights` (counts only), `validComboPairs`, `pairEquity(i, j, samples, rand, stratified?)` exported; generator uses them (`stratified=true` keeps its cycled pick) | done | `src/lib/pushfold.ts`, `qa/scripts/gen-equity-matrix.ts` |
| 2 | Removed dead progress code: `buildEquityMatrix(samplesPerPair, seed)`; no `onProgress`/`progress` in `compute.ts` | done | `src/lib/pushfold.ts`, `src/lib/compute.ts`, `qa/scripts/pc-misc.ts`, `qa/scripts/pc-pushfold.ts`, tests |
| 3 | Solver: payoff matrix `P` and row weight totals computed once, scratch buffers reused; `DEFAULT_ITERATIONS` exported; worker caches results by `stack\|iterations` and loads the matrix JSON with a dynamic import on the first push/fold request (separate 85 KB chunk; a failed load can be retried) | done | `src/lib/pushfold.ts`, `src/lib/worker.ts` |
| 4 | SolverTab uses `DEFAULT_ITERATIONS`; the sample count comes from the worker result (`PushFoldSolution.samplesPerPair`, shown after the first solve). EquityTab shows ±`50/sqrt(samples)`% | done | `src/components/SolverTab.tsx`, `src/components/EquityTab.tsx` |
| 5 | TrainerTab: one `closest()`-based target check, one keydown listener using a ref, stale comment removed, `VERDICT_NOTE` rendered once (`.severe` class), raise freq from `grade().raise`; history updated locally after a save; stats fetched per user id with a cancelled flag (`statsReq` removed; logout still clears history; a save that resolves after a user switch is ignored) | done, with one deviation (below) | `src/components/TrainerTab.tsx`, `src/lib/trainer.ts`, `src/styles.css` |
| 6 | `OPEN_SIZE` in presets, used for the text in TrainerTab and RangesTab; `boundaryClasses` memoized per range (WeakMap) | done | `src/lib/presets.ts`, `src/lib/trainer.ts`, `src/components/RangesTab.tsx` |
| 7 | Tests: `rangePercent` replaces local `pct`; `idx`/`labels`/`shippedMatrix` moved to `tests/helpers.ts`; removed the duplicated edge frequency tests and the `rangePercent stays within [0,100]` test that no longer asserted anything; stale bug comments fixed; stability test runs one 10bb 10000-iteration solve against a shared 5000-iteration result (5/10/15bb fractional-cell check kept at 5000) | done | `tests/*.ts` |
| 8 | `schema.sql`: idempotent `do $$` block adds missing CHECK constraints `NOT VALID`, using Postgres's default names so fresh installs get no duplicates | done (ran twice on a local PG16 against old-style tables: added the 5 missing, kept the existing one) | `supabase/schema.sql` |

**Deviation on item 5.** The exact selector `input,select,textarea,button,a,[contenteditable],[role=button]` would bring back round-1 bug **T-6**: R/F would stop working after a position checkbox is clicked. The smoke test caught this. The single check is now split into two `closest()` selectors:
- `TEXT_ENTRY` (text inputs, textarea, select, contenteditable) blocks every shortcut.
- `CONTROL` (`input,button,a,[role=button]`) only keeps the control's own Space/Enter.

**New tests** (in `tests/round1-fixes.test.ts`): `blockingWeights` and `validComboPairs` counts, `pairEquity` in random and stratified modes, `boundaryClasses` memoization, `grade().raise`, `OPEN_SIZE`.

## Results
- `npx tsc -p .`: passes
- `npm test`: 75/75 pass (3 files), about 5s (was about 11s)
- `npm run build`: passes; `equity-matrix-*.js` is now a separate lazy chunk
- Smoke test (`qa/scripts/smoke.cjs` against `vite preview`): 59/63, no page errors; all trainer and solver key/flow checks pass. The 4 failures are outdated expectations in the script from earlier round-1 fixes: `A2s+;` is now valid (`;` separator), equity shows 1 decimal, and the max stack is 20bb so the 25/30bb checks get clamped. Also, after R on a focused checkbox the script presses Space, which toggles the checkbox (intended). It needs a body click first, otherwise the run times out.

## Note: commits made outside this agent
While this pass was running, something outside this agent made three "WIP: simplify cleanups in progress" commits on `qa/round-1-fixes` (`7eb56d7`, `bceae22`, `63932a9`). They hold this pass's changes and the round-1 fixes that were uncommitted before it. `63932a9` also picked up a temporary file, `qa/scripts/_smoke-tmp.cjs`. It is deleted in the working tree (an unstaged deletion), and no history was rewritten. The remaining changes (this report and the temp file's deletion) are uncommitted.
