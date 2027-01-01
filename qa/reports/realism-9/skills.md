# Realism 9: shorter waits (R-3c), price of the last call (R-3b, first part), B-117
- Ran: `realism-checker` (21 hands by hand, then 8 more after the fixes: `verify.md`), `poker-critic`, `reviewer`, `/code-review` (nothing left), `/security-review` (no findings).
- Fixed: guessed ranges graded as solved near the money; rivals who never bluffed the river into several; prices against two rivals; bluff-catchers between the chip and the ICM price;
  fold called best where a raise is better; "correct" beside a loss; the grid stack against an all-in; the note on ungraded turns; the line that says what he chose while the flop is solved.
- Skipped: `player` (the realism-checker played the same screen by hand, before and after the fixes), `ux-critic` (no new layout: one text line in the review and changed notes),
  `performance-engineer` (waits measured with `run-table.cjs`, TRAINER.md §7.1), `tester` (suites, build and smoke run by the orchestrator), `/simplify` (the cleanups were done while fixing).
- Left: R-3b rest in docs/BACKLOG.md.
