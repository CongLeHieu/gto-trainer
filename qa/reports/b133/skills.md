# B-133: shorter waits in the preflop drill with ICM (2027-01-01)
- realism-checker: 184 hands by hand, four minor findings, all fixed: opens come first among the extra questions, no decision twice in a row, the wait script uses "Tự chọn", tests/b133-more.test.ts.
- `/code-review`: on the diff. `/simplify`, `/security-review`: read by the orchestrator (no new input, storage or request; the WebAssembly is built from crates/pairsum and checked by CI).
- Skipped: poker-critic (same numbers bit for bit, tests/b133-simd.test.ts), ux-critic (no screen changed), performance-engineer and tester (bench, tests and browser script run by the orchestrator and CI).
