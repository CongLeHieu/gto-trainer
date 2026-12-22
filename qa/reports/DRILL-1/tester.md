# Tester report: QA round DRILL-1

Worktree `/home/user/wt-drill`, branch `claude/project-thread-oh2mth` at `3de1337`. The change under test is `git diff origin/main...HEAD`.
I tested the production build with `vite preview` on port 4173 in headless Chromium, in the 4-vCPU container.
The perf and critic agents were running at the same time, so the timings below are noisy.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before the new tests) | pass: 70 files, 1202 tests |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass: 145/145 |
| `npm test` with the new `tests/drill1-tester-edge.test.ts` | **8 failures**, all intentional (they reproduce T-1, T-2 and T-3); 17 new tests pass |
| Cấp 1: mid, `ICM (gần chipEV)`, BTN/SB open, hero 10–15bb, a seat > 20bb in ≥ 50% of hands | pass (12/12 hands) |
| Cấp 2: bubble, ICM, call spots present | pass; hero stack out of range (T-1) |
| Cấp 3: ITM or `Bubble bàn cuối`, RNG roll on every hand | pass, except the hand already on screen at the level change |
| Cấp 4: final table, PKO, 10 s timebank | fail: stale FT-bubble hands after Cấp 3 → 4 (T-2); hero stack out of range (T-1) |
| Level change mid-run (2→3, 4→1, answered / unanswered / racing Space): stale hands dropped | pass (4→1 drops the queued Cấp 4 call spots, AC 4) |
| 1 s cadence, Cấp 1 / 2 / 3 / 4: wait for the next hand | pass: p90 8–32 ms after the first hand (one wait of 463 ms) |
| 0.15 s cadence, Cấp 2 (12 hands) | pass: every wait ≤ 14 ms |
| Chia lại ×2 + Huỷ + Chia lại during a run | pass |
| Tự chọn: Giai đoạn enabled, "Giữa giải (mid)" offered, "Stack thực tế" default, "Stack của bạn từ" label, min 25bb rejected | pass |
| Tự chọn early / mid / bubble / itm / finalTable / random / equal stacks | pass; hero stack out of range with field stacks (T-1) |
| Under a level: Giai đoạn, Mô hình EV, PKO and stack controls disabled; note text; closed summary | pass (minor UX: T-4) |
| Satellite, 1,000 runners: Cấp 1 is mid; Cấp 2–4 are satellite bubble; level copy | pass |
| Satellite, 30 runners: Cấp 3–4 | fail (T-3) |
| Bàn của tôi (settings stage mid / bubble): `ICM (gần chipEV)` / `ICM`; rotation | pass (rotation waits up to 8.8 s; DRILL-2 scope) |
| Session report and history list "Giữa giải (mid)"; survive a reload; level persists | pass |
| Drill lại from the session report (mixed stages) | pass |
| 390 px phone at Cấp 1 / 3 / 4, feedback, config open: no horizontal overflow | pass |
| `hardwareConcurrency` 2: no helper workers, drill works; 4 cores: 2 `icmWorker` helpers | pass |
| Schema: `qa/scripts/schema-rls-check.sh` on the local Postgres 16 | pass. Applied twice, plus a pre-B-59 check that gets replaced. `mid` is accepted and `late` is rejected. A user with 5,060 rows is trimmed to 5,000 while user B is untouched. The trim cannot be called by anon / authenticated / public. |
| Page errors / console errors in every browser run | none |

## Failures

### T-1 (major): the drilled hero stack is often outside "Stack của bạn từ … đến … bb" and outside the level's hero range

**Repro (browser):**
1. Trainer → Cấu hình → Độ khó "Tự chọn". Keep "Stack thực tế" and the range 5–15bb. Set Giai đoạn to Bubble, ITM or Bàn cuối.
2. Bắt đầu drill and play about 10 hands.

The same happens at Cấp 2–4 with no setup (default GG 8-max).

**Expected:** the hero stack is within the configured range. The config label is "Stack của bạn từ 5 đến 15 bb". The level policy sets the hero to 5–20bb at Cấp 2–3 and 3–20bb at Cấp 4.

