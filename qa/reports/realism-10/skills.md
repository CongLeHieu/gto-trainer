# Realism round 10 — bots, real hands, postflop lookup, ICM after the flop (2026-12-31 / 2027-01-01)
- Agents: reviewer, poker-critic (code and content), realism-checker, player, ux-critic (played by hand on the build), then realism-checker again after the fixes (`verify.md`).
- Fixed: R-1..R-7, U-1..U-11, D-1..D-12 (08b0e0a) and N-1..N-6 of the second look. U-1, U-3 and U-5 in words or in part: B-130, B-131.
- `/code-review --fix`: ran on the branch. `/simplify`: done by hand on the diff by the orchestrator, not as four agents (one shared helper, `roundBb`). `/security-review`: diff read by the orchestrator: new tables `bot_decisions`, `hand_decisions` have RLS on the owner's rows, nothing for `anon`, explicit grants; no raw HTML, eval or new outside request. Nothing found.
- Skipped: tester (typechecks, full suite, build, smoke and browser scripts run by the orchestrator and CI); performance-engineer (bench of the solvers and bundle sizes run by the orchestrator; the browser timing part of `npm run bench` was not run).
- Flops: set `c2403b06bd39fa7d`, 710 files, solved on GitHub Actions (docs/BOTS.md).
- Over budget and left open: the ICM preflop drill solve (17.4 s against 8 s), B-133.
