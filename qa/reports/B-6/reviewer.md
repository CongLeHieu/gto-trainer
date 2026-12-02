# Reviewer: QA round B-6 (feat/B-6-tournament-drills)

Scope: `git diff origin/main...HEAD`, covering drill.ts, the worker `drill` request, DrillTab, db.ts, the `drill_decisions` part of schema.sql, and TrainerTab.
Scripts I added: `qa/scripts/b6-drill-gen.test.ts` and `qa/scripts/b6-drill-field.test.ts`. Run them with `npx vitest run <file> --dir qa/scripts`.
Schema/RLS check: I ran `qa/scripts/schema-rls-check.sh` against a scratch local PG16. The schema applies twice without errors. Each user sees only their own rows. Inserting with a forged `user_id` fails with insufficient_privilege. A bad `action` fails the CHECK. UPDATE is denied because no UPDATE grant exists, which is intended: the rows are append-only. anon has no access. The identity column needs no sequence grant. No security problem found.

## R-1 (major): drill config errors for small fields are not caught up front; the user gets a "solve error" and the retry can never work. CONFIRMED
- Files: `src/lib/drill.ts:93-103` (`drillConfigErrors`), `:183-186` (`generateSpot`), and `src/components/DrillTab.tsx:96-99`.
- What's wrong: `drillSettings` → `withStage` sets players left to `paid + 1` on the bubble. On small fields that number is smaller than the drill's table size, so `gameFromSettings` returns an error. `drillConfigErrors` does not check for this, so the start button stays enabled. `land()` then wraps the error as `Lỗi khi giải: … Bấm Thử lại để thử lại`, but the error is deterministic and "Thử lại" fails every time.
- Repro (`b6-drill-field.test.ts`): defaults with field 9 + bubble give "Số người còn lại (4) phải ≥ số người ở bàn (8)". Field 18 + bubble gives "(5) … (8)". With the SNG event type (`b6-drill-gen.test.ts`), the bubble stage fails at 6–9-max, and early/itm/finalTable fail at 9-max in ICM mode. That is 260 of 42 000 generated configs. An SNG / small-field user who opens the drill on the bubble therefore gets an error with the default config.
- Fix: in `drillSettings`, clamp `tableSize` to `playersLeft` (for example `min(c.tableSize, playersLeft)`, also used in `defaultDrillConfig`), or check it in `drillConfigErrors(c, settings)` so the button is disabled with a clear message. Also don't pass `generateSpot` validation errors through `workerErrorMessage`. Add a regression test for field 9/18 on the bubble.

## R-2 (major): the prefetched next spot and a replaced first-spot solve cannot be cancelled. "Huỷ" / "Chia lại" leave the worker busy for seconds. PLAUSIBLE (exact code trace, not run in a browser)
- Files: `src/components/DrillTab.tsx:80-86` (`prefetch` → `prepare(a, gen)` with no signal), `:105-116` (`start` replaces `ctl` without aborting the old one), `:128-133` (`cancel` aborts only `ctl`), and `:227` (the start button is not disabled while loading).
- Background: the worker computes synchronously, one request at a time (`workerClient.ts:20-23`). A drill solve takes 1.2 s (chipEV 8-max) to 5.8 s (ICM PKO 9-max) per the bench budgets, and `prepare` may retry up to `ATTEMPTS = 4` spots.
- Scenario a: the user answers fast and presses Space while the prefetch is still solving. `next()` lands `job.promise`, so `loading` is true and "Huỷ" appears. Clicking Huỷ aborts `ctl`, whose request already settled, so nothing is stopped. The UI says "Đã huỷ" while the worker keeps solving the orphan, plus its remaining attempts, because `prepare` never checks `g !== gen`. Clicking "Thử lại" then queues the new solve behind it.
- Scenario b: during a slow ICM first-spot solve, the user changes the config and clicks "Áp dụng & chia lại". The old request is never aborted, so the new spot waits for the old solve to finish. Aborting the new one later terminates the worker and re-posts the still-pending orphan request (`workerClient.ts:77`), so the orphan is solved again from scratch.
- Fix:
  - Give each generation one `AbortController`. Pass its signal to the prefetch as well, and abort the previous controller in `start()` and `cancel()`. A `nextJob` from an old generation should also be aborted.
  - In `prepare`, stop the attempt loop when `g !== gen`.
  - Optionally disable the start button while `loading`, or make it act as cancel-and-restart.

## R-3 (minor): `created_at` is set by the client, and history order and session grouping depend on the device clock. CONFIRMED
- Files: `src/lib/drill.ts:376` and `src/lib/db.ts:83-88`. The insert sends `created_at: new Date().toISOString()` from the client, and the column default `now()` is never used.
- Failure: a device with a wrong clock, or a crafted request, stores any timestamp. `loadDrillDecisions` orders by `created_at desc` with `limit 1000`, so a far-future row stays at the top forever and pushes real rows out of the window. Only the user's own data is affected, so this is not a security issue.
- Fix: leave `created_at` out of the insert (`const { created_at, ...row } = r`) and let the DB default fill it. Optionally add `check (created_at <= now() + interval '5 minutes')`.

## R-4 (minor): signed-in decisions can be lost silently, and a history-load race can drop decisions. PLAUSIBLE
- File: `src/components/DrillTab.tsx:185-190` and `:144-153`.
- (a) If the Supabase session expired, `saveDrillDecision` returns `false`. The decision is then neither saved nor reported to the user, and it is not added to the local history either. Fix: when the result is `false`, show `saveErr` or fall back to the local history.
- (b) If the user answers before `loadDrillDecisions()` resolves (right after sign-in or on mount), `setRows(rs => [record, ...rs])` runs first. The load result then replaces the rows and may not include that insert. Fix: merge the loaded rows with any rows added locally during the load, or reload after each save.

## Checked, no issues found
- `drill.ts`:
  - Grading thresholds, bubble tightening and the mixed-hand rule.
  - `scoreDecision`: loss/stake and ICM share → buy-ins.
  - `drawStacks` edge cases: 2.3–2.4 random gives 2.4; equal with no integer in range gives `minBb`.
  - `dealHand`: combo-weighted class pick; the uniform branch cannot pick the same card twice.
  - `historySummary`: session ordering by last decision.
  - `readRecord`: validates every field the aggregates read; malformed entries are dropped; a JSON error returns `[]`. The history is never uploaded, so the loose `spot` and `hand` validation is harmless, and React escapes all text.
  - `generateSpot` ran without errors on 6 000 configs with the default event type.
- Worker `drill`: uses the same `STUDY_SOLVE` and cache as Study. `pickDrillNode` computes reports lazily and returns null when no node qualifies, which the UI retries.
- DrillTab: the keyboard listener is registered once and reads a ref, so no stale closure. Text entry is excluded, and Space/Enter are skipped on focused controls. `e.repeat` is ignored. `act` guards on `answer` and `loading`. Results from older generations are dropped by `gen`.
- Schema: the setup is idempotent (`create … if not exists`, drop/create policy, the constraint loop). RLS limits access to the user's own rows through a `with check`. The grants are select/insert/delete, with no UPDATE by design. The CHECK bounds are consistent with what the client produces (hand length 2–3, ICM share 0..1, spot ≤ 4000 B). Unlimited inserts per user is the same as the existing `drill_results` table; this is a rate-limit concern, not a data-leak issue.