**Actual:** about 1 hand in 5 puts the hero on a field seat. Examples from the browser:
- Tự chọn 5–15bb: "Mọi người fold tới bạn ở BTN (40.5bb…)" and "HJ … 32bb".
- Cấp 2: "BTN 47bb", "SB 53bb", "BB 59.5bb".
- Cấp 4: "BB 69.5bb", "CO 51.5bb".

Measured with `qa/scripts/drill1-tester-herorange.mts`, over the first 3 candidates of 400 spots (about the hands drilled per solve), the share outside the range is:
- 24% under Tự chọn;
- 16% at Cấp 2;
- 19% at Cấp 3 and at Cấp 4.

The hero stack goes up to 84–90bb. The pushes stay ≤ 20bb effective, so the spots are still valid push/fold, but the stack the user picked is not respected.

**Cause:** `src/lib/drillField.ts:86` (`fieldCandidates`). After the hero's own nodes, the candidates include "every other node" of the table. The hero of those nodes is a field seat drawn by `drawFieldStacks` up to `min(100, 3A)`, with no hero-range check. The spec rule ("then every other node that passes pushFoldNodeOk") conflicts with "Hero: … uniform in heroRange" and with the UI label.

**Possible fixes:** filter the other-seat candidates to heroes within `[minBb, maxBb]`, or change the label and copy.

**Test:** `tests/drill1-tester-edge.test.ts` › "QA DRILL-1 T-1" (4 failing cases).

### T-2 (minor): after Cấp 3 ↔ Cấp 4, the queued hands of the other level are kept

**Repro:**
1. Select Cấp 3 and play hands at a 1 s cadence until a "Bubble bàn cuối" hand appears.
2. Select Cấp 4 while a hand is shown, then answer and press Space.

**Expected:** the next hand is "Bàn cuối (final table)". The spec (B-32) says queued spots that do not fit the new level are dropped.

**Actual:** this reproduced in 3 of 3 full runs. Up to 3 more "Bubble bàn cuối · còn 9/1.000 người" hands are dealt at Cấp 4 after the one already on screen, with the Cấp 4 timebank and counted for Cấp 4. The reverse also holds by the same code: Cấp 4 → 3 keeps final-table spots, which Cấp 3 never drills.

**Cause:** `src/lib/drillPolicy.ts:30`. `stageOk` compares only `spot.stage`, and the FT-bubble policy stage and the FT policy stage are both `'finalTable'`; `ftBubble` is not taken into account. Distinguishing them needs `playersLeft > seats`, the same rule as `spotStageLabel`.

**Test:** `tests/drill1-tester-edge.test.ts` › "QA DRILL-1 T-2" (2 failing cases).

### T-3 (minor): in a small satellite, Cấp 3–4 do not drill the satellite bubble (spec AC 3), and the level copy does not match

**Repro:**
1. Settings: GGPoker, event type Satellite, field 30 (3 seats).
2. Trainer: Cấp 3, then Cấp 4.

**Expected:** spec AC 3 says that in a satellite event Cấp 2–4 give satellite-scenario spots. The Độ khó option text says "bubble satellite (ICM)".

**Actual:**
- Cấp 3 gives "Bubble bàn cuối · 8-max · còn 9/30 người, 3 giải được trả".
- Cấp 4 gives "Bàn cuối (final table) · còn 8/30 người".

Both are ordinary field spots, not the satellite scenario. `qa/scripts/drill1-tester-probe.mts` shows the same for 100 runners at 9-max, Cấp 3: the stage drawn is `itm`. That preset has 11 left and 10 seats, so a hand labelled "ITM (vừa vào tiền)" is really still on the bubble.

**Cause:** `src/lib/drillLevel.ts:225-226` (`levelStages`). Only the "everyone seated" stages are dropped, and bubble is the fallback only when no stage is left. In small satellites the itm / finalTable presets still have more players than seats.

**Test:** `tests/drill1-tester-edge.test.ts` › "QA DRILL-1 T-3" (Cấp 3 and Cấp 4 fail; Cấp 2 passes).

### T-4 (minor, UX): under a level, the disabled stack inputs show the draft's range, not the level's

**Repro:** Cấp 1, 3 or 4 → open Cấu hình.

**Expected:** the spec says the disabled controls show "theo cấp độ".

