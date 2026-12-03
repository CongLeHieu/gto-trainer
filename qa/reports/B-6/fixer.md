# B-6 fixer report (feat/B-6-tournament-drills)

Worktree `/home/user/wt-B-6`. Nothing committed. Inputs: `reviewer.md`, `poker-critic.md`, `tester.md`, `performance.md`.

## Findings

| ID | Status | Fix | Files | Test |
|---|---|---|---|---|
| R-1 / T-1 (same bug) | fixed | Seats at the drill table = min(table size, players left) (`drillSeats`), so a Sit & Go bubble with 4 left plays 4-handed. `drillConfigErrors(c, settings)` also builds the game, so other settings problems disable "Bắt đầu drill" up front. `generateSpot` throws `DrillSetupError`, which the UI shows as is: no "Lỗi khi giải", and no "Thử lại" for errors that cannot go away. The config panel says "Giai đoạn này chỉ còn N người: drill chơi bàn N người". | drill.ts, DrillTab.tsx | b6-fix "R-1 / T-1" (SNG at 6/7/8/9-max, fields 9 / 18, settings errors up front + DrillSetupError); tester's T-1 test now passes unchanged |
| R-2 / F-2 (same bug) | fixed | One AbortController per run, shared by the spot being solved and the pre-solved next spot. Huỷ, Chia lại / Áp dụng (`start`) and leaving the view (`suspend` on unmount) abort both. `prepare` stops its retry loop once the generation changes or the signal is aborted. On return to the view, the solve or the pre-solve is restarted (`resume`). Editing the draft config alone aborts nothing: the running drill keeps its config until "Áp dụng". | DrillTab.tsx | Browser probe: restarting during a 9-max ICM bubble solve gives a new spot in 0.99 s (before: queued behind the 5–9 s orphan). b6-tester cancel / retry / tab-switch checks pass. |
| R-3 | fixed | `created_at` is left out of the insert, so the DB default `now()` sets it. The insert returns `id, created_at`. I did not add a `created_at <= now() + 5 min` CHECK: existing rows with client timestamps could make adding the constraint fail the migration and with it the deploy. | db.ts | (DB client code, no unit test: it needs Supabase) |
| R-4 | fixed | (a) A signed-in save that returns nothing (expired session) now shows "Không lưu được kết quả: phiên đăng nhập đã hết hạn…". (b) The history load merges with rows saved meanwhile (`mergeHistoryRows`: deduped by DB id, newest first). Rows now carry `id`. | db.ts, drill.ts, DrillTab.tsx | b6-fix "R-4: history merge" |
| T-2 | fixed | `workerErrorMessage` drops trailing periods from the message and says "Bấm Thử lại." when the button is already named "Thử lại". Config / no-spot errors are `DrillSetupError` and get no "Lỗi khi giải" prefix. | workerError.ts, drill.ts, DrillTab.tsx | tester's T-2 test passes unchanged; b6-fix "T-2" |
| P-1 | fixed | ICM loss / stake = $EV loss / hero chip value (`heroUnit`; falls back to the table chip value if that is invalid). The ≈-tie line and the feedback "EV − fold" row use the same unit (`heroDiffBb`, labelled "bb tương đương, chip của bạn"). BUBBLE_TIGHTEN is dropped: limits are 0.05 / 0.3 / 1bb at every stage. The config text is updated. | drill.ts, DrillTab.tsx | b6-fix "P-1"; drill.test ICM FT test now checks lossShare / heroChipValue |
| P-2 | fixed | The bounty value shown (summary "PKO: 1× bounty ≈ …bb" and the why line) is `bountyPayoff(game, 1) / heroUnit`, i.e. `bountyWorth × game.bounty.buyIn` in the solver's own units (new `bountyPayoff` export). | pushfoldMulti.ts, drill.ts, DrillTab.tsx | b6-fix "P-2 / P-6" |
| P-3 | fixed | Mean bounty = (field / left)^progressive. In a progressive KO, the total on all heads falls as left^(1−p), so this formula follows from the KO process. It reproduces the critic's simulation: 2.57 bubble, 2.97 ITM, 11.2 FT at 1000 runners / 50%; standard KO stays 1. Per-seat draws are log-normal (σ 0.6), scaled by √(stack / table average), clamped at ≥ 1 and capped at 4× the mean. `BOUNTY_RANGE` is removed. | drill.ts | b6-fix "P-3" (means, skew, stack correlation, FT ≫ bubble) |
| P-4 | fixed | Boundary hands count as hard only when within `HARD_EDGE_BB` = 1bb of indifference. Near-line hands (≤ 0.5bb) are always hard. Measured in the hero's own chips. | drill.ts | b6-fix "P-4" (synthetic + solved spots: no hard class > 1bb); drill.test AA expectation updated (AA at +3bb is no longer hard) |
| P-5 | fixed | Bubble players left are drawn uniformly in [paid+1, ≈1.1·paid] (`drawPlayersLeft`). ICM feedback shows "ICM tĩnh, không tính việc bị blind ăn dần (không FGS): với stack rất ngắn, lời giải chặt hơn thực tế." | drill.ts, DrillTab.tsx | b6-fix "P-5" |
| P-6 | fixed | When the table is the whole field, `avgStackBb` = table average, so the chips in play are Σ table stacks (this fixes the chipEV bounty chip value). | drill.ts | b6-fix "P-2 / P-6" FT chipEV PKO |
| P-7 | fixed | `drillStageOf('ftBubble')` → `finalTable` (one table left), not the money bubble. | drill.ts | b6-fix "P-7"; drill.test mapping updated |
| P-8 | fixed | Session / local-history stats show "Best/Correct: x%" and "Tay khó: y% Best/Correct (n tay)". The record's `spot.hard` flag stores the deal type (DB jsonb, no schema change). DB-loaded history has no hard flag, so it shows only % Best/Correct. | drill.ts, DrillTab.tsx | b6-fix "P-8" |
| P-9 | fixed | Open-shove candidates from UTG..CO need an effective stack ≤ 12bb (`openShoveOk`). BTN / SB keep every depth, and call nodes are unchanged. The config panel warns when max > 12bb with open nodes on. | drill.ts, DrillTab.tsx | b6-fix "P-9" |
| P-10 | fixed | PKO / KO losses read "% pool (quỹ thưởng, không tính bounty)". The session note explains the % pool unit. | DrillTab.tsx | b6-tester (UI) |
| F-1 | fixed (option 1) | ICM spots deal 3 hands from different drillable nodes of one solve (`handsPerSolve`, `pickDrillNodes` in the worker, a hand queue in DrillTab). The pre-solve of the next spot starts as soon as a spot lands, so it has 3 hands of think time. chipEV still deals 1 hand per solve, because its solve fits in one think time. | study.ts, worker.ts, drill.ts, DrillTab.tsx, bench/app.bench.mjs, bench/budgets.json | b6-fix "F-1"; new bench `app.drill.next.icm` = 16 ms (budget 500) |
| F-3 | fixed | Drill requests with random stacks skip the shared LRU (`cache: false`), since they never repeat. Equal-stack drills still cache. | worker.ts, DrillTab.tsx | (worker; covered by tsc / browser runs) |
| Tester: 1e+308 in storage | fixed | `readRecord` rejects ev_loss_bb / stake_bb > 1000 (the DB CHECK) and ev_loss_icm > 1. | drill.ts | b6-fix "tester notes" |
| Tester: UTG "Mọi người fold tới bạn" | fixed | The first seat to act now reads "Bạn hành động đầu tiên ở …". | DrillTab.tsx | b6-tester |
| F-4 (retention) | deferred | As instructed. Needs a retention job or trigger and a compact `spot` format; it only matters at scale. | — | — |
| F-5 (first-load chunks) | deferred | As instructed. Perf rated it acceptable; `app.firstLoad.tti` is 85 ms against a 300 ms budget. | — | — |

