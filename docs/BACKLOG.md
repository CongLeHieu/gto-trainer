# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

_DRILL-1 is in progress (branch `claude/project-thread-oh2mth`, worktree `/home/user/wt-drill`). The FIX-3 spec is in git history._

### Package DRILL-1: drill realism + speed (B-59 + B-22, with B-24, B-25, B-32 and B-83)

**Why now.** FIX-3 shipped in PR #35; B-82 and B-86 shipped in PRs #36 and #37. The drill is the default screen and the
main practice loop. The dogfood found two problems with it:
- **Realism (U-8, D-8, PC §B-59).** New users start on "Đầu giải 1.000/1.000 · 5–15bb" with every seat capped at 20bb,
  and that never happens in a real event. The levels do not move through the stages of a tournament.
- **Speed (U-9).** On a 1,000-runner bubble with quick answers, every 3rd–4th hand waits 1.8–4.8 s.

Measured for this spec (QA container, Node 22, `/tmp` profile of `solveMultiPushFold` with `STUDY_SOLVE`, 8-max, GG,
1,000 runners):

| Spot | Solve | Of which ICM payoffs | Drillable nodes per solve |
|---|---|---|---|
| Bubble, every seat 5–20bb (the U-9 config) | 3.2–4.6 s | ≈ 4.0 s (`payoffs()` + 1 iteration) | — |
| Mid (500 left, A = 40bb), realistic field stacks | 3.1–4.3 s | ≈ 90% | ≥ 7 of 9 tried |
| Bubble (151 left, A = 28bb), realistic field stacks | 4.1–4.7 s | ≈ 90% | ≥ 8 of 9 |
| ITM (113 left), realistic field stacks | 2.2–2.9 s | ≈ 90% | ≥ 7 of 9 |
| Final table (8 left), realistic field stacks | 0.45–0.53 s | — | ≥ 7 of 9 |

The time goes into the ICM payoff table, not into CFR. A looser solve target (0.001 instead of 0.0002) only saved
about 10% on ICM spots and changed 1.1% of the grades, so it is rejected. The payoff evaluations are independent ICM
calls (≈ 90–120 per solve), and that is where parallel work pays off (perf B-6 F-1, option 3).

With one worker, 3 hands per ICM solve and a 1 s answer cadence, the drill needs ≥ 1 hand/s. Today it produces
3 hands per ≈ 4.3 s, which is 0.7 hands/s, so the queue empties every few hands. That matches U-9.

**Scope and split.** The full package is larger than one PR (≈ 1,300 changed lines). It is split into ordered parts:

| Part | Items | In this PR? |
|---|---|---|
| **1. Realism** | B-59, the B-32 level policy object, and the B-24 migration (stage check + retention) | **Must-have** |
| **2. Speed** | B-22 (ICM payoff pool + hand buffer), which also closes B-83 | **Expected in the same PR** (the package is named for it) |
| 3. Worker | B-25 (cache admission policy, merged branches, cooperative cancel, B-58 R-5) | Only if Parts 1–2 come in under ≈ 550 changed non-test lines; otherwise it is package **DRILL-2** |
| 4. Tidy | B-32 rest (running aggregates, replay queue, debounced writes) and B-24 modulepreload | Same rule as Part 3 (DRILL-2) |

Build Part 1 first, then Part 2, as separate commits. Each part must pass `npx tsc -p .`, `npm test` and smoke on its
own.

#### User story
As a tournament player, I want each drill hand to look like a real table at a real stage of the event. That means my
short stack among realistic, often deeper stacks, at mid stage, the bubble, in the money or at the final table. I want
the levels to take me through those stages, and the next hand to be there as soon as I press Space, even when I answer
in about a second.

---

### Part 1: realism (B-59 + level policy object + migration)

#### Decided behaviour
1. **New drill stage `mid`.** `DrillStage = 'early' | 'mid' | 'bubble' | 'itm' | 'finalTable'`, and `DRILL_STAGES` is in
   that order. The label is `mid: 'Giữa giải (mid)'`.
   - Settings: `withStage(s, 'mid')`, i.e. half the field left (still above the money) and an average of 40bb.
   - `drillStageOf('mid')` returns `'mid'`; it used to return `'early'`. Every other mapping stays as it is, including
     `early → 'early'`.
   - `drillMode` does not change: `auto` gives chipEV only at `early`, so `mid` is solved with **ICM**.
   - Wherever the stage is mid, the spot summary shows `ICM (gần chipEV)` instead of `ICM`. That covers random spots
     (`spot.stage === 'mid'`) and table spots (`table.stage === 'mid'`).
   - Table mode follows automatically, because `drillTable.ts` calls `drillMode` with `drillStageOf(s.stage)`, so a
     settings stage of mid now gives ICM there too. Update the comment at drillTable.ts:80.
   - `early` stays selectable under Tự chọn and in old records. No level uses it any more.
