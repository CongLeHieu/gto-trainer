# RD-3: redesign step 3 (a new visitor gets a hand at once)

- Agents run: `ux-critic` (1 high, 6 medium, 4 low), `realism-checker` (2 major, 2 minor; all five hands, both answers).
- Skipped agents, each with its reason: `poker-critic` (no solver or grading change; `tests/rd3-welcome.test.ts` solves the five hands again, and
  the realism agent compared chipEV with ICM); `tester` (checks and `smoke.cjs` run by the orchestrator); `reviewer` (covered by `/code-review`);
  `performance-engineer` (the page solves nothing); `player` (the UX agent played the page as a new visitor); `fixer` (fixes by the orchestrator).
- No second agent pass after the fixes: the orchestrator looked at screenshots at 360, 390 and 1280 px.
- Fixed: D-1 ("Luyện tiếp" deals a level 1 hand at once), D-2 (the situation line gives way to the verdict; 360x640 still scrolls once, to the
  next button), D-4 ("Năm tay bài"), D-6 (focus on the new situation, on the page after "Bỏ qua"), D-8 (a wrong petal is cracked), D-9, D-10 (one
  word, "all-in"), D-11 (more room above), R-1 (who is still behind), R-2 / D-5 (150 places paid; what the call needs in chips and with ICM),
  R-3 (K7o only against a wide shover), R-4 (the solution knows all-in and fold only).
- Left: D-3 (at 360x640 the note under the buttons starts below the bar), D-7 (200 % text in the shared oval, step 5), a way back to the five hands.
- `/code-review` (low, --fix): three findings, fixed: signing in ends the start page for good, focus of the result heading, a slow chunk no
  longer pulls the player out of another view.
- `/simplify` and `/security-review`: one pass each by the orchestrator, without the skills' sub-agents. Nothing to change; the stored state is
  parsed and bounded (`parseWelcome`), no HTML injection, no network call.
- The five hands are not in the drill history, the level or the plan.
