# RD-4: redesign step 4 (page "Hôm nay")

- Agent run: `ux-critic` (2 major, 5 medium, 3 low; new, in progress, drills done, everything done, back from a drill; seeded history).
- Skipped agents, each with its reason: `realism-checker` and `poker-critic` (no hand is dealt or graded here, the leak and plan maths are
  unchanged, `stepMarks` only keeps the grades `stepDone` counted); `tester` (checks and `smoke.cjs` run by the orchestrator); `reviewer`
  (covered by `/code-review`); `performance-engineer` (no solver, no new loading); `player` (same plan, no new feature); `fixer`.
- No second agent pass after the fixes: the orchestrator looked at screenshots at 360, 390 and 1280 px. The load error was not seen on screen.
- Fixed: D-1 (a leak from few hands is said with "có thể"), D-2 (a line also when no leak is found, no promise), D-3 (the exercise is next to the
  button), D-4 (the other ways in moved below / beside the plan), D-5 (a load error leaves a way to practise), D-6 (finished plate has a light
  wash, the day's result), D-7 ("Hơi lệch" is a brown petal without a crack, read as "hơi lệch"), D-8 (empty petals in the input border
  colour), D-9 (one word, "tay"; ranges do not break).
- Left: D-10 (bottom bar labels at 200 % text), step 6.
- Also: the smoke check for cash copy no longer trips over the dealer button before a 100bb stack (false alarm on production, 1 of 217).