2. **Realistic table stacks: `StackDist = 'equal' | 'random' | 'field'`.** `'field'` is the default of
   `defaultDrillConfig`. The generator is a new lazy chunk, `src/lib/drillField.ts`. DrillRun loads it with
   `memoImport` like `satChunk`, so DrillTab does not grow (bundle rule in bench/budgets.json `_doc`).
   - `fieldDraw(n, A, types, heroRange, rand, heroSeats = 'any')` returns `{ stacks, node }` in action order:
     - **Hero:** the hero stack is uniform in `heroRange` (the config's `minBb..maxBb`, 0.5bb steps). For an open, the
       hero position is any of UTG..SB; with `heroSeats = 'btnSb'` it is BTN or SB. For a call, it is any seat after
       the first.
     - **Other seats:** `drawFieldStacks(n − 1, A, rand, MIN_BB, Math.min(MAX_STACK_BB, 3 * A))`, imported from
       drillSatellite.ts. Move `drawFieldStacks` into drillField.ts and re-export it from drillSatellite.ts. These seats
       have **no 20bb cap**.
     - **Call:** a designated earlier shover k < hero, redrawn in `[MIN_BB, PUSH_FOLD_MAX_BB]` (PC: only the hero and
       the shover need to be ≤ 20bb).
     - **Retries:** a draw that `pushFoldNodeOk` rejects is redrawn up to 50 times. After that, the fallback is the
       hero at BTN, which always passes.
   - `fieldSpot(base, c, stage, rand)` follows the pattern of `satelliteSpot`, through `spotFromStacks`:
     - **Players left:** `drawPlayersLeft`. For the final table it is the table size, or `min(fieldSize, tableSize + 1)`
       when `c.ftBubble`.
     - **Average A:** `stage.avgStackBb`.
     - **Bounties:** `drawBounties` around `bountyMean` when `drillPko(c)`.
     - **Candidates:** the designated node first, then the hero's other nodes, then every other node that passes
       `pushFoldNodeOk`, all of the drawn node type and shuffled. The worker then fills `handsPerSolve` hands from one
       solve; the solve gave ≥ 7 drillable nodes in the profile above.
   - The `minBb` / `maxBb` inputs are labelled "Stack của bạn từ … đến … bb" in field mode. Validation does not change
     (2–20bb).
   - `drillPko(c)` and `satelliteScenario(s, c)` change their `c.stacks === 'random'` test to `c.stacks !== 'equal'`.
     The satellite scenario keeps its own generator.
3. **Level policy object (B-32), in drillLevel.ts.** `LEVEL_POLICY: Record<DrillLevel, LevelPolicy>` replaces the
   special cases spread over `levelConfig`, `levelModes`, `dealForLevel`, `levelDesc`, `upNote` / `DOWN_NOTE` and
   `levelGate`. The levels now **choose the stage, stacks, model and PKO**. Until now they kept the config's.

   | Level | Stages (drawn uniformly per spot) | Nodes | Hero | Deal | Modes | Gate (unchanged) |
   |---|---|---|---|---|---|---|
   | Cấp 1 | mid | open only, `heroSeats: 'btnSb'` | 10–15bb | clear (`CLEAR_*`, both sides 50/50) | — | all decisions |
   | Cấp 2 | bubble (players left from the stone bubble to +10%, `drawPlayersLeft`) | config | 5–20bb | hard 0.8 | — | hard |
   | Cấp 3 | itm, or the final-table bubble (`finalTable` + `ftBubble`) | config | 5–20bb | hard 0.9 | RNG | hard + level3Ready |
   | Cấp 4 | final table | config | 3–20bb | hard 0.9 | RNG + 10 s timebank | hard + timeouts |

   - At every level: `stacks: 'field'`, `model: 'icm'`, and PKO = `hasBounty(settings.eventType)`, which turns bounties
     on from mid onward in a bounty event.
   - **Satellite events:** the level's stages are filtered by `seatedStages(...)`. When none is left (Cấp 3–4), the
     level uses `bubble`, and `satelliteScenario` takes over. So in a satellite event, Cấp 2–4 drill the satellite
     bubble.
   - **Cấp 1 stacks:** the BTN **and** the SB are both drawn in 10–15bb. That gives 2 candidate nodes per solve; the
     other seats come from the field.
   - **API:**
     - `levelSpotConfig(c, level, settings, rand)` returns the config of one spot: stage drawn, stacks, model, pko,
       `minBb` / `maxBb`, nodes, hard share, plus `ftBubble?` / `heroSeats?`.
     - `DrillConfig` gains two optional fields, `ftBubble?: true` and `heroSeats?: 'btnSb'`. Only `levelSpotConfig`
       sets them. They are not shown in the config panel.
     - `levelConfig(c, level)` stays for its existing callers and tests, as the node / hard-share part.
     - `levelConfigErrors` validates the config of each policy stage, drops the stages that have errors from the draw,
       and reports an error only when none is left.
   - **Stale spots after a level change (B-32).** After a level change, `policyAllows(level, solved)` filters the hand
     queue and the results of the pre-solve as they land. A spot is kept when:
     - its stage is in the level's stages;
     - its node type is in the level's nodes;
     - at Cấp 1, its hero is the BTN or the SB.

     Replays and table spots are always kept. This removes the "up to 3 queued call spots after a demotion to Cấp 1"
     comment in DrillRun.prepare.
4. **Level copy.** It comes from the policy, and the strings are exact. `{nodes}` is today's node phrase ("cả open
   shove và gặp shove" / "chỉ gặp shove" / "chỉ open shove" / "theo loại tình huống đã chọn").
   - **`levelDesc(level, nodes, ev = { pko: false, satellite: false })`:**
     - 1: `giữa giải (ICM gần chipEV), open shove ở BTN / SB với 10–15bb, tay rõ ràng`
     - 2: `bubble (ICM), tay sát ngưỡng, {nodes}`
     - 3: `ITM và bubble bàn cuối (ICM), tay sát ngưỡng, {nodes}, RNG`
     - 4: `bàn cuối (ICM[ + PKO]), tay sát ngưỡng, {nodes}, RNG, timebank 10 s`
     - Satellite event: the stage part of levels 2–4 is `bubble satellite (ICM)`.
   - **Promotion banners:**
     - 2: `sang bubble, tay sát ngưỡng hơn[ và có cả tình huống gặp shove]`
     - 3: `sang ITM / bubble bàn cuối, bật chế độ RNG (tay hỗn hợp chơi theo tần suất)`
     - 4: `sang bàn cuối, thêm timebank 10 giây mỗi tay`
   - **Demotion banners:**
     - 1: `về giữa giải, luyện lại các tay rõ ràng trước đã`
     - 2: `về bubble, tắt RNG`
     - 3: `về ITM / bubble bàn cuối, tắt timebank`
   - **Config panel under a level:**
     - Disabled controls, with the value "theo cấp độ" like the Tay khó slider: the Giai đoạn select, the stack radios
       and inputs, Mô hình EV and PKO.
     - The note reads `Do cấp độ quyết định: {levelDesc}. Số ghế và loại tình huống vẫn theo cấu hình.`, followed by
       the existing "chuyển Độ khó sang Tự chọn" link.
     - The closed summary reads `Cấu hình: theo {LEVEL_NAME}`.
   - **Spot summary for the final-table bubble:** `Bubble bàn cuối` instead of `Bàn cuối (final table)`, when
     `playersLeft > seats` at `finalTable`. Use a display helper `spotStageLabel(spot)`; the record's stage stays
     `finalTable`.
5. **Persistence.**
   - Records carry `stage: 'mid'`. `readRecord`, the replay (`drillReport.ts readInput`), `historySummary` and the
     session report take it through `DRILL_STAGES`.
   - A replay of a field record rebuilds with `stacks: 'random'`, as today. Stacks up to `MAX_STACK_BB` are already
     accepted.
   - The stored level state keeps its level and window (v 1, no reset).
   - Rollback note: a build from before DRILL-1 drops local records with `stage: 'mid'` (`readRecord`), and its history
     loses them. The DB rows stay.

#### Schema (B-24 + B-59): one idempotent migration in `supabase/schema.sql`
- **Stage check.** Add this block before the existing constraint loop:
  ```sql
  do $$ begin
    if exists (select 1 from pg_constraint where conrelid = 'public.drill_decisions'::regclass
               and conname = 'drill_decisions_stage_check' and pg_get_constraintdef(oid) not like '%''mid''%') then
      alter table public.drill_decisions drop constraint drill_decisions_stage_check;
    end if;
  end $$;
  ```
  The loop's definition becomes `check (stage in ('early', 'mid', 'bubble', 'itm', 'finalTable'))`. On the first run
  the old check is dropped and re-added with 'mid'. On every later run nothing happens.
- **Retention (B-24, perf B-6 F-4): keep the newest 5,000 decisions per user.** Mirror the 5,000 as
  `DRILL_DB_KEEP = 5000` in drill.ts with a "change both" comment, like `RECORD_MAX_BB`.
  ```sql
  create or replace function public.drill_decisions_trim() returns trigger
  language plpgsql set search_path = '' as $$
  begin
    if new.id % 50 = 0 then  -- about 1 insert in 50: a user ends at most ~a few hundred rows above the limit
      delete from public.drill_decisions d
      where d.user_id = new.user_id
        and d.created_at < (select x.created_at from public.drill_decisions x where x.user_id = new.user_id
                            order by x.created_at desc offset 4999 limit 1);
    end if;
    return null;
  end $$;
  revoke all on function public.drill_decisions_trim() from public, anon, authenticated;
  drop trigger if exists drill_decisions_trim on public.drill_decisions;
  create trigger drill_decisions_trim after insert on public.drill_decisions
    for each row execute function public.drill_decisions_trim();
  ```
  - The function runs as the inserting user, under the existing RLS policy and the existing `delete` grant. Its
    subquery uses `drill_decisions_user_idx (user_id, created_at desc)`.
  - The grants on `drill_decisions` stay explicit and unchanged: revoke all from anon / authenticated, then
    `grant select, insert, delete ... to authenticated`.
- **Verification (CLAUDE.md).** Run it in a rolled-back transaction that impersonates two `authenticated` users:
  1. The schema applies twice with no error, and `pg_get_constraintdef` contains 'mid'.
  2. Inserting a `stage = 'mid'` row succeeds, and inserting `stage = 'late'` fails.
  3. User A with 5,060 rows: an insert whose `id % 50 = 0` trims A to ≤ 5,000 + 49 rows, and user B's rows are
     untouched.
  4. `drill_decisions_trim()` cannot be called through `/rest/v1/rpc`.
- **Preview QA.** Previews share the production DB and do not migrate (`scripts/migrate.mjs`). Signed-in "mid" inserts
  therefore fail on the preview until the migration is applied. Either QA signed out (local history), or have the
  orchestrator apply the migration to production first. It is backward compatible: old clients never send 'mid', and
  the trim only removes rows beyond the newest 5,000.

#### Acceptance criteria (Part 1)
1. A new user (Cấp 1, Tự động) gets a first hand whose summary matches
   `^Giữa giải \(mid\) · .* · ICM \(gần chipEV\)`.
   - The prompt is an open shove from the BTN or the SB.
   - The hero stack is 10–15bb.
   - Over 20 hands, at least one other seat is > 20bb in ≥ 50% of the hands.
2. In `fieldDraw`, over 2,000 seeded draws per stage (mid, bubble, itm, finalTable, 8-max):
   - the hero is in `heroRange`;
   - a call's shover is ≤ 20bb;
   - every candidate passes `pushFoldNodeOk`;
   - there is ≥ 1 candidate;
   - non-hero seats are in `[2, min(100, 3A)]`, and their mean is within A ± 15%.
3. Levels draw only their stages.
   - Over 200 `levelSpotConfig` calls each:
     - Cấp 1 is always mid;
     - Cấp 2 is always bubble;
     - Cấp 3 gives itm and the FT bubble, each in 35–65% of the calls;
     - Cấp 4 is always the final table.
   - The model is ICM and the stacks are `field`.
   - PKO is on exactly when the event has a bounty.
   - In a satellite event, Cấp 2–4 give satellite-scenario spots.
4. After a demotion from Cấp 2 to Cấp 1 with queued call spots, the next hand shown is a Cấp 1 open spot (unit test on
   `policyAllows` plus a DrillRun queue test).
5. Under a level, the Giai đoạn select, the stack controls, Mô hình EV and PKO are disabled. After switching to Tự
   chọn they are enabled; Giai đoạn offers "Giữa giải (mid)", and "Stack thực tế" is checked by default.
6. History "Theo giai đoạn" and the session report list "Giữa giải (mid)" for mid records, signed out and signed in.
   A mid record replays ("Drill lại").
7. The drill view still has exactly one "xấp xỉ" (FIX-3 AC 8). No new label uses the word.
8. The schema verification above passes, and `supabase/schema.sql` applied twice is a no-op.
9. Table mode with settings stage mid solves with ICM and shows `ICM (gần chipEV)`.

---

### Part 2: speed (B-22, closes B-83)

#### Decided behaviour
1. **ICM payoff pool, run from the worker.** New worker-only module `src/lib/icmPool.ts` and a tiny entry
   `src/lib/icmWorker.ts`, which imports only `icm.ts`.
   - **Spawning helpers.** The interactive worker spawns nested helper workers with
     `new Worker(new URL('./icmWorker.ts', import.meta.url), { type: 'module' })` through `createWorkerClient`. That
     works with `worker.format: 'es'` and nested workers (Chromium, Firefox, Safari ≥ 15.5).
   - **Pool size.** `Math.max(0, Math.min(3, (navigator.hardwareConcurrency || 2) − 2))` helpers, so 2 on a 4-core
     device. The solving worker computes one share itself. The helpers are terminated after 30 s idle, like
     `chartPool`.
   - **Inline fallback.** With 0 helpers, or when a helper cannot be spawned or crashes, the payoffs are computed
     inline (today's path), with the same results.
   - **Lib changes in `pushfoldMulti.ts`:**
     - Export `icmOutcomes(g)`, which is today's `outcomeStacks`: the distinct sorted final stacks.
     - Export `icmEvalSorted(g, sorted, budget)`, which is the cache-miss body of `icmUtilities`. It returns
       `{ eq, approx }`.
     - Export `icmBudget(g)`, which is `icmStateCap`.
     - Add `MultiSolveOptions.icm?: { table: Map<string, number[]>; approx: boolean }`. `newIcmCtx` starts from it, so
       `payoffs()` finds every key in the cache.
   - **Splitting the work.** `splitByCost(lists, parts)` is pure and exported. It uses LPT on a cost of `2^alive`, so
     the parts stay balanced.
   - **When the pool is used.** `worker.ts multiSolve` becomes `await icmPool.table(game)` and then
     `solveMultiPushFold(m, game, { ...need, icm })`. This only happens when `game.mode === 'icm'` and the estimated
     states are ≥ `POOL_MIN_STATES` (2e7, about 0.6 s). Smaller games stay inline, because spawning costs more than it
     saves.
   - **Who benefits.** Every ICM solve does: drill, Study and the Push/Fold tab.
   - **Results must not change.** The DP is deterministic. Prove it with a unit test: a solve with a table computed in
     3 parts by `icmEvalSorted` deep-equals the inline solve (strategies, EVs, `icmApprox`).
2. **Hand buffer (DrillRun.ts, also B-83).** `nextJob` becomes a FIFO of at most 2 jobs. `prefetch()` starts another
   `produce` while queued hands plus the expected hands in flight are fewer than `BUFFER_HANDS = 3`.
   - Expected hands per job = `handsPerSolve(mode)`. Count 1 for a job whose mode is still unknown.
   - Keep the rule as a pure helper, `needsPrefetch(queued, inflight)`, and export it for tests.
   - A job that returns fewer than 3 hands therefore starts the next solve at once. That is B-83: satellite scenario
     spots often give 1–2 hands.
   - All jobs share the generation's `AbortController`. Huỷ, Chia lại and Áp dụng abort them all (today's
     terminate-and-restart path until Part 3).
3. **No other speed changes.** The solve target, `handsPerSolve`, the dealing and the grading stay as they are.
   **Fallback, allowed only if AC 1 fails with the pool working:** raise `handsPerSolve('icm')` from 3 to 4. Its
   candidates are different nodes of the same table, and the PC already accepted amortising a solve over several
   nodes (perf B-6 F-1).

#### Acceptance criteria (Part 2), measured on the QA container (4 vCPU) against the production build
New `bench/app.bench.mjs` cases answer each hand 1,000 ms after it is visible and press Space as soon as the feedback
is shown. Each case runs 24 hands. Wait = Space until the next `.dr-spot` without `.dr-feedback`. Each budget goes in
`bench/budgets.json`, with a `_doc` paragraph.

| # | Bench id | Config | Budget | Today (estimate) |
|---|---|---|---|---|
| 1 | `app.drill.next.icm.1s.p90` / `.max` | the U-9 config: Tự chọn, Bubble, ICM, open + call, 8-max, 1,000 runners, "Stack ngẫu nhiên từng ghế" 5–20bb | p90 ≤ 500 ms, max ≤ 2,000 ms | p90 ≈ 3–4 s (U-9: 1.8–4.8 s every 3rd–4th hand) |
| 2 | `app.drill.next.field.1s.p90` | same config, "Stack thực tế" | p90 ≤ 500 ms | — |
| 3 | `app.drill.next.mid.1s.p90` | default Cấp 1 (mid, BTN / SB opens, 2 nodes per solve) | p90 ≤ 500 ms | — (new stage) |
| 4 | `app.drill.satellite.next.1s.p90` (B-83) | the existing satellite case at 1 s | p90 ≤ 500 ms | 2/24 hands at 0.4–1 s (FIX-2 perf F-2) |
| 5 | `app.drill.firstSpot.bubble` | Bắt đầu drill → first hand, config of #1, median of 3 fresh contexts | ≤ 3,000 ms | ≈ 4.3 s |
| 6 | `app.drill.firstSpot` (existing; now Cấp 1 mid ICM instead of early chipEV) | unchanged | ≤ 3,000 ms (unchanged) | chipEV ≈ 1.2 s; mid ICM single-thread ≈ 3.9 s |
| 7 | `drill.payoffs.split3.max` (core bench, Node) | the 9-max PKO bubble seeds of `drill.spot.9max.icm.pko.bubble.p90`: payoffs split into 3 parts (`splitByCost`), largest part timed serially, worst seed | ≤ 2,500 ms | ≈ 5–8 s unsplit |

8. The existing `app.drill.next`, `.next.icm`, `.satellite.next`, `.table.next` and `.timer.*` budgets still pass.
   `drill.spot.*` (single-thread Node) stays informational.
9. **2-core fallback.** With `navigator.hardwareConcurrency` forced to 2 (Playwright `addInitScript`), the drill and
   Study ICM still work and no helper worker is created. Smoke-level check; no speed budget.
10. **Study ICM.** `app.study.*` ICM cases do not regress. They are expected to drop by about half; record the numbers.

---

### Part 3 (DRILL-2 unless there is room): worker (B-25, fixes B-58 R-5)
1. **Cooperative cancel.**
   - `createWorkerClient.request(req, { signal, coop })`. With `coop`, an abort posts `{ kind: 'cancel', target: id }`,
     rejects the promise at once and keeps the worker. A `CANCEL_GRACE_MS = 3000` timer falls back to today's
     terminate-and-resend when no `{ id, cancelled: true }` arrives.
   - compute.ts sets `coop` for `study`, `drill` and `pushfoldMulti`. Every other kind keeps terminate, including
     preflop: its on-demand cancel stays P3-1a F-4.
   - The worker keeps a `cancelled: Set<number>`. It checks it after the pool await, between inline payoff batches
     (inline payoffs yield every ≈ 100 ms with a `MessageChannel` tick) and before the node reports.
2. **Cache admission policy.** It replaces the caller's `cache` flag.
   - The worker keeps a main LRU (24) and a probation LRU (8).
   - `study` and `pushfoldMulti` solves are admitted to main. `drill` solves go to probation, and a second hit
     promotes them to main. Table rotations repeat, so they promote; random spots never evict Study solves.
   - Remove `cache` from the `drill` request, from `ReplayItem` (drillReport.ts:213, :344) and from DrillRun.
3. **One code path.** The `study` and `drill` branches share one `reportsFor(game, nodes, pick)` helper.
4. **Acceptance criteria:**
   - Bàn của tôi, Xoay button, 8-max ICM: after one full rotation, Chia lại shows the next hand in ≤ 500 ms (it used
     to take seconds per position).
   - Huỷ and Chia lại during a pre-solve construct no new `Worker` (count the constructions with an init-script
     wrapper).
   - A Study spot solved before a drill Chia lại is still answered from the cache.

### Part 4 (DRILL-2 unless there is room): tidy (B-32 rest, B-24 modulepreload)
1. **Running aggregates (B-32).**
   - `addStats(acc, row)` updates the session's `DrillStats` incrementally, and the session panel and level progress
     read the accumulator.
   - Test: it equals `drillStats(rows)` on 1,000 random rows.
2. **Replay queue (B-32).** A FIFO of groups replaces `ReplayRun.at` plus the `left` set. Behaviour is identical, so the
   existing T-A replay tests pass unchanged.
3. **Debounced localStorage (B-32).** The level state and the local history are written at most once per second, and
   flushed on `pagehide` and on `visibilitychange` to hidden. Test with fake timers.
4. **modulepreload (B-24, perf B-6 F-5).** A small `transformIndexHtml` plugin in vite.config.ts injects
   `<link rel="modulepreload">` for the DrillTab chunk and its static imports. Pass: `app.firstLoad.tti` and
   `app.tab.Trainer.tti` do not regress, and the bench records whether the chunk is fetched before React mounts.
5. **Compact `spot` is dropped from B-24 (PM decision).**
   - Retention bounds storage at ≈ 5,000 × 0.6 KB = 3 MB per user. A measured 9-max PKO Cấp 4 spot is 337 B.
   - Compacting saves ≤ 25% of the jsonb, and it needs dual readers in `readRecord`, the replay and the report.
   - Revisit only if the DB passes 300 MB.

---


### DRILL-2 additions deferred from the DRILL-1 QA round (fixer, 2026-12-22; reports in qa/reports/DRILL-1/)
No code in DRILL-1; each item names its finding.
- **P-4 node-type share.** With open + call on, about 64% of drilled hands are calls (call tables have more extra
  candidates). Draw the node type per hand, or cap call extras so the open:call share matches the checkboxes.
- **P-5 players left per stage.** Draw players left per stage (final table in [3, tableSize], mid in [~2× paid,
  0.6× field], ITM from paid down to ~0.6× paid); Cấp 4 never drills 3–6-handed final tables today.
- **P-6 field dispersion.** Biggest stack averages only 1.8×A (σ 0.6); at the final table rescale the drawn stacks to
  sum to left × A; consider σ ≈ 0.8 for mid / ITM once calibrated data exists.
- **P-7 Cấp 1 realism.** Both blinds are always 10–15bb; draw the non-hero blind from the field (now possible since
  extras are filtered to the hero range) or limit Cấp 1 to 8–13bb; level copy may say "≤ 15bb: mô hình push/fold".
- **R-5 helper memory.** Cap the ICM helpers at 1 when `navigator.deviceMemory ≤ 4` (send it with `cores`); kept DP
  layers (F-7) could drop to 2^18 or be freed when the pool idles.
- **R-6 sub-game `reach`.** Reports of a `fromSeat > 0` solve carry a fold-profile reach; mark `StudyReport.reach` or
  set it to NaN for sub-game reports before any consumer shows it.
- **F-2 split3 bench model.** `drill.payoffs.split3.max` times a serial makespan model; add a real worker_threads
  variant (qa/scripts/drill1-perf-pool.mts) or rename the id, and track a typical drill sub-game id next to it.
- **F-3 pool sizing.** Measure on a real 8-core device; if scaling holds, allow `min(5, cores − 2)` helpers.
- **F-6 helper messages.** Send `{payouts, field, budget}` once per solve and helper, then only `lists` (100k field:
  ~16-21 MB cloned per solve today).
- **F-8 seedless bench cases.** `app.drill.firstSpot.bubble` and the satellite 1 s case draw random spots; use 5–7
  contexts or a test-only `?seed=` hook in DrillRun.

#### Poker / maths notes and assumptions
- **Mid stage (PC §B-59).** ICM is 1–3 points tighter than chipEV on calls at 10bb 8-max (BB call vs UTG 15.2% vs
  12.5%). Hence ICM with the realistic field, labelled "gần chipEV". That label is a description of the result, not an
  approximation disclosure, so the FIX-3 one-"xấp xỉ" rule holds.
- **Field stacks.** Log-normal with σ 0.6, mean-preserving before clamping; the clamp to [2, min(100, 3A)] shifts the
  mean slightly (AC 2 allows ± 15%). Table seats are drawn independently of the off-table field groups
  (`realisticField`, 0.37 / 0.84 / 2.05 × A), so the chips at the table plus the field are not exactly `left × A`.
  This is an existing approximation of the drill's tables (satellite too), and it stays covered by the drill's one
  disclosure.
- **Deep seats.** Seats over 20bb take part in the solve as push/fold players. Only nodes with a ≤ 20bb shover and an
  effective stack ≤ 20bb are drilled (`pushFoldNodeOk`; UTG–CO opens ≤ 12bb). A deep caller facing an all-in has only
  call / fold, so the drilled EVs are sound. A deep seat's own open-shove range is an artefact (PC §B-58: a 60bb UTG
  "shoves" 82–100%). It is never drilled or shown, but it lowers the reach of the nodes behind it.
  **QA poker-critic check:** the share of candidate nodes skipped as `rare` with field stacks, per stage. If it is
  > 30%, open a follow-up to compute reach with seats over 20bb folding.
