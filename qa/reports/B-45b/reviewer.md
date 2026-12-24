# B-45b — reviewer

Scope: `git diff origin/main...HEAD` at c6dc990. No critical or major findings. Suites not rerun (as instructed).
Probes: `qa/scripts/b45b-reviewer.mts`, `qa/scripts/b45b-reviewer-run.mts` (stub worker, 300 ms per request).

## R-1 (minor, CONFIRMED) The running session is not reset on a user switch
`src/components/preflopDrillRun.ts` `loadUser` reloads level and history but keeps `session` / `sessionId`.
- Scenario: A answers 20 hands signed in, signs out, someone else plays 3 hands. "Phiên này" still lists A's hands. The
  signed-out history row for that session says 3 hands, but its "Báo cáo" opens 23 (`PreflopDrill.tsx` uses `st.session`
  when the id is the current session's). If B signs in instead, B's rows are saved under A's `session_id`.
- Probe: 1 answer as A, sign-out, 1 answer: same session id, history 1 row, report 2 rows.
- No server-side leak (RLS holds); it is one browser page. The push/fold drill also keeps its session on a switch.
- Fix: on a real change of a non-null `levelUser`, call `newSession()` and clear `report`, `saveErr`; regression test.

## R-2 (minor, CONFIRMED) Superseded level changes still send their requests
`src/components/preflopDrillRun.ts`, the `levelStore.subscribe` block: each level change calls `queue(a)` without a new
generation, so the older `prepare` stays "current", and requests run one at a time.
- Scenario: ICM off the grid (seconds per solve), a hand on screen, keyboard arrows on "Độ khó" from Cấp 1 to Cấp 4:
  three prepares are queued; the next hand waits for the Cấp 2 and Cấp 3 solves first.
- Probe: 1→2→3→4 then next: 4 requests, 1162 ms at 300 ms each. Some of the count can be redraws of unusable nodes.
- Fix: a prepare token besides `gen`, checked in `request` and in the `prepare` loop, bumped by every `queue`.

## Checked, no finding
- `preflop_decisions`, by reading: own-row policy with `with check`, no update grant, anon revoked, idempotent
  constraints / trigger, trim runs under the caller's RLS. I did not run `schema-rls-check.sh` myself.
- Record validation: all 3,916 drillable (table, stack, node) units round-trip record → read → replay with the same node.
  Malformed `level` / `rng` / `tb` / `ms` / `created_at` pass the validator; the report computed without throwing.
- By reading: replay / pending generations, history merge by id, Study link, clock / toggles / level UI refactor
  (push/fold behaviour kept; its mode toggles are now also stored on the device).
