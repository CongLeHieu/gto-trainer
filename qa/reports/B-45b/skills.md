# B-45b: checks and agents of this round

Agents run: tester, poker-critic, reviewer, performance-engineer, ux-critic (UI and poker logic both changed). None skipped.
The `fixer` step was done by the orchestrator, and the verify pass by the orchestrator too (tests, smoke, `qa/scripts/b45b.cjs`,
a check that the clock, the verdict and the Study result are on screen at 1280x640 and 390x844), not by a second tester run.

- `/code-review --fix`: 3 findings, fixed (ICM fingerprint, config migration, duplicate history row).
- `/security-review`: no finding (RLS, grants, trim trigger, untrusted rows; static reading).
- `/simplify`: 4 agents. Applied: shared `recentSessions` / `worstMistakes` / `POSITION_ORDER`, one `insertDecision`,
  `levelModes(null, ...)`, `PURE_LINE`, optional `ev_loss_icm` (adapter layer removed), Study focus tied to the opened spot.

Fixed from QA: P-1 (Cấp 1 deals the premium 3-bets), P-2 (no pots opened by the SB at Cấp 1, no-limp note), P-3 / D-3 (timeout
copy), P-4 (kinds by weight), P-5 (split hands with an EV gap), D-1, D-2, D-4 to D-10, R-1, R-2, F-1, F-2, T-1 (preflop only).

Deferred (B-45c): one persistence factory and shared history table for both drills (T-1 for push/fold comes with it), one
request token instead of `gen` + `turn`, level rules object per drill, reuse of the prepared ICM hand on a level change,
preload of Study, T-2 (timing in tb-tester.cjs). No action: F-3, F-4.

Screenshots and the agents' one-off probe scripts named in the reports are not committed.