- **Final-table bubble.** Table size + 1 left, so one player is in the field. The record's stage stays `finalTable`, so
  the history groups it under Bàn cuối.
- **Speed.** The parallel payoff split computes the same ICM values with the same budget (`icmStateCap`), so solver
  output is bit-identical. No accuracy trade-off.

#### Test plan
1. **New unit tests:**
   - `tests/drill1-field.test.ts`: Part 1 AC 2 and 3; `fieldDraw` fallback; candidates' order; `drillStageOf('mid')`;
     `readRecord` / replay / `historySummary` with a mid record; `policyAllows`; `levelSpotConfig` for a satellite and
     a PKO event.
   - `tests/drill1-schema.test.ts`: a string scan of `supabase/schema.sql` for the 'mid' check, the drop-if-differs
     block, `set search_path = ''`, the revoke on the trim function, and the three `drill_decisions` grant lines.
   - `tests/drill1-speed.test.ts`: the prefilled-table solve deep-equals the inline solve (bubble 8-max, 1 seed, ICM
     PKO); `splitByCost` balance (max part ≤ 1.2 × ideal on 100 lists); `needsPrefetch`.
2. **String expectations to update** (levelDesc / levelBanner, to the exact strings of Part 1 §4):
   tests/ta-fix.test.ts:124–131, tests/ta-simplify.test.ts:50, tests/fix3.test.ts:38, tests/tb-edge.test.ts:157, :163,
   tests/tb-rng.test.ts:142–143, :192–195. Tests that build
   configs with `stacks: 'random'` keep passing; `defaultDrillConfig` now gives `'field'`, so update its snapshot or
   expectations where asserted.
