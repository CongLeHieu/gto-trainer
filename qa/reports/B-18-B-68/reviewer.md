# B-18 / B-68 code review (`git diff origin/main...HEAD`)

No critical finding. 2 major, 5 minor.
Repros: `qa/scripts/b18-reviewer.test.ts`, `b68-reviewer.test.ts`, `b68b-reviewer.test.ts`
(`npx vitest run --root . --dir qa/scripts <name>`). Times are Node, one thread, QA container under load.

## Findings

**R-1 (major, CONFIRMED) The tourneyRun bench is broken by a removed export.** `bench/tourneyRun.bench.ts:15,120`
imports `matrixStateBudget` from `src/lib/icm`, which no longer exists, and passes `{ stateBudget }` to
`bubbleFactorMatrix`, which no longer takes options. The run fails, and `npm run bench` chains with `&&`, so everything
after it (app bench, `check.mjs`) never runs. Neither tsc config catches it.
Fix: drop the import and call `bubbleFactorMatrix(g.stacks, g.payouts!, g.field)`.

**R-2 (major, CONFIRMED) FGS EVs carry an error larger than the accuracy Study states.** `src/lib/pushfoldMulti.ts`
`FUTURE_TARGET = 0.02`, `FUTURE_MAX_ITERATIONS = 60`. The next hands are solved loosely, but Study says exploitability
<= 0.0002bb and hatches only |dEV| < 0.05bb (`EV_TIE_BB`) as a tie. That exploitability is measured against the
approximate payoffs. Against the same solve with future target 0.0005 / 2,000 iterations (open-shove EV - fold EV):

| Case (payouts of a 9-place final table) | max EV-difference error | hands whose best action flips | largest margin of a flip |
|---|---|---|---|
| 6-max PKO, 3/8/14/6/9/20bb | 0.078bb | 12 | 0.055bb |
| 5-max, 3/8/14/6/9bb | 0.047bb | 5 | 0.028bb |
| 3-max, 3 hands | 0.018bb | 4 | 0.002bb |
| 9-max mixed | 0.011bb | 4 | 0.006bb |
| 4-max, 2 hands | 0.007bb | 1 | 0.0005bb |
| 9-max, all 10bb | 0.005bb | 1 | 0.0004bb |

So a PKO hand can be shown as a clear shove or fold when the tighter solve says the opposite. Part of the gap could be
equilibrium selection in the future hands; I did not separate the two.
Fix: tighten the target where it is cheap (<= 6 seats at 1 hand: 0.7-1.6 s now), and/or widen the tie band for FGS, and
say in the note that the exploitability does not include the error of the next hands.

**R-3 (minor, wait CONFIRMED in code, phone time PLAUSIBLE) Changing the spot does not stop a running FGS solve.**
`src/components/latestSolve.ts` (`ctl` comment, `useAutoSolve`). A spot change deliberately does not abort, because that
used to kill the worker. Study auto-solves, so with FGS on a full table one click on another stack, opener table or ante
waits for the whole old solve first: 7-15 s here for 8-9 seats on one thread. Drill requests share the same worker
queue. `fgsPoolSize` gives 0 helpers on 2 cores and 1 at <= 4 GB, so phones wait longest; the "5-15 giây" text
(`FgsSelect.tsx`) is then likely too low.
Fix: cooperative cancel now stops between games and keeps the caches, so abort a superseded request whose game has `fgs`.

**R-4 (minor, CONFIRMED) `fgs` is never validated.** `multiGameErrors` (`pushfoldMulti.ts`) accepts NaN, -1, 0.5 and
1.5; `gameFromSettings` only applies `Math.min`. 0.5 and 1.5 are treated as FGS, and 1.5 plays 2 hands (1.5 -> 0.5 ->
-0.5). There is also no upper bound: 9 seats with fgs 3 would run practically forever. Today's UI only sends valid
integers, so this needs another caller to bite.
Fix: in `multiGameErrors`, require an integer 0..`fgsMaxHands(n)` when present.

**R-5 (minor, PLAUSIBLE, no current caller) `gameUtility` and default-context `payoffs` crash on an FGS game.**
`pushfoldMulti.ts`: both use `newCtx()` without the matrix, then `gameValue` reads `ctx.mt!`. Preflop ICM never sets
`fgs`, so it is safe now; the "Plain ICM (no FGS)" comment is not enforced.
Fix: strip `fgs` in `gameUtility`, and throw a clear error in `gameValue` when `mt` is missing.

**R-6 (minor, CONFIRMED) Very large fields block the worker in the ICM engine's own limits.** `icm()` with 1,000,000
others (`MAX_OTHERS`): 3 s with 150,000 paid, 11 s with 500,000, 22 s with all paid. At the settings maximum (100,000
entries, 15,001 left) the full report takes 1.1 s, so normal use is fine. `raceGroupEquity` builds a fresh uncached grid
per group.
Fix: optional; lower `MAX_OTHERS` to the settings maximum of 100,000.

**R-7 (minor, CONFIRMED) Stale references.** `bench/budgets.json:333-334` still budgets `bundle.icmWorker.js`;
`docs/PREFLOP.md` (about lines 976, 1022, 1029, 1045) still describes `icm.approx`, merged fields and icmPool;
`bench/app.bench.mjs:559` mentions `solverField`; `src/lib/serial.ts` comments mention the ICM payoff pool / helpers.
QA scripts looking for `icmWorker` or "(gộp, xấp xỉ)" (`drill1-cores.cjs`, `drill1-perf-cores.cjs`,
`drill2-tester-helpers.cjs`, `fix2-tester.cjs`) no longer test anything real.

## Checked, no problem found
- **ICM numerics:** the pool is conserved to about 1e-11 or better for fields up to 1,000,000, 1 to all places paid,
  stack ratios up to 1e9 at the table and 1e12 between groups, zero-count groups and zero payouts. Everyone-paid tables
  give NaN bubble factors, not noise.
- **Cache keys:** `gameKey` includes `fgs`; `futureKey` has hands left, seat-ordered stacks and bounties, and the rest is
  fixed per solve. Field grids compare groups, payouts and columns exactly.
- **`futureGames`** returned one distinct key per game in all 6 cases tried.
- **Pool protocol (by reading):** solve ids, sticky cancel, inline fallback after a helper crash, and late replies hold.
  The longest single game was 0.6 s (4 seats, 2 hands), inside the 3 s cancel grace on this machine.
- **React state:** the Study and Push/Fold keys include `fgs`, so old results are marked stale; leaving the ICM / FGS
  comparison through "không" reads the current store.
