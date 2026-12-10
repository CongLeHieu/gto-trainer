# P3-1b /simplify cleanups

Scope: `git diff origin/main...HEAD -- src scripts vercel.json` on `feat/P3-1b-preflop-grid`. These are quality changes only, and nothing is committed.

**Hard constraints held:**
- The solver output and the shipped grid are byte-identical.
- `PREFLOP_GRID_FINGERPRINT` (`a9d53ec796`) and `public/preflop/76e8e12981/` are unchanged (`git status`: neither is modified).
- All **189 files / 945 sub-games** were rebuilt with `npm run build:preflop -- --only <all 189>`. Result: "identical to public/preflop/76e8e12981/" (118 s, 4 jobs). `--only` never writes into public/preflop.
- A scratch hash covered the full `PreflopOpenerResult` JSON (every freq and EV as a float string). It ran over 6 live solves (classic / HU / ring / off-grid open 2.3 / `allowRaise: false` / `flats: 'all'`) and 4 decoded grid profiles through `evaluatePreflopProfile`. The hash was identical before and after: `88202195…45dd`.

## Applied

| # | Item | Files |
|---|------|-------|
| 1 | Added `nodeEvs(keys)`. It computes only the requested nodes' conditional EVs, and the reach weights lazily per responder, only when a responder node needs them. `result()` builds on it. `publish()` now computes just `open` / `vsRaise` EVs for its two display passes instead of two more full `result()` calls (no freq copies, no reach weights for the open pass). `purifyOnce` uses `viewEvs()` (EVs only, no freq copies). The unused `result` export of the subgame was dropped. | `src/lib/preflop.ts` |
| 2 | `evaluateDecoded` moved to `preflopGrid.ts`. It is used by `preflopService.ts` (`fromGrid`) and `preflopGridBuild.ts` (`buildGridFile`). | `preflopGrid.ts`, `preflopService.ts`, `preflopGridBuild.ts` |
| 3 | `preflopGridRef` is derived from `canonicalPreflop` (`file` = the canonical game's file name, `kFile` = `c.k`). Its duplicate `shift` is gone. `fromGrid(c)` takes only `c`, and `get` keeps an `onGrid` boolean. `servedOpeners` takes `shift` from `canonicalPreflop`. Tests that read `ref.shift` now assert the same values via `kFile` / `canonicalPreflop(g, k).shift`, so they are not weakened. | `preflopGrid.ts`, `preflopService.ts`, `preflopGridBuild.ts`, `tests/p3-grid.test.ts` |
| 4 | The game is compared by `preflopKey(d.game, d.k) !== preflopKey(c.game, c.k)`. I chose this over the file name because a ring file name does not encode `n`, so a name compare would accept a ring file holding a 6-max game. The key also covers `k`, flats, raises and realization. The p3b-edge "another game" test still passes. | `preflopService.ts` |
| 5 | `isNum` / `isInt` / `isObject` from `num.ts` replace the local `isNumber`, the `!f \|\| typeof f !== 'object'` check and `Number.isInteger`. | `preflopGrid.ts` |
| 6 | Added `largestRemainder(raw, total, tie = index order, { eps, remScale })` in `num.ts`. `quantizeRow` calls it with the defaults (exact remainders, first action wins ties). `pctRow` calls it with `eps 1e-9`, `remScale 1e6`, and the tie rule "smaller frequency, then index". Proof it is exact: the arithmetic is the same operations in the same order. A fuzz check compared old vs new on 300,008 rows (random, 1/200 steps, 1/3 steps, tiny/zero rows, negatives) with 0 mismatches. The full 189-file `--only` rebuild is identical, and the pctRow tests (p3b-fix P-7) pass. One detail: quantizeRow's old loop wrapped `i % length`, but the remainder total is < length, so it never wrapped. The bounded loop is equivalent. | `num.ts`, `preflopGridBuild.ts`, `preflopStudy.ts`, new `tests/p3b-simplify.test.ts` |
| 7 | `decodeOpener` records `actions` per infoset (`DecodedOpener.actions`, in the profile layout). `servedOpeners` uses `d.actions.vsRaise` instead of a second `walkGridOpener` pass. | `preflopGrid.ts`, `preflopGridBuild.ts` |
| 8 | Added `remapEntry(e, n)` in the service. It remaps the result with `remapOpenerResult` and slices the equities by the same shift. `serve` no longer shifts the equities separately. | `preflopService.ts` |
| 9 | `stretchedEquities` uses `lru(8)` per matrix. It used to be a hand-rolled Map with FIFO eviction; the values are unchanged. | `preflop.ts` |
| 11 | Build script: `x.target < PREFLOP_BUILD_TARGET` replaces the literal `0.001`. `report(texts, contentId, fingerprint)` takes the already-read texts: a full build reads the files once for the content id and the report, and `--check` reads them once. The parsed files are typed as `PreflopGridFile` (the inline cast is gone). | `scripts/build-preflop.ts` |
| 12 | vercel.json has one header block, `/(assets\|preflop)/(.*)` → `public, max-age=31536000, immutable`. `ignoreCommand` is unchanged. | `vercel.json` |
| note | `PreflopGridNote` and the new `PreflopSource` (`'grid' \| 'solve'`) are exported from `preflopService.ts`. `preflopStudy.ts` imports them type-only (`PF_SOURCE`, `gridNoteText`) instead of restating the unions, and `Entry` / `PreflopSolution` use `PreflopSource`. | `preflopService.ts`, `preflopStudy.ts` |
| note | `SolveState.running.started` is now required (`{ key: string; started: boolean }`). Both writers already set it. | `src/components/latestSolve.ts` |

## Skipped

- **Item 10 (drop `onInput` from the grid stack slider): skipped. It reintroduces QA P3-1b T-3 / R-7.**
  - I applied it, and `p3b-tester-explore` failed: "27bb: slider set to its current thumb position (25) returns to 25bb" (63/64).
  - The cause: off the grid, the thumb sits at the nearest grid notch. Choosing that notch does not change the input's value, and React's `onChange` on a range input is deduplicated on the value, so it does not fire. `onInput` (keyboard, programmatic) and `onPointerUp` (click, drag) do fire.
  - I restored `onInput` and extended `pickGridStack`'s doc comment to explain why all three handlers are needed. After that the explore script passes 64/64.

Nothing else was skipped.

## Checks (final tree)

| Check | Result |
|-------|--------|
| `npx tsc -p .` | pass |
| `npm test` | 51 files, **925 passed**. This includes AC 5 staleness (fingerprint = `PREFLOP_GRID_FINGERPRINT`), AC 6 determinism (HU files rebuilt = committed bytes), the p3-fix golden cases, the p3b-fix `pctRow` tests, and the new `tests/p3b-simplify.test.ts` (4) |
| `npm run build` | pass |
| `npm run build:preflop -- --check` | exit 0: 189 files, content id matches, §5.4 bands all pass, trend checks 3159/3159 |
| `npm run build:preflop -- --only <all 189>` | identical to `public/preflop/76e8e12981/` |

**Browser scripts** (`npx vite preview --port 4177`, base URL `http://localhost:4177/`, final build):

| Script | Result |
|--------|--------|
| smoke | 147/147 |
| ux1-tester | 70/70 |
| b6-tester | 79/79 |
| ta-tester | 40/40 |
| tb-tester | 72/72 |
| p3-tester | 31/31 |
| p3b-tester | 27/27 (grid 76e8e12981) |
| p3b-tester-explore | 64/64 |

All scripts exited 0 with no console or page errors. Some totals vary from run to run because the scripts add timing-dependent records.

Overwritten artefacts were restored from a pre-run copy: `qa/reports/B-6/tester-mobile.png`, `qa/reports/P3-1b/tester-mobile-390.png`, `qa/scripts/smoke-results.json`, `qa/scripts/b6-tester-results.json`. `diff -r` against the copy is clean.

**Bundle budgets** (`npm run bench`, check.mjs vs P3-1b-perf):
- Every bundle and preflop budget passes.
- The one failure is the known, pre-existing `drill.spot.9max.icm.pko.bubble.p90`: 9,852 ms vs 8,000. It was 9,685 in P3-1b-perf and 11,131 in P3-1b-fix (B-22 / B-6 F-1). This diff does not touch that path.
- Effect of this diff alone (HEAD build from `git archive` vs the working tree, gzip -9):

| Chunk | Change |
|-------|--------|
| `index.js` | +289 B raw / +139 B gz (`largestRemainder` joins `num.ts` in the entry chunk) |
| `PreflopStudy.js` | −151 B / −78 B |
| `preflopService.js` | +128 B / +14 B |
| `num.js` (worker) | +55 B / +30 B |
| All chunks, net | +321 B raw / +120 B gz |

  `index.js` is 61.5 KB gz against a 65 KB budget.
