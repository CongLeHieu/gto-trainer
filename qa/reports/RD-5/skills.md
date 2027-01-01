# RD-5: redesign step 5 (oval table on every practice screen)

- Agents run: `realism-checker` (3 major, 5 minor or wording) and `ux-critic` (2 high, 5 medium, 5 low).
- Skipped agents, each with its reason: `poker-critic` (no solver, range or grade changes; the numbers on the table were checked by
  `realism-checker`); `tester` (checks and `smoke.cjs` run by the orchestrator); `reviewer` (covered by the orchestrator's pass over the diff);
  `performance-engineer` (no solver, no new loading); `player` (same exercises); `fixer` (fixed by the orchestrator).
- No second agent pass after the fixes: the orchestrator looked at screenshots at 360x640, 390x844 and 1280x800 (preflop drill, Đấu bot,
  Chơi cả giải with streets and near the bubble).
- Fixed: R-1 (seats show the chips behind, also in the push/fold drill and the welcome hands), R-2 / D-9, R-3, R-4 / D-3, R-5, R-6, R-7 (not under
  480px of room, where there is no place beside the board), R-8, D-1 (nothing sticks over the table, log below the buttons), D-2, D-4, D-5, D-8 (next
  button, all-in key), D-10, D-12.
- D-6: plate and text both give every chip; the text adds what the player can win.
- D-11: only the smaller text at 330px and less.
- Left: D-7 (150 % text) as B-141.
- `/code-review`, `/simplify` and `/security-review`: done as one pass of the orchestrator over the diff, not as separate skill runs. Found and
  fixed: push/fold run-out showed the final stacks before the board was out; one shared `useTableInSight` for both played tables. Security:
  no new input, storage, HTML or network call.
