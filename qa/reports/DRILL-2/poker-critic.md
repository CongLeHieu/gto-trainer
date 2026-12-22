# DRILL-2 poker-critic (catch-up audit of PR #47, merge 5679980)

Scope: `git diff 5679980^1 5679980 -- src` (solveCache.ts, worker.ts one-path merge, study.ts `reportsFor`,
icmPool.ts / icmWorker.ts, serial.ts cooperative cancel, compute.ts / workerClient.ts, DrillRun / drillReport cache-flag
removal), the DRILL-2 spec in docs/BACKLOG.md and the existing QA reports in this folder. Focus: poker correctness.

**Verdict: I found no poker-math defect.** All four questions below were measured. Every comparison came out
bit-identical, with zero difference in frequencies or EV loss. Two minor items follow. Neither changes a score
today.

Scripts (they need `node_modules`, which this worktree does not have; they were run from a copy of `src/` + `tests/` with
`npm ci`):
- `qa/scripts/drill2-poker-audit.test.ts`: parts A–D below
- `qa/scripts/drill2-poker-audit-bigicm.test.ts`: part C on fields large enough to trigger the ICM pool path

## What was checked and measured

### A. Reused or sub-game cached solves vs a fresh full solve of the same spot
Setup: a real `solveCache({main:24, probation:16})` and `cachedSolve` with the real `solveMultiPushFold` behind
`reportsFor`. The request sequence covers every branch of the new rule:
1. first urgent request: a sub-game solve;
2. urgent hit on that sub-game;
3. urgent request with an earlier opener: re-solve from the earlier opener only;
4. non-urgent request: full solve;
5. urgent request served from the full entry.

Every report returned was compared with `studyReport` of a fresh full solve. The comparison deep-equals all fields
except `reach`, including freq, evAction, evFold, diffBb (EV loss), band, equity, pCalled, villain range, responders,
chipValue, rare / nodeReach, breakEven, exploitability, iterations, icmApprox and bf.

| Spot | Seats | Solves (fromSeat) | Reports compared | max \|Δ freq\|, \|Δ EV loss\| |
|---|---|---|---|---|
| ICM PKO bubble, field stacks (gg, 200 runners, seed 21) | 8 | 6 → 4 → 0 | 9 | 0 |
| ICM final table, random stacks 3–20bb | 6 | 4 → 2 → 0 | 12 | 0 |
| chipEV 9-max, random 5–20bb | 9 | 7 → 5 → 0 | 10 | 0 |

Why it is exact: the solver does backward induction per opener (pushfoldMulti.ts:345–378). It solves opener k only from
k's own confrontations and the value of the later openers. In this model folded hands carry no card removal. So positions,
stacks, antes, ICM payouts and bounties of a sub-game are all identical to the full game's for openers ≥ fromSeat.
The cache key `gameKey` (pushfoldMulti.ts:776) is the whole `MultiGame`: stacks in action order, ante, mode, field,
bounty, and a 64-bit hash of the payouts. A reused entry therefore always belongs to the same spot. The urgent rule
serves an entry only when `from ≤ need.fromSeat` (solveCache.ts:59). When it re-solves, it starts from
`min(from, need.fromSeat)` (solveCache.ts:66), so it never serves a node outside the entry's solved openers.

Also verified:
- The solver is deterministic, so a cached entry equals a re-solve.
- All drill, Study and replay requests use the same `STUDY_SOLVE` target, so the "relabel to a looser target" branch
  never applies inside the drill.

### B. Can a cancelled or partial solve be cached or used for scoring?
No.
- A `CancelledError` thrown in the table phase, or at the `check()` before CFR (worker.ts:96–101), rejects inside
  `solve()` before `cache.set` (solveCache.ts:66–68). Measured: the cache stays empty and the next request solves.
- A partial ICM table is never returned: icmPool.ts has a sticky `dead` flag, and late helper replies return before `put`.
- CFR itself cannot be interrupted. A cancel that arrives during CFR stores a **complete** solve. That is correct, and
  then no report is built (worker.ts:103–106).
- On the client, a cancelled id's late result or progress is dropped (`take()` / `cancelled`, workerClient.ts).
- DrillRun also discards results from an old generation (`g !== gen`).
- Nothing partial can reach `answerSpot`.

### C. ICM helper memory cap and idle release: effect on ICM numbers
None.
- `icmPoolSize(8, 2) = 1`, `icmPoolSize(8, 8) = 3`, `icmPoolSize(8, undefined) = 3`. The cap changes only how many
  threads evaluate the same lists.
- In Node (0 helpers, the same path as 2-core devices, `deviceMemory ≤ 4` with no spare core, and the second worker), the
  table built by the worker's own loop was compared with the inline evaluation:

| Field | fromSeat | DP states | Table entries | Merged (approx) | Solve identical |
|---|---|---|---|---|---|
| 1,000 | 5 | 1.4e7 (inline, below POOL_MIN_STATES) | null | no | yes |
| 1,000 | 0 | 9.8e7 | 93 | no | yes |
| 5,000 | 5 | 2.6e7 | 13 | yes | yes |
| 5,000 | 0 | 1.9e8 | 93 | yes | yes |

- The F-6 "base once" protocol was checked by reading the code, because Node has no Worker.
  - Per helper, `setup` comes before that solve's lists, and messages to a worker are FIFO.
  - Lists still queued from a cancelled solve run against the old setup, and their replies are dropped.
  - A helper restarted after a crash has no setup. Its lists then fail with "thiếu dữ liệu", and the caller drops the
    helper and evaluates the list inline. The values are the same.
- Idle release only terminates helpers (their DP layers are lost). It never runs during a table: `idle.start/end`
  bracket each table and solves are serial. It costs time, not accuracy.

### D. Extra drill hands stay inside the chosen hero stack range, and stay realistic
Sample: 2,400 spots. Stages early / mid / bubble / itm / finalTable × hero ranges 5–10, 10–15, 12–20, 3–8 × field
(heroSeats any, btnSb) / random stacks.

For each spot, `drillSolvePlan(candidates, urgent ? 1 : 3)` gave 24,895 planned nodes:
- hero stack outside [minBb, maxBb]: **0**;
- call node facing an opener deeper than 20bb: **0**;
- nodes failing `pushFoldNodeOk`: **0**.

DRILL-2 did not change node selection: `reportsFor` uses the same `drillSolvePlan` / `pickDrillNodes`. Which cache entry
serves a request does not change which hands are dealt, because the plan depends only on the request.

## Findings

### P-1 (minor): `reach` of the same drill spot is a number or NaN depending on which cache entry served it
- **Evidence.** study.ts:454 sets `reach: res.fromSeat > 0 ? NaN : res.reach[k] * pNode`. In run A, the same node got a
  finite `reach` when served by the full entry (steps 4 and 5) and `NaN` when served by the sub-game (steps 1 and 2).
  Every other field was identical.
- **Impact today.** No drill code reads `reach`. The only reader is StudyTab.tsx:332, and Study requests are never
  served by a sub-game (`from === 0` is required for non-urgent requests). No impact today.
- **Risk.** It is a trap for a future drill UI or record field that shows "P(tới tình huống này)". The same spot would
  show a number one time and "NaN%" the next.
- **Fix.** Drop `reach` from drill reports, for example by making it optional and omitting it when `pick` is non-null
  in `reportsFor`. Or keep it NaN for every drill report regardless of the entry's `fromSeat`, so it is deterministic per
  request kind.

### P-2 (minor): no regression test runs the cache policy end to end against the real solver
- **Evidence.**
  - tests/drill2-fixer.test.ts:117–157 and drill2-tester.test.ts check the urgent / reuse / full-resolve sequence with a
    **stub** solver.
  - tests/drill1-subgame.test.ts and drill2-cache.test.ts:117 check sub-game exactness without the cache.
  - No test ties the two together. That combination is the property a player relies on: "a replayed or urgent hand is
    scored exactly as a full solve would score it".
  - A future change could break it with all tests green. Two examples: a solver change that reads an earlier seat (card
    removal from folders, a limp tree), or a key that drops a field.
- **Fix.** Promote `qa/scripts/drill2-poker-audit.test.ts` part A into `tests/` (≈ 8 s), keeping the three spots, or at
  least the ICM PKO one.

## Notes (not DRILL-2 defects)
- The exactness above holds *within the model*, which has no card removal from folded hands. drill1-subgame.test.ts and
  the `fromSeat` docs say so. If card removal is ever added, sub-game reuse becomes an approximation, and the cache rule
  (`from ≤ need.fromSeat`) would need revisiting.
- Urgent requests plan for one node, so their extra hands come only from openers at or after the first candidate's
  opener. That biases the extra hands toward later positions. This dates from DRILL-1, DRILL-2 did not change it, and it
  belongs with the deferred realism items B-87…B-90.

## Ideas
- Show a small "(đã giải sẵn)" or "(cache)" tag in the drill feedback, as Study already does, so a student who notices
  an instant hand knows it is the same solve and not a shortcut.
- Once part A is a test, add a fourth spot with a classic ante and a 9-max PKO final table, so every ante type and bounty
  form is covered by the reuse-equals-full check.