### Tests changed (old behaviour changed on purpose)
- `tests/b6-drill-edge.test.ts`:
  - "bubble halves the limits" is now "the limits are the same at every stage". It encoded BUBBLE_TIGHTEN, which P-1 drops.
  - In the mixed-hand test, the "never lifts a mistake" case moved from 0.15bb on the bubble to 0.3bb, because 0.15 is now an Inaccuracy everywhere. Same intent.
- `tests/drill.test.ts`:
  - FT bubble mapping (P-7).
  - Bubble players left is a range instead of paid+1 (P-5).
  - Bounty range assertions now use bountyMean / BOUNTY_CAP (P-3).
  - AA at +3bb is no longer a hard hand (P-4).
  - Bubble grade expectations (P-1).
  - ICM loss is measured against heroChipValue (P-1).
- T-1 and T-2 in `tests/b6-drill-edge.test.ts` pass without changes.
- New: `tests/b6-fix.test.ts` (25 tests).

### Notes
- **p90 ICM drill budget still FAILS: `drill.spot.9max.icm.pko.bubble.p90` = 9.4–9.9 s against 8 s.** This bench measures one uncached solve, which is the first-spot wait. Option 1 amortises that solve over 3 hands and hides the next spot (`app.drill.next.icm` = 16 ms), but it does not make a single solve faster. Getting under 8 s needs F-1 option 3 (parallel ICM payoffs) or option 5 (a drill work budget, which needs poker-critic sign-off). Both are left for a follow-up. P-5 slightly raises the field size near the bubble, which may add ~5–10% to this number.
- `app.drill.firstSpot` 815 → 1318 ms (in budget, ≤ 3000): this is not caused by the fix. I served the pre-fix build and this build side by side, and both show the same bimodal 0.8 s / 1.3 s first-spot times over 6 runs (it depends on the random spot). The previous median happened to land in the low mode.
- Budget changes in `bench/budgets.json`, recorded in `_doc`:
  - `bundle.DrillTab.js` re-based at 1.15× of the new size (28.5 / 11.0 KB → 32.8 / 12.6).
  - New `app.drill.next.icm` with max 500 ms.

