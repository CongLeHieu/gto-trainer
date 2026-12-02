# B-5 reviewer report (feat/B-5-study, diff origin/main...HEAD)

Scope: src/lib/study.ts, the `evs` option of pushfoldMulti, the worker `study` request (LRU, progress, abort), StudyTab state and effects, validation.
Checked and found correct: the `evs` option only copies arrays the solver already builds, so outputs without it are unchanged (pushfoldMulti tests pass). The EVs are taken after the last `evaluate` on the final average strategies. Position mapping from the BB (including HU and 3-handed), node clamping and validation are right. Card removal in `vsRange` and in the opener's range at a call node (push × Π(1 − call of the players in between)) matches the solver. The chipEV/ICM/PKO units in formatEv/formatDiff are consistent with `buyIn` and `poolBuyIns`. Worker progress is [i·n + done, total]. computeLatest + abort ordering is right: an aborted call never reaches onDone, and the next request is queued until the rejected one settles. `npx vitest run tests/study.test.ts tests/pushfoldMulti.test.ts`: 34/34 pass.

## R-1 (major) An unreachable call node is shown as a 50% mixed strategy with every EV difference at 0 — CONFIRMED
src/lib/study.ts:236-251 (studyReport, call branch); solver behaviour at src/lib/pushfoldMulti.ts:605 and :630-635.
If a player between the opener and the hero is a forced caller (for example an SB who is all-in on the blind), or the opener never shoves, the node cannot be reached: `atNode` is all zeros, so `reach` is 0. The solver never trains the hero's call strategy there (reachW = 0, so the regrets stay 0) and returns its initial 0.5 everywhere. evCall equals the fold value for every hand.
Repro: `qa/scripts/b5-reviewer-unreachable.test.ts`. 4-handed, stacks [10, 10, 0.5, 10], no ante, node BB call vs BTN (SB folded). Output: `reach 0, pct 50.0, mixed 169, diff [0,0,0…], equity NaN`. The UI shows "50% call, 169 mixed hands, EV +0.000", and the borderline list contains every hand at 0bb. This is reachable with per-seat stacks from the settings.
Fix: in studyReport, flag `unreachable` when reach (or pNode) is 0. In StudyTab, show "Tình huống này không thể xảy ra (…)" instead of the grid, borderline list and summary. Alternatively, report it through `studyNodeErrors` from the game's `forced` matrix. Add a regression test.

## R-2 (minor) Changing only the node (hero/opener) during a solve aborts the solve and empties the worker cache — CONFIRMED (code reading)
src/components/StudyTab.tsx:61 (key = games + node), :73 (`running?.ctl.abort()`); src/lib/workerClient.ts abort → `stop()`.
Every key change aborts the request that is running. The node is part of the key, and aborting terminates the interactive worker. Scenario: a 9-max ICM compare takes 3.5–8 s (bench budgets). While it runs, the user switches hero from BTN to CO. The same games are re-solved from scratch, and the 8-entry `studySolved` LRU, `multiSolved`, the Push/Fold results and the lazily loaded matrix chunks are all lost (the matrix is decoded again).
Fix: abort only when the running request's games differ (compare a `gamesKey` without the node). Otherwise let computeLatest queue the new request: it then becomes a worker cache hit (≈5 ms).

## R-3 (minor) Clicking "Solve" during the 200 ms debounce starts two solves, and the first one can no longer be cancelled — PLAUSIBLE (reasoned)
src/components/StudyTab.tsx:88-92 (effect deps `[key, sp.errors.length, cancelledKey]`, the timer captures `solve` from an earlier render).
The Solve button is visible during the debounce (`solved?.key !== key`). A click starts R1 and sets `running`. The deps do not change, so the timer is not cleared. 200 ms later the old closure runs `solve()` with the old `running` (null): it creates a new controller and queues R2 on the channel. R1's controller is lost. "Huỷ" now only cancels the queued R2, and R1 keeps the worker busy until it finishes (its result is dropped). R2 is then a cache hit, so this mostly costs CPU time and a "Huỷ" that does not work.
Fix: in solve() and in the timer, read the live state (`store.get().running`) and skip when `store.get().running?.key === key`. Alternatively, clear the pending timer when solve is called manually.

## R-4 (minor) The "effective stack" label for an open shove uses the smallest stack behind the hero — CONFIRMED (code reading)
src/components/StudyTab.tsx:97: `Math.min(hero, ...stacks.slice(hero + 1))`.
For an open shove, the effective stack is min(hero, the largest stack still to act). Example (per-seat stacks): BTN 20bb, SB 3bb, BB 25bb. The label says "stack hiệu dụng 3bb" when it should say 20bb.
Fix: `Math.min(stacks[hero], Math.max(...stacks.slice(hero + 1)))` for open nodes. Keep the min with the opener for call nodes.

## R-5 (minor) "Theo thiết lập (ghế X)" can label a different seat from the one solved — CONFIRMED (code reading)
src/lib/study.ts:47-54; src/components/StudyTab.tsx:111, :115.
With `heroFromBb = null`, the settings hero is clamped silently: a BB hero in open mode becomes the SB, and a UTG hero in call mode becomes UTG+1. The select still shows "Theo thiết lập (ghế X)". The node title is correct but contradicts the select. Separately, choosing "Facing shove" turns the "settings hero" choice into the BB (`heroFromBb ?? 0`), and switching back to Open then leaves the SB as hero.
Fix: when the clamped node differs from settingsHero, show a note or select the clamped position explicitly. Keep heroFromBb = null when switching to call if the settings hero is a valid caller.

## R-6 (minor) The bounty comparison re-enables PKO with uniform stacks — PLAUSIBLE (design)
src/lib/study.ts:93-96.
`compare === 'bounty'` forces `pko: true`, even after effectiveChoice (or the UI at StudyTab.tsx:131) turned PKO off for uniform stacks. The B-3 P-2 rule exists to prevent exactly this ("everyone covers everyone"). BountyExplain warns about it, so this may be intended. If so, record it in PARITY/BACKLOG. If not, disable the bounty compare button when the effective stack source is uniform.

## Not issues / notes
- Worker study LRU(8): memory is small (≈ n²·169·2 numbers per game). Cache hits still rerun studyReport (≈5 ms). Fine.
- Results computed on round3 frequencies (villainRange, atNode) and on the unrounded solver EVs differ only by < 0.001 in frequency. Acceptable.
- Without Supabase env vars Study does not touch the DB. No security surface in this diff (no schema changes, no innerHTML).
