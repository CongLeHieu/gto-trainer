# Cold calls, squeezes, measured called pots (B-47, B-49, R-2): checks

- Round 1 (grid 72c0d168d8): `poker-critic.md`, `realism-checker.md`, `ux-critic.md`. Fixed before release:
  - P-1, P-2, R-1: AA–QQ, AK raised small over an open, or an open and a call, always "ổn"; facing a 3-bet, 4-bet, call and (to 40bb) all-in equal; 3-bettors under 4 % of hands not dealt. `tests/b47-grades.test.ts` runs over every dealt node of the shipped grid.
  - P-3, R-2: three-way pots valued halfway between the heads-up value and the equity. P-4, P-6, P-8: five more deep scenarios measured (120 solves), the luck of the flop sample taken out, neighbouring hands tied together. P-5: a called pot under ICM keeps some risk of going broke at every depth. P-7: from 40bb an all-in is not named best while a smaller play that beats folding is within 0.5bb.
  - R-3 / D-1 (note), R-4 (own raise size in the import), R-5, R-6; D-2 to D-6, D-7 (text), D-8 (group name), D-9 to D-15.
- Left: D-6 second part (a compact situation picker on phones), D-16.
- `/code-review --fix`, `/simplify` (4 agents) and `/security-review` (no findings) on the branch before round 1; the changes after it are reviewed in round 2.