3. **`qa/scripts/smoke.cjs`:**
   - Lines 73–97: Cấp 1 first hand. The summary matches `/Giữa giải \(mid\).*ICM \(gần chipEV\)/`, the prompt matches
     `/Mọi người fold tới bạn ở (BTN|SB) \(/`, and the hero stack parsed from the prompt is in 10–15.
   - Before line 135: the Giai đoạn select is disabled at Cấp 1. Then select Độ khó "Tự chọn"; the select is enabled,
     has the option "Giữa giải (mid)", and "Stack thực tế" is checked.
   - Lines 135–140 keep "finalTable → Bàn cuối.*ICM" under Tự chọn.
   - After the session: local history lists "Giữa giải (mid)".
   - `innerText` of `.drill` contains "xấp xỉ" at most once.
4. **`bench/app.bench.mjs`:** add the Part 2 cases. Existing drill cases that rely on a config stage must switch Độ khó
   to Tự chọn first. Update the `app.drill.firstSpot` note (Cấp 1 is now mid ICM).
   **`bench/core.bench.ts`:** add `drill.payoffs.split3.max` and `drill.generate.field.mid` (budget 2 ms, like
   `drill.generate.*`).
5. **QA round:**
   - tester: all AC, 390 px config panel under a level, signed-out history;
   - poker-critic: Part 1 tables, the rare-skip share and level copy;
   - performance-engineer: the Part 2 table, bundle budgets (DrillTab must not grow > 1 KB gz; drillField.ts gets its
     own budget at 1.15×; `bundle.worker.js` stays within 8 / 4 KB or is re-based with a written reason; the new
     `bundle.icmWorker.js` gets a budget);
   - reviewer: worker / pool lifecycle;
   - the orchestrator runs the schema verification.

#### Out of scope
- B-31 (level per node type), B-37 (progressive timebank), B-38 (Cấp 4 bias), B-26 (sync level to Supabase), B-41
  (persist toggles), T-7 (tournament run mode).
- An FT-bubble choice under Tự chọn; per-level stack sliders.
- B-18 (exact multi-group field), B-33 (stability-aware mixes), an IndexedDB spot pool, a looser drill solve target
  (measured and rejected above).
- Cooperative cancel for preflop solves (P3-1a F-4), and aborting superseded solves < 50% done (P3-1a F-5).
- Compact `spot` (dropped, see Part 4.5).
- Stale QA scripts other than smoke and the bench (B-85).

#### Estimate
| Part | Changed lines (incl. tests) | Effort |
|---|---|---|
| 1 Realism + policy + migration | ≈ 420 (lib ≈ 170, UI ≈ 60, SQL ≈ 30, tests ≈ 150, smoke ≈ 15) | M |
| 2 Speed (pool + buffer + bench) | ≈ 280 (lib / worker ≈ 140, DrillRun ≈ 25, bench ≈ 60, tests ≈ 60) | M |
| **This PR (1 + 2)** | **≈ 700** | one developer cycle; at the upper edge, which is why Parts 3–4 move to DRILL-2 by default |
| 3 Worker (B-25) | ≈ 260 | M |
| 4 Tidy (B-32 rest, modulepreload) | ≈ 200 | S/M |

