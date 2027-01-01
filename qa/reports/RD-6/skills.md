# RD-6: redesign step 6 (Tra cứu and Soi hand)

- Agent run: `ux-critic` (2 high, 6 medium, 2 low; 360x640, 390x844, 1280x800). Its screenshots are not kept in the repository.
- Skipped agents, each with its reason: `poker-critic` and `realism-checker` (no solver, grade or option changed; the three sample hands
  are checked by `tests/rd6-sample.test.ts` for parsing and chips, and scored by the existing push/fold solver); `tester` (checks and
  `smoke.cjs` run by the orchestrator); `reviewer` (orchestrator's pass over the diff); `performance-engineer` (one solve of about half a
  second on the first visit of Bảng push/fold); `player`; `fixer`.
- No second agent pass after the fixes: the orchestrator looked at screenshots at 360, 390 and 1280 px.
- Fixed: D-1 (ICM / bounty not counted is said outside the fold, with a button), D-2 (bottom bar; not checked on a real phone), D-3 in part (390 px:
  grid from 913 to about 670 px on a first visit, and about 540 once the intro is closed), D-4, D-5 (words; one fold for the rarer lines; "Stack khác" stays in
  the fold), D-6, D-7, D-8 in part (a sentence with the equity the dearest all-in needs), D-10 in part (40 px fold line).
- Left: D-9 and the rest of D-8 and D-10 as B-142.
- `/code-review`, `/simplify` and `/security-review`: done as one pass of the orchestrator over the diff, not as separate skill runs. Security: the
  sample text is a constant, no new storage or network call.
