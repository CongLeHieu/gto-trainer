# Realism 1, round 1 (tournament run): checks

- Agents: poker-critic ×2 and player (first pass), poker-critic and player (cross-check), player in the realism-checker role (verify-run.md). R-1 … R-10 of verify-run.md are fixed.
- `/code-review --fix`: 8 findings around stacks below 1bb, a missed check for the BB, the bench callers; all fixed, except that the ITM preset of the settings stays as it was (a preset below the table size breaks ICM with equal stacks) and now carries a note; the ITM drill itself is in the money.
- Skipped agents: performance-engineer (no solver change; one more evaluation per showdown), ux-critic (the UI has its own thread at the same time).
- Still open, next rounds: drills (pot and price, near ties, cold calls), Đấu bot (own sizes, street by street), the preflop model (calls outside the BB, value of BB calls), small raises and side-pot betting in the tournament run.