#### Files
- **Part 1:** src/lib/{drill, drillLevel, drillSatellite, drillReport}.ts; new src/lib/drillField.ts;
  src/components/{DrillRun, DrillTab}.tsx; supabase/schema.sql; tests as listed; qa/scripts/smoke.cjs.
- **Part 2:** src/lib/{pushfoldMulti, worker}.ts; new src/lib/{icmPool, icmWorker}.ts; src/components/DrillRun.tsx;
  bench/{app.bench.mjs, core.bench.ts, budgets.json}; tests/drill1-speed.test.ts.
- **Part 3:** src/lib/{workerClient, compute, worker, drillReport}.ts, src/components/DrillRun.tsx.
- **Part 4:** src/components/{DrillTab, DrillRun}.tsx, src/lib/drill.ts, vite.config.ts.

#### Order after DRILL-1
1. **DRILL-1** (this spec), in progress. B-79 (toolchain majors) can run in parallel.
2. **DRILL-2** = DRILL-1 Parts 3–4 if they did not fit: B-25 (cooperative cancel, cache admission, B-58 R-5), the B-32
   rest, and B-24 modulepreload.
3. **Phase 3 batch 2: B-44.** B-80 (React 19) can run in parallel.
4. **Phase 3 batch 3: B-45.**
5. **T-7**, then **T-9**.
6. **UX-2** (B-73 + B-72) and B-75 by score between these.

