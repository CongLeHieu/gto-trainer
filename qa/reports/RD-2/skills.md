# RD-2: redesign step 2 (oval table, verdict in place of the buttons; push/fold drill)

- Agents run: `ux-critic` (1 critical, 4 major, 7 minor), `realism-checker` (3 major, 3 minor, no wrong rule; 39 hands on the real screens).
- Skipped agents, each with its reason: `tester` (type checks, full suite, build and `smoke.cjs` run by the orchestrator); `poker-critic`
  (grades and solver untouched; the realism check covered pots, prices and options); `performance-engineer` (no solver change);
  `player` (same drill, no new feature); `fixer` (fixes made by the orchestrator); `reviewer` (covered by `/code-review`).
- No second agent pass after the fixes: the orchestrator looked at screenshots at 320, 390 and 1280 px, 8 and 9 seats, with and without PKO.
- Fixed: R-1 (every chip in the middle, the winnable part in the price line), R-2 / D-2 (the shover shows "all-in", chips once), R-3 / D-1
  (seats of at most three lines, seat number only at the player's own seat, taller phone plate), R-4 (the call says its price and all-in),
  R-6 ("Pot, có ante"), D-3 (buttons scrolled into view on small screens), D-4 (buttons and verdict take the same room), D-5 (live region
  always mounted), D-6, D-7, D-8 ("bounty (KO)" in the stage line), D-9, D-10, D-12 (title hidden while a hand is played).
- Left: R-5 is B-140 in the backlog; D-11 (text-only zoom at 150 %) until the table gets to the other screens (step 5).
- `/code-review` (low, --fix): two findings, fixed: "(all-in)" on the call now counts the blind and ante already posted; one old test expectation.
- `/simplify` (four review agents): fixed: one price object for the table and the buttons, seat state as facts instead of a CSS class,
  `buttonPos` shared by three tables, double CSS rules. Left for step 5, when the other tables move to the oval: slots for a board and shown
  cards, number formats, a shared component for buttons / verdict, one dealer chip.
- `/security-review`: read by the orchestrator, without the skill's sub-agent. No input handling, network call, HTML injection or storage in
  the diff. No finding.