**Actual:**
- "Stack của bạn từ [5] đến [15] bb" is disabled, with "theo cấp độ" shown next to it.
- The inputs still show 5 and 15, while the level deals 10–15bb (Cấp 1), 5–20bb (Cấp 2–3) or 3–20bb (Cấp 4).

**Cause:** `src/components/DrillTab.tsx:467,470` (`value={draft.minBb}` / `value={draft.maxBb}` while `locked`).

## Observations (not filed as bugs)

- **Satellite with 1,000 runners, Tự chọn bubble + random stacks, 1 s cadence, 15 hands:**
  - On the branch, p90 waits over 7 runs were 4, 8, 9, 292, 854, 1146 and 2200 ms (max up to 6.3 s).
  - On origin/main (built in `/tmp`, 2 runs), p90 was 5 and 8 ms, with a max of 3.8 s.
  - Right after a level change, sat1000 Cấp 2 and Cấp 4 showed single waits of 4.1 s and 8.8 s.
  - Other agents were running benchmarks at the same time, so this is inconclusive. It is relevant to Part 2 AC 4 (`app.drill.satellite.next.1s.p90 ≤ 500 ms`) and is handed to the performance engineer.
- **Bàn của tôi with Xoay, 8-max ICM:** waits of 2–8.8 s per position. This is expected until DRILL-2 (Part 3 cache admission).
- **Session report and history:** they group "Bubble bàn cuối" hands under "Bàn cuối (final table)". This follows the spec (the record stage stays `finalTable`).
- **Harness problem I found and fixed:** in early runs my script seemed to show stale hands and keys that were ignored. The cause was my own wait condition: it matched `.error`, a class the feedback also uses for negative EV numbers. After the fix (`qa/scripts/drill1-tester-explore.cjs` `spotReady`), the Cấp 4 → 1 and 2 → 3 transitions were clean in every run. None of the findings above depend on that early data.

## New tests

`tests/drill1-tester-edge.test.ts` has 25 tests: 17 pass and 8 fail on purpose (T-1, T-2, T-3). What the passing tests cover:

**`fieldDraw` edge cases:**
- Forced fallback to a BTN open after 50 rejected draws (UTG, 20bb hero, 40bb table).
- Heads-up open / call seats.
- A one-point hero range.
- Field seats within `[2, min(100, 3A)]` at a small average.
- `btnSb` puts both the BTN and the SB in range at 3, 6, 7, 8 and 9 seats, and every candidate is BTN or SB.
- No early-seat open candidate deeper than 12bb effective.

**Level policy hygiene:**
- `stageConfig` never carries `ftBubble` / `heroSeats` over from the draft.
- `levelConfig` at null / Cấp 1 / Cấp 2 (Cấp 1 keeps the user's hard share).
- The `levelStages` memo keys on table size and node types, and gives no stage for an empty node list.
- `levelConfigErrors` ignores draft stack / stage errors under a level but keeps the hard-share error.
- 100 spots per level all have candidates that `policyAllows` keeps.
- `drillStageOf` for every settings stage.

**Sub-game plan and pool:**
- `drillSolvePlan` with no candidates, count 0, the designated node at seat 0, and the ordering of nodes inside the sub-game before earlier openers.
- `subgameFrom` clamping and flooring (including NaN).
- `icmPoolSize` for 0 up to 64 cores.

## Scripts (qa/scripts/)

- `drill1-tester-explore.cjs`: the browser exploration, in phases `levels`, `fast`, `custom`, `sat`, `satcustom`, `table`, `phone` and `cores2`. Usage: `node qa/scripts/drill1-tester-explore.cjs http://localhost:4173/ <phase…>`. It needs `/tmp/drill1-settings.json`, which `npx vite-node qa/scripts/drill1-tester-settings.mts > /tmp/drill1-settings.json` creates.
- `drill1-tester-stale.cjs` and `drill1-tester-stale2.cjs`: stale-hand probes around a level change.
- `drill1-tester-probe.mts`: which stages each level draws, and how many candidates `policyAllows` keeps, per event / table size.
- `drill1-tester-herorange.mts`: the share of drilled hands outside the hero range (T-1).
- `drill1-tester-seat.cjs`: a dump of the seat text.
