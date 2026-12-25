# P4-2 verify: tester report

Code under test: 4c9c1c4. No failure; nothing had to be rerun.

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass |
| `npm test` | pass, 1911 tests in 125 files (112 s) |
| `npm run build` | pass |
| `cargo test --release` | pass, 25 passed, 3 benchmarks ignored (includes `deep_flop_keeps_converging`, R-1) |
| `sh scripts/build-wasm.sh` | pass, `solver.wasm` unchanged in `git status` |
| `postflop-smoke.cjs` | pass: turn 0.21 %, river 0.08 %, flop 0.36 % pot |
| `smoke.cjs` | pass, 192/192, no page or console errors |

`build-wasm.sh` found cargo's output up to date and compiled nothing, so I also compiled from scratch into an empty target
directory: same sha256 as the committed file (`cfabe260…`).

## Findings rechecked in the browser (17/17 assertions pass, no page or console errors)
| Finding | Result |
|---|---|
| T-1 | fixed: `abc` in the hidden later field no longer blocks a river solve; it is still refused on a turn board |
| T-2 | fixed: blank, spaces and `-1` give "Stack không hợp lệ", no solve |
| T-3 | fixed: `Ks8s5d` shows "Turn, river", `Ks8s5d7c` shows "River", `Ks8s5d7c2h` hides the fields |
| T-4 | fixed: `-0.4`, `1.6`, `5` and blank give "Số lần raise: 0–4", no solve |
| Double click on Giải | fixed: turn and river samples solve to the end; a single click on Dừng still stops a flop solve |

## Not covered
- The other agents' findings (R, P, D, performance) were not rechecked one by one, only through the suites above.
- Held Enter on Giải, phones, the full-width flop sample solved to its end, and the `bench/` budgets.

## Files
No source or test change. The one-off browser script and logs are in `/tmp` (`v-probe.cjs`, `v-*.log`), not in the repo.
The preview server on port 4173 was stopped.