## Files changed
- `src/lib/drill.ts`:
  - Setup errors: `DrillSetupError`, settings-aware `drillConfigErrors`.
  - Spot generation: `drillStageSettings`, `drillSeats`, `drawPlayersLeft`, `bountyMean` / `drawBounties`, the FT chip total, `openShoveOk`, `handsPerSolve`.
  - Units: `heroUnit` / `heroDiffBb`.
  - Dealing and scoring: hard-class cap, hero-unit scoring, no bubble halving.
  - Stats and records: Best/Correct and hard-hand stats, `mergeHistoryRows`, `readRecord` clamps.
  - Feedback: `drillBountyBb`, `ICM_STATIC_NOTE`, FT bubble mapping.
- `src/lib/study.ts`: `pickDrillNodes` (`pickDrillNode` now wraps it).
- `src/lib/pushfoldMulti.ts`: `bountyPayoff`.
- `src/lib/worker.ts`: the drill request takes `count` / `cache`, returns several reports, and skips the cache for random stacks.
- `src/lib/db.ts`: the insert has no `created_at` and returns id / created_at; the history selects `id`.
- `src/lib/workerError.ts`: no double period and no "Thử lại để thử lại".
- `src/components/DrillTab.tsx`:
  - Requests: shared AbortController, suspend / resume on unmount, hand queue.
  - Errors: setup-error display, save-failure message, history merge.
  - Notes and labels: short-handed / open-shove / ICM notes, hero-unit labels, PKO pool label, Best/Correct and hard-hand line, UTG wording.
- `bench/app.bench.mjs`: new `app.drill.next.icm`.
- `bench/budgets.json`: budgets as listed above.
- `tests/b6-fix.test.ts` (new), `tests/drill.test.ts`, `tests/b6-drill-edge.test.ts`.
- Bench output: `qa/reports/B-6-fix/bench-results.json`.

## Check results
- `npx tsc -p .`: pass.
- `npm test`: pass, 29 files / 484 tests.
- `npm run build`: pass (DrillTab chunk 28.2 KB / 11.2 KB gz).
- `node qa/scripts/smoke.cjs http://localhost:4177/`: 125/125.
- `node qa/scripts/b6-tester.cjs http://localhost:4177/`: 78/78, including the SNG bubble check (T-1). It passed 77/77 on an earlier run because one branch depends on timing. The screenshot the script rewrites was restored.
- `npm run bench -- B-6-fix`: 1 budget failure, `drill.spot.9max.icm.pko.bubble.p90` (9,865 ms against 8,000; see Notes). Every other budget passes, including `app.drill.next.icm` 16 ms and `app.drill.next` 10 ms.
- Browser probe of the abort and queue paths:
  - restart during an ICM solve: 0.99 s;
  - 9-max ICM bubble next hands with 1.5 s think time: 24 / 28 / 44 / 26 ms;
  - tab switch during the pre-solve, then Space: 69 ms;
  - no console errors.