_Earlier "Next" specs (FIX-3, FIX-2, FIX-1, "Bàn của tôi", UX-1, B-43, …) are in git history._

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-44 | P3-2: 4-bet to size + 5-bet jam branches, Study nodes vs 3-bet / vs 4-bet / vs 5-bet jam, ICM + PKO terminal payoffs (pot lottery through ICM, PREFLOP.md §2.4), chipEV ↔ ICM comparison | feature | user plan Phase 3 batch 2 (+ dogfood U-15 "no ICM / bounty at 15–60bb", U-4 "BB vs BTN 25bb 3-bet 0%" = known P3-1a P-5) | high | 3 |
| B-45 | P3-3: Trainer drills for every preflop node (Fold / Call / Raise / 3-bet / 4-bet / All-in) | feature | user plan Phase 3 batch 3 (+ dogfood U-15: the grinder's #2 request) | high | 3 |
| B-46 | Preflop: SB limp-or-raise tree (BB vs limp check / iso / jam; SB vs iso fold / call / jam), honours `open.sb` | feature | PM P3-1 (ROADMAP "SB complete") | med | 3 |
| B-47 | Preflop: multiway (cold call + squeeze, BB overcall) beyond the one-responder model | feature | PM P3-1 (+ dogfood U-4 "SB vs BTN 40bb all-in 16%" = known P3-1a P-2, BB-only flats) | med | 3 |
| B-48 | Preflop: per-seat stacks (final table) in the preflop solver | feature | PM P3-1 | med | 3 |
| B-49 | Preflop: calibrate the equity-realization factors against our own postflop solver, then replace them by postflop sub-solves | feature | PM P3-1 | med | 4 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills; spot builder (pick position, stacks, action, then drill) | feature | user + docs/TRAINER.md (+ dogfood U-15) | med | 3 |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-22 | **In progress: DRILL-1 Part 2** (ICM payoff pool in nested helper workers, hand buffer; 1 s cadence budgets). Drill: first ICM bubble/ITM spot p90 ~9–10 s (> 8 s budget); parallel ICM payoffs across workers (perf F-1 opt 3) or runtime spot pool in IndexedDB. Dogfood U-9 (production, 1,000 runners, bubble, ICM, call + shove, 5–20bb): with quick answers the pre-solve does not keep up, and every 3rd–4th hand waits 1.8–4.8 s (3.8 s, 0.01, 0.01, 1.8 s, 0.01, 0.01, 2.8 s). `app.drill.next.icm` assumes 3 s on each feedback, so also bench a 1 s answer cadence (Cấp 4, timebank) | perf | QA B-6 perf + dogfood U-9 | med (raised: user-visible) | 2 |
| B-24 | **In progress: DRILL-1** (retention trigger in Part 1; modulepreload in Part 4 / DRILL-2; compact `spot` dropped, PM decision in the DRILL-1 spec). drill_decisions retention (keep newest ~5k/user) + compact `spot` (perf F-4); modulepreload for the drill chunk (F-5) | perf | QA B-6 perf | low | — |
| B-25 | **DRILL-1 Part 3, or DRILL-2 if it does not fit.** Worker: shared-cache admission policy instead of caller `cache` flag; merge drill/study worker branches; cooperative cancel instead of terminating the worker, which also fixes B-58 reviewer R-5 (rotation cache lost on Chia lại / Huỷ) | chore | simplify B-6 + QA B-58 R-5 | low | — |
| B-26 | Trainer: sync the difficulty level + adaptive window to Supabase (v1 keeps it in localStorage per user/device) | feature | PM T-A | low | — |
| B-27 | Session report: filters (stage/stack/position/grade) and export/share a hand (TRAINER.md §5) | feature | PM T-A | low | 6 |
| B-29 | Session report: per-node weakness map ("too loose / too tight" per hand class) and a leak summary splitting EV lost into played −EV vs folded +EV hands | feature | QA T-A poker-critic ideas | med | 6 |
| B-30 | "Drill lại" spaced repetition: re-queue a replayed spot still answered wrong a few hands later, retire it after two correct answers (with T-8) | feature | QA T-A poker-critic ideas | med | 6 |
| B-31 | Trainer: separate adaptive level per node type (open vs call; ICM bubble calls are much harder than opens) | feature | QA T-A poker-critic ideas | low | 2 |
| B-32 | **In progress: DRILL-1** (policy object in Part 1; aggregates / replay queue / debounced writes in Part 4 or DRILL-2). Drill code structure (deferred from the T-A simplify): running aggregates for the session report and session panel instead of recomputing over every record per answer; a per-level policy object (node types, dealing, gate, copy) replacing the level special cases, which also drops stale queued call spots after a demotion to Cấp 1; a replay queue instead of the replay run's cursor + `left` set; debounced localStorage writes (level state, local history) | chore | simplify T-A | low | 2 |
| B-33 | Drill RNG: mixed status stability-aware (QA T-B P-1 option c): the solver reports a class's frequency at an intermediate CFR+ checkpoint (e.g. the average over the last half of the iterations) next to the final one, and a class is mixed only when both are in 10–90% and agree within 0.10; needs a snapshot in `solveMultiPushFold`, a new result field through the worker, study reports and caches. Until then RNG grading is EV only and "Đúng tần suất" is informational | feature | QA T-B poker-critic P-1 / fixer | med | 2 |
| B-34 | Drill: frequency-answer mode ("bao nhiêu % shove?" on borderline hands, scored by the distance to the solver frequency, same convergence caveat), paired with the B-6 range-paint mode | feature | QA T-B poker-critic ideas | low | 6 |
| B-35 | Study: stability-tagged charts (solver frequency ± the last-half vs full average), so students see which cells are noise (with B-33) | feature | QA T-B poker-critic ideas | low | 2 |
| B-36 | Drill speed analytics: decision-time distribution per node type and per grade ("slow but correct" vs "fast and wrong"), flag wrong answers in < 1 s (autopilot leaks), per-hand time column in the session report | feature | QA T-B poker-critic ideas | low | 6 |
| B-37 | Drill: progressive timebank (15 → 10 → 8 → 5 s as the speed stats improve) instead of Cấp 4's fixed 10 s | feature | QA T-B poker-critic ideas | low | 2 |
| B-38 | Drill Cấp 4: bias dealing toward bubble / ITM call nodes (ICM pressure at speed; with B-31) | feature | QA T-B poker-critic ideas | low | 2 |
| B-41 | Drill: persist the Tự chọn RNG / speed toggles and timebank seconds (localStorage per user, like the level state; in memory only since T-B) | feature | QA T-B tester note / fixer | low | 2 |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-59 | **In progress: DRILL-1 Part 1** (mid stage, `field` stacks, level policy, stage-check migration). Drill realism: a "mid" drill stage (ICM with the realistic field, labelled "gần chipEV"; needs the `drill_decisions_stage_check` schema change), non-hero seats from `drawFieldStacks` around the stage average with no 20bb cap (only the drilled confrontation ≤ 20bb, `pushFoldNodeOk` from B-58), levels moving mid → bubble → ITM / FT bubble → FT + PKO / satellite, drop "Đầu giải 1.000/1.000 · 5–15bb" as a default level; consider the degenerate-node skip for the random drill. PC done (dogfood PC §B-59). **Next after the B-58 package** | feature | dogfood U-8, D-8 | 4.5 (3×3÷2) | 2 |
| B-68 | ICM: Future Game Simulation (FGS) option next to Malmuth–Harville (ROADMAP "FGS later") | feature | dogfood U-15 | 1 (2×2÷4) | 2 |
| B-72 | A11y II: roving tabindex + arrow keys on 13×13 grids (169 tab stops today), Ranges cells as buttons with keyboard paint, sub-mode toggles as tablists / `aria-pressed`, `aria-live` on Study / ICM status lines | a11y | dogfood D-11 rest | 4.5 (3×3÷2) | — |
| B-73 | Design system (docs/DESIGN-TOKENS.md Part 2): `HandGrid` replacing the 4 grid implementations, `ActionLegend` on every grid (Push/Fold and the drill mini grid have none), single-hue Nash ramp (colour-blind safe), Preflop label contrast, grid + detail side by side ≥ 1100px, larger phone labels, type / space / radius scales, 40px touch targets, drawer field groups (hide "Tốc độ"), active tab ≠ primary button. Retire the `--raise` / `--call` aliases | ux | dogfood D-1 rest, D-5 rest, D-9 rest, D-10, critic "design system" | 2 (4×2÷4) | — |
| B-75 | Brand identity (ROADMAP "Brand identity"): name, logo, display font with Vietnamese diacritics, signature colour that is not an action colour, Vietnamese grade names / badge shapes; user approves name and logo | feature | dogfood D-13 + ROADMAP | 1.5 (3×2÷4) | — |
| B-76 | Push/Fold + Study: one-click "Bàn PKO mẫu" (realistic mixed-stack table drawn like the drill: log-normal around the average, bounties from `drawBounties`) — writes to the saved settings, needs a UX decision (confirm / undo) | feature | dogfood PC §B-61 rec. 1 | 3 (3×2÷2) | 2 |
| B-77 | PKO "cover map" in drill / Study feedback: who covers whom, each seat's bounty in bb | feature | dogfood PC idea 2 | 3 (3×2÷2) | 2 |
| B-78 | Drill "AA fold" challenge pack: ~20 curated satellite / FT-bubble spots where premiums fold, mixed with "call AA vs a tiny stack" counter-examples (needs T-9 saved drills) | feature | dogfood PC idea 4 | 2 (2×2÷2) | 6 |
| B-79 | Toolchain majors: vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 (clears 6 dev-only `npm audit` findings incl. 2 critical tinypool via vitest; prod audit 0); bench / build:preflop must stop calling `node_modules/vite-node/vite-node.mjs` | chore | PM FIX-1 triage (stale Dependabot major branches) | 4.5 (3×3÷2) | — |
| B-80 | React 18→19 (+ @types/react, @types/react-dom), @vercel/analytics 2, @vercel/speed-insights 2; full smoke + tester re-run (after B-79) | chore | PM FIX-1 triage (stale Dependabot major branches) | 2 (2×2÷2) | — |
| B-81a | Ranges import: a running import that finishes while the Ranges tab is closed, after the tournament settings changed, lands on an empty grid with the old settings (its name still states the table/stack). Needs the settings readable outside React | bug | B-81 review-final | low | — |
| B-81b | Ranges import: make "Study → Preflop 15–60bb" in the approximation note a real link (needs tab routing, e.g. a hash/route per tab) | feature | B-81 poker-critic P-7 | low | — |
| B-81c | qa/scripts/verify-round1-extra.cjs fails 3 checks on main too (equity: editing hand / board clears result; trainer: F after other tabs): stale script or real regression — check | chore | B-81 tester + fixer | low | — |
| B-83 | **In progress: DRILL-1 Part 2** (hand buffer `BUFFER_HANDS = 3`, a FIFO of up to 2 pre-solves). Satellite drill: fast answers still hit a solve (`app.drill.satellite.next` 20–25 ms at 3 s reading time, but 1 s → 2/24 hands at 0.4–1 s, 0.3 s → 8/24 at 0.5–2.5 s): scenario spots are uncached and often give fewer than `handsPerSolve('icm')` = 3 reports, so keep two solves in flight (pre-solve depth 2) when the last solve returned fewer than 3 hands; with B-25 / cooperative cancel | perf | QA FIX-2 perf F-2 (B-58 perf F-7) | 2 (2×2÷2) | — |
| B-84 | Tech debt: drop the unused `drill_results` table and `drill_stats` view (the cash RFI trainer's, unused since B-67) from `supabase/schema.sql`, after a verified DB backup; keep the schema idempotent (`drop view if exists` / `drop table if exists`) | chore | FIX-2 /simplify | low | — |
| B-66c | Drill (owner: drill session): while a stored session is still being restored at startup (header "Đang khôi phục phiên…", `authLoadState.get().startup === 'restoring'` in `src/lib/db.ts`; seconds on a slow link) a drill decision goes to anonymous local history (`gto.drillHistory:anon`), not to the account; hold the save until the restore settles, or re-home it after sign-in | bug | QA B-66a tester T-2 (fixer: header state added, drill code not touched) | low | — |
| B-66d | Bench: `app.firstLoad.session.prod` (preview of `bench/results/dist-prod`, Supabase faked by `page.route`, CDP Fast 3G, nav start → `.hdr-user`), budget ≈ origin/main + 10% (~2,100 ms), so a startup waterfall that only exists with env (B-66a perf F-1) is caught by `npm run bench` | chore | QA B-66a perf F-3 | low | — |
| B-66e | Expired / used magic link (`#error=access_denied&error_code=otp_expired&error_description=…`): no message is shown and the hash stays in the URL (same before B-66a); show the error (Vietnamese) near "Đăng nhập" and clear the hash | bug | QA B-66a tester (info) | med | — |

### Deferred from the P3-1a QA round (fixer, 2026-12-04; reports in qa/reports/P3-1a/)
- **B-43 (1b grid):**
  - Perf F-7: canonical sub-game keys. With a BB ante or no ante, opener k's sub-game depends only on the seats behind
    it, so 9-max LJ ≡ 6-max UTG (tested, PREFLOP.md §5.3). Key on `[behind = n − 1 − k, HU flag, ante, S, open, model…]`
    and remap seats when serving. This saves re-solves on a table-size change and cuts the grid by ×0.58 (not for
    classic antes).
  - Perf F-8: the §8 format (all infosets, base64) is 9.0 MB raw, over the 4 MB budget, and 8- / 9-max files exceed
    12 KB gz. Decide: (1) mask unreached classes to a canonical action before quantizing; (2) F-7 dedup; (3) reach-sparse
    rows or binary assets; or restate the budget as total gz (≈ 1.9 MB gz unmasked, no dedup).
  - Perf F-9: recompute EVs on load lazily per requested opener (a whole 9-max file costs ≈ 30–40 ms, over the 20 ms of
    §8; one opener ≤ 6 ms), in the worker. Build-time estimate ≈ 27 min single-thread before the P3-1a alternating-update
    speedup, which needs 1.3–2.5× fewer iterations (re-measure).
  - Poker-critic idea 4: a fast sanity dashboard script (RFI per position, BB defence per opener, reshove share at 20 / 25
    / 40 / 60bb) to check the grid against the §5.4 bands before files are generated.
- **B-44 (4-bet to size, ICM):**
  - Poker-critic P-5: small 3-bets are rare at 20–30bb (BTN vs CO 0.8%, BB vs BTN 0.1% at 25bb). Consider IP 3-bets of
    2.5× at ≤ 40bb (modern MTT ≈ 2.2–2.7×) once 4-bets to size exist. Measured with IP 2.5×: 1.9 / 1.8 / 2.6%, so the
    sizing is not the main cause (the flat rule and the post-3-bet truncation are). Until then the UI could say "3-bet
    nhỏ hiếm ở 20–30bb trong mô hình này; phần lớn là all-in". Knife-edge worth a comment: at 25bb with a 1bb BB ante the
    BB's small 3-bet exists only by equality (8 ≤ 24/3); a 1.25bb ante removes it.
  - Poker-critic P-3 remainder: at 40bb the BB still jams 14.4% over a BTN open (small 3-bet 0.7%), and the BTN 4-bet-jams
    16% of its range over an 8bb 3-bet. This comes from the fold / call / jam truncation after a 3-bet (labelled in the
    UI). Re-check it with 4-bet to size.
  - Perf F-4: Huỷ terminates the worker and drops every cache (push/fold, Study, preflop). Use cooperative cancellation
    (a SharedArrayBuffer flag checked in onProgress; needs COOP / COEP) or keep the caches in a long-lived second worker.
    Once that exists, also abort a superseded solve that is < 50% done (F-5; today it finishes and lands in the cache).
- **B-46 (SB limp):** poker-critic P-6: the SB is raise-or-fold, so the BB-vs-SB node is the least representative one.
  Add to the SB notice "BB vs SB cũng dựa trên SB chỉ raise".
- **B-47 (multiway):**
  - Poker-critic P-2: BB-only flats make the IP jams / 3-bets of the responders before the BB too wide (deviation
    recorded in PREFLOP.md §1.3).
  - Poker-critic idea 5: IP flats with a realization penalty per player left to act (e.g. −0.05 per seat behind) as a
    cheap step before real multiway trees.
  - Poker-critic P-6: with the P-1 fix, UTG at 40–60bb is 19–19.5%, about 1–3 points wider than the references, because
    there are no IP flats or squeezes. It is labelled; no change.
- **B-49 (calibration):**
  - Poker-critic idea 3: `gamma` and the SPR ramp are in `REALIZATION` (P3-1a P-1), ready to fit per role and hand bucket
    against our postflop solver.
  - Poker-critic idea 1: show the break-even share next to the equity on facing nodes ("Cần 18.2% pot share để call; tay
    này nhận ≈ 14% sau hiện thực hoá").
  - Poker-critic idea 2: a "realization off" teaching toggle (gamma = ip = oop = 1).
  - With no ante the BB defence vs BTN at 25bb is 44.8% (a little tight, right direction).
  - EVs of actions a class never takes depend on barely trained later nodes. Up to ≈ 1bb apart between two
    0.002-equilibria, e.g. J2s UTG raise, while fold is clearly best in both. Consider showing "—" for an action whose
    EV rests on unreached nodes.

### Deferred from the P3-1b QA round (fixer, 2026-12-10; reports in qa/reports/P3-1b/)
- **B-49 (calibration):**
  - Poker-critic P-1 (suited connectors): at every stack the BTN folds 87s–54s while it opens K2o / Q7o / J8o (8-max BB
    ante, open 2: 87s–54s 0–2% at 20–60bb; K2o 99%, Q7o 99%, J8o 84–98% at 40–60bb). At 40–60bb the reshove share is
    in or below the references, so the cause there is the realization model: suited gets one flat +4% and there is no
    connectedness / playability term. Add a per-class playability term and fit it against our postflop solver. Add a
    dashboard band with it: BTN 40bb (8-max BB ante, open 2) opens ≥ 4 of {98s, 87s, 76s, 65s, 54s} at ≥ 50%; the grid
    must then be regenerated. The "Vì sao xấp xỉ?" copy already names the cause (fixed in the QA round).
  - Poker-critic P-2 (open size): BB defence vs the BTN drops 21 points from a 2bb to a 2.5bb open (25bb BB ante 65.7 →
    44.8; 40bb 70.2 → 48.9; vs UTG 25bb 38.8 → 20.6) where the references show ≈ 8–12 points. A block of BB hands sits
    on the 18.2% → 23.1% pot-share threshold after γ = 2.3 stretching and OOP ×0.88. Calibrate the slope of the BB's
    realization near a 20% share (γ per role, the OOP factor of SRP calls). Magnitude band for the dashboard (warns
    today): BB defence vs BTN 2.5bb ≥ vs 2bb − 14 points at 25 / 40bb with a BB ante.
  - Poker-critic P-3 residue: the shown EVs below 2% own reach now use best-response continuations (PREFLOP_DISPLAY_EPS).
    Rows above 2% can still read up to ≈ 0.1bb below their best-continuation EV (counts in qa/reports/P3-1b/fixer.md).
    The clean fix is in the solver: discount the early uniform iterates in the average (weights t² or delayed
    averaging).
  - Poker-critic P-9 / idea 3: deep-stack open-jam nodes below 2% (SB 40bb 1.2%, BTN 25bb 0.8%) are indifference noise
    between raise and jam; consider folding them into "tình huống hiếm" with an explanation.
- **Perf F-5 (repo growth):** policy written in PREFLOP.md §8.9 (one data commit per PR, built last; revisit at
  ~25 MB packed history or a > 5 MB raw generation, then move the data out of git).
- **Perf F-6 (bench tooling):** `host.cpu.control` (integer ALU loop) does not see allocation / GC / memory-bandwidth
  noise (equity.2way −31%, icm.report +60%, drill.report +127% on unchanged code). Add an allocation-heavy second control,
  raise app `RUNS` 3 → 5 (or min-of-medians over two passes), and flag a regression only beyond the controls' delta
  + 10%. → FIX-2 QA perf round (with B-58 F-8).
- **Perf F-8 (headroom):** `preflop.grid.file.max.gzip` and `preflop.grid.total.raw` sit at 92–93% of budget; the next
  model changes (B-44 / B-47 / B-49) may cross them. Fallbacks in PREFLOP.md §8.2 (1/100 rows for late nodes, split
  `ring`); a binary payload would be −23% gz (771 vs 1,005 KB) but loses CDN JSON compression — last resort.
- **Tester T-5:** `qa/scripts/tb-tester.cjs` "timeout shows as hết giờ in the worst list" is flaky (random drill spots);
  assert on a deterministic spot. → **in FIX-2** (with B-65(c)).
- **Poker-critic P-6 polish:** the footer's "/ lượt tới BTN" would read better as "khi fold tới BTN" (1a copy, shared
  by the on-demand footer and tests). → shipped in FIX-1.

### Deferred from the B-58 QA round (fixer, 2026-12-10; reports in qa/reports/B-58/)
Triage 2026-12-11 (FIX-2): R-5 → B-25; F-3 → FIX-2 (developer); F-7 and F-8 → FIX-2 QA perf round (bench only).
- **Reviewer R-5 (rotation cache loss on abort):** with Xoay button, "Chia lại" / "Áp dụng & chia lại" / "Huỷ" during
  the prefetch terminates the worker (`stopRun` → `ctl.abort()`), and every table solve already cached (LRU 24) is lost,
  so the next rotation re-solves each button position (seconds each with ICM 8–9-max). Options: in table mode let the
  in-flight prefetch finish and drop its result (same game set, useful for the cache), or a cooperative "cancel" message
  the solver checks between iterations instead of terminating the worker.
- **Perf F-3 (lazy drillTable import):** DrillRun imports `lib/drillTable` statically, so every random-drill user
  downloads its 1.3 KB gz chunk. Load it in `prepareTable` with `memoImport(() => import('../lib/drillTable'))`, like
  the satellite chunk. Bytes only (DrillRun is prefetched on mount).
- **Perf F-7 (satellite next-hand bench):** satellite spots return fewer than 3 drillable reports in ~40% of solves, so
  the next hand needs a new solve more often (cold solve median 2.5 s, p90 3.7 s). Add `app.drill.satellite.next`
  (budget 500 ms, like `app.drill.next.icm`) in the next perf round.
- **Perf F-8 (bench method):** `host.cpu.control` (single-thread loop) reads normal under multi-agent contention that
  slows unchanged code up to 2×. Until the control measures contention (a 4-thread worker loop, or the load average
  recorded with each run), confirm drill / app deltas with an interleaved origin/main A/B. (Related: P3-1b perf F-6.)

### Dogfood 2026-12-10: finding → backlog map (PM, 2026-12-10)
Every finding is mapped. Report IDs: player U-1…U-16, ux-critic D-1…D-13.

**Player findings**
- U-1 → B-58 (drill on the settings' table) and B-56 (UI note + drawer copy, UX-1).
- U-2 → B-61 (PC).
- U-3 → B-60 (PC).
- U-4 → split by cause; see "U-4 cross-check" below.
- U-5 → B-51.
- U-6 → B-50 (a, b), B-53 (c, d) and B-70 (e).
- U-7 → B-70.
- U-8 → B-59 (PC), plus the bounty part in B-61 and the FT bounties in B-58.
- U-9 (slow bubble deals) → B-22 (existing perf item, updated).
- U-10 (ICM field groups) → B-64. The hand-off called this "U-9"; in the report it is U-10.
- U-11 (Equity errors in English) → B-9 (existing, now UX-1). The hand-off called this "U-10"; in the report it is
  U-11.
- U-12 → B-65.
- U-13 → B-52 (landing, UX-1) and B-66 (beginner mode).
- U-14 → B-67.
- U-15 → existing items: B-45 (15–60bb drills), B-44 (preflop ICM / PKO), T-9 (spot builder), B-58 ("play my FT"),
  B-46 (SB limp), T-8 / Phase 6 (leak tracking), Phase 7 (HH import), Phase 4 (postflop). New: B-68 (FGS).
- U-16 → B-69.

**UX-critic findings**
- D-1 → B-55 (tokens and non-preflop grids, UX-1) and B-73 (rest, Nash ramp).
- D-2 → B-52.
- D-3 → B-70.
- D-4 → B-50.
- D-5 → B-54 (UX-1) and B-73 (Preflop labels); the disabled buttons go to B-52 / B-74.
- D-6 → B-51.
- D-7 → B-71 (copy), B-66 (jargon) and B-67 (legacy cash).
- D-8 → B-56 (UI) and B-59 (mid stage).
- D-9 → B-57 (UX-1) and B-73 (field groups).
- D-10 → B-73.
- D-11 → B-54 (UX-1) and B-72.
- D-12 → B-74.
- D-13 → B-75.

**U-4 cross-check against the P3-1a labelled limits**
The labelled limits are: BB-only flats, no squeeze, chipEV, the realization model, and the fold / call / jam truncation
after a 3-bet.
- **"SB vs BTN 40bb all-in 16%":** explained by BB-only flats. The SB cannot flat, so it continues by jamming
  (P3-1a P-2, PREFLOP.md §1.3). This is labelled, so it goes to B-47 with no new item.
- **"BB vs BTN 25bb: T7s jams 98%, 3-bet 0.0%":** explained by P3-1a P-5 (small 3-bets are rare at 20–30bb in this
  model) plus the truncation after a 3-bet. This is labelled and goes to B-44, with no new item.
- **"BTN RFI 25bb folds 98s–54s, T7s, T9o but opens K2o, K3o, Q8o, Q5s, J9o; 22 jams 100%":** the labelled limits do
  **not** explain this hand-class ordering. It is a genuine open question and goes to **B-62** for the poker-critic.
  - Likely suspects: the realization model gives no playability credit to suited connectors (B-49), and reshove-heavy
    defence favours blocker / high-card hands at 25bb.
  - Ranges are not changed until the report.
- **Default nodes:** a UX issue, B-63 (after B-43, because it touches `PreflopStudy.tsx`).

**Needs poker-critic input before any change**
- B-60 (satellite scenarios and the bb equivalent).
- B-61 (PKO default: model or default?).
- B-62 (BTN 25bb ordering).
- B-59 (mid-stage model).
- Light checks, which can run alongside the implementation: B-58 (nodes of a fixed table), B-64 (display rule), and
  B-65 part (a).

Done: the poker-critic preflight is in `qa/reports/dogfood-2026-12-10/poker-critic.md` (verdicts for B-58…B-65(a) and the
new P-1, fixed in B-43).

**Queue (updated 2026-12-10 after B-43 and UX-1 shipped; PC preflight done)**
1. Package "Bàn của tôi": B-58 + B-60 + B-61 + B-65(a) (spec under "## Next").
2. B-59 (mid stage, realistic field, level progression; schema change).
3. B-63, then B-70.

Updated 2026-12-22: B-82 (PR #36) and B-86 (PR #37) shipped. DRILL-1 (B-59 + B-22, with B-24, B-25, B-32 and B-83) is in progress on `claude/project-thread-oh2mth`; Parts 3–4 become DRILL-2 if they do not fit (see "Order after DRILL-1").

## Done
| ID | Title | PR/commit |
|---|---|---|
| — | QA round 1 fixes, exact equity matrix, QA + improvement agents | merge 33ad6cd |
| B-1 | Tournament settings model + settings panel | PR #12 |
| B-2 | ICM engine + bubble factors + ICM calculator tab | PR #14 |
| B-3 | Multiway push/fold solver (≤ 20bb): shove + call-off from every seat, antes, chipEV / ICM / PKO | PR #17 |
| B-4 | Nash chart view: max stack to shove / call per hand per position | PR #19 |
| B-5 | Study view: spot picker, shove/call grid, EV per hand, chipEV ↔ ICM and bounty comparisons | PR #21 |
| B-6 + T-1 | Tournament drills (shove/call/fold by stage, EV-loss grades, history) | PR #22 |
| T-2 + T-4 | Difficulty levels 1–2 with adaptive gates, session report + "Drill lại" (package T-A; spec in git history) | PR #24 |
| T-5 + T-3 | RNG mode + timebank, drill levels 3–4 (package T-B; spec in git history) | PR #26 |
| B-42 | P3-1a: tournament preflop solver + Study "Preflop 15–60bb" (chipEV, logit realization model; spec in git history + docs/PREFLOP.md) | feat/P3-1-preflop-solver |
| UX-1 (B-50..B-57, B-9) | Dogfood quick wins: mobile overflow, drill landing/focus/marking, touch, contrast + focus ring, action-colour tokens, stage note, sticky drawer footer, Vietnamese errors | PR #29 |
| B-43 | P3-1b: shipped preflop grid (189 files, content-hash dir), lazy loader, instant stack switching, P-1 off-path EV fix | PR #30 |
| B-62 | BTN 25bb RFI ordering: PC report (not a solver bug; one-responder reshove pressure + no playability term); labelled in "Vì sao xấp xỉ?" in B-43. Root-cause fix tracked in B-44 / B-47 / B-49 | PR #30 |
| B-28 | `drill_decisions_session_idx` index | T-A code-review (schema.sql) |
| B-40 | `bundle.display.js` budget: verified on main (0.35 KB raw / 0.3 KB gz in bench/budgets.json; measured 0.29 / 0.25 KB 2026-12-10) | closed in FIX-1 triage (already on main) |
| B-39 | Bench noise note (hover.max / tableField near budget on a slow host): closed, no code change; re-open only if both fail with a normal `host.cpu.control` (perf F-6 tooling note stays) | closed in FIX-1 triage (not a bug) |
| FIX-1 (B-7, B-8, B-11, B-19, B-63, B-70, B-74a) | Range round-trip + strict frequencies, dead-worker restart, shipped Nash charts win, Preflop Study defaults, header/nav redesign, empty states | PR #31 |
| FIX-2 (B-16, B-17, B-20, B-21, B-23, B-10, B-64, B-65, B-67, B-69, B-74) | Cash content removed (B-67), all-seated rule (ICM/drill), effective-stack titles, merged ICM field row, worst-list threshold, paste-box errors, `<0.01%`, shared GridPlaceholder, tests typechecked in CI | PR #33 |
| FIX-3 (B-71) | Copy pass: one Vietnamese name per spot ("Open shove", "Gặp shove", "Gặp open shove"), "Solve" → "Giải", tab "Push/Fold", one "xấp xỉ" disclosure per view (Preflop on the first screen), session report "fold → shove" | PR #35 |
| B-85 | Stale QA scripts fixed (no real app bugs found): p3a-tester-stacks / -explore / -probe-stale (P3-1b snapping grid slider, "Stack khác", title badge; superseded-solve latency now info-only), fix1-tester-explore (99:1.00 → 99 accepted, third round trip must be identical), b5-tester (PKO needs per-seat stacks, B-61), ta-tester-explore (only `.scroll-x` / `header nav` may overflow), fix2-tester-explore ("min-cash" is a tournament term; payout fixture sums to 100%), b3-fixer-ui (B-61 bounty copy), ux1-tester-explore (skip `.nc-placeholder` grids) | PR fix/b85-qa-scripts |
| B-81 | Ranges: "Nạp range giải đấu" — one-click import from Preflop 15–60bb (shipped grid first, live solve otherwise; effective-stack default, honest names such as "3-bet/shove", SB-limp / ICM / model notes) and from the Nash chart (push / call at 1–20bb, edge hands listed); confirm before replacing a painted range. Spec docs/specs/B-81.md | PR feat/b81-range-import |
| B-66 | Beginner mode: 27-term Vietnamese glossary (poker-checked, tied to the scoring constants by tests), click/tap/keyboard <Term> popovers, one short intro per tab, header "?" → "Thuật ngữ" dialog with search; default ON on a fresh device, OFF for existing users; prefs per device + account (Supabase user metadata, validated, no schema change); drill timebank pauses while the glossary is open. Spec docs/specs/B-66.md | PR feat/b66-beginner |
| B-58 + B-60 + B-61 + B-65a | "Bàn của tôi" drill on the settings table (rotating button, plan preview), satellite scenarios incl. safe-vs-medium fold-AA spots and "% một ghế", PKO defaults (bountyMean, ratio warnings, PKO off for uniform stacks), call verdict copy | feat/B-58-my-table |
| B-66a | Perf: @supabase/supabase-js is a lazy chunk (getSupabase accessor; loaded at startup only for a stored session / auth callback URL, else on sign-in or data use); production-env index.js 123.1 → 64.8 KB gz (spec docs/specs/B-66a.md) | feat/b66a-lazy-supabase |
| B-66b | Bench: dummy-Supabase-env build records bundle.index.js.prod.* and bundle.supabaseClient.js.prod.* with budgets | feat/b66a-lazy-supabase |
| B-82 | Ranges keeps the painted range across tab switches (`rangesWork` module store) | PR #36 |
| B-86 | Equity keeps its inputs and result across tab switches (`equityWork` module store) | PR #37 |
- Note (FIX-2): qa/scripts/b2-verify.cjs fails at `fill("NaN")` on a number input in the ICM tab (Playwright refuses it) on main too — fix the script. → in FIX-2 (QA-1; cause: `.panel.first()` no longer holds the "(N entry" text).
