# P4-1 verify pass: tester

Worktree `/home/user/gto-trainer`, branch `claude/project-thread-9m4efc` at 60f5782. Nothing in `src/` was changed and nothing was committed. Two new one-off scripts are in `qa/scripts/` (listed below). Preview and dev servers ran on port 4173 and are stopped.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass |
| `npm test` | pass (107 files, 1678 tests) |
| `npm run build` | pass (index.js 196.21 KB / 66.36 KB gz) |
| `(cd crates/postflop && cargo test --release)` | pass (19 passed, 2 ignored; includes the orchestrator's `solver_buffers_are_allocated_by_the_first_run`) |
| Committed `solver.wasm` == fresh build (`CARGO_TARGET_DIR=/tmp/pf-fresh`, `--locked`) | pass (`cmp` identical, sha256 3f47433a…cfd3, 78,770 B) |
| `sh scripts/build-wasm.sh` leaves the file unchanged | pass (`git diff` empty) |
| simd128 flag applies | pass: the same build with the wasm32 rustflags overridden to `[]` gives a different 77,392 B file. `.cargo/config.toml` is in the crate dir. `build-wasm.sh` `cd`s there first. CI runs `sh scripts/build-wasm.sh` + `git diff --exit-code` and sets no `RUSTFLAGS` env that would override it |
| `node qa/scripts/smoke.cjs` (preview) | pass 163/163 |
| `node qa/scripts/postflop-smoke.cjs` (preview) | pass (turn: 100 it · 1.8 s · 0.29 % pot; river: 175 it · 34 ms · 0.09 % pot) |
| `node qa/scripts/p4-1-tester-probe.cjs` (preview) | pass (all lines) |
| T-1 Result state across re-solves | pass: probe "re-solve while river open…". No error, and the path resets to Gốc |
| T-2 stack 0 not labelled all-in | pass: IP check reads "hết chip, chia nốt river". A called turn all-in reads "all-in, chia nốt river" |
| T-3 abort, then unopened rivers | pass: those rivers are disabled (47 of 48), the stale note shows, and the already-opened river still opens |
| T-4 "-0.00%" | pass: stack 0 shows "0.00% pot" |
| R-1 stale token after abort | pass: unit test `tests/postflop-worker.test.ts:45`. In the browser, after abort → re-solve, a new river loads with no "không còn trong bộ nhớ" error, and the same happens after a second abort/re-solve cycle (worker restarted twice) |
| R-3 failed re-solve keeps the old rivers | pass: unit test `tests/postflop-worker.test.ts:63`. Probe: after an empty-range error, a river of the old solve opens |
| River bet labels are street-relative | pass (see below) |
| River picker under `npm run dev` (StrictMode) | pass: an unloaded river opens, focus lands on the H3, and there are no console errors |

No failures found. No new T-n.

## Street-relative river labels (preview + dev)
Line: `Mẫu turn`, OOP Check, IP "Bet 50% pot · 6 bb", OOP "Call 6 bb". Then:
- Picker: "Chọn lá river · pot 24 bb · còn 24 bb (SPR 1)".
- River root: "Bet 33% pot · 7.92 bb" (33 % of 24) and "All-in 24 bb" (the remaining stack, not 30).
- Facing the river bet: "Fold · kết thúc / Call 7.92 bb · kết thúc / All-in 24 bb".
- Breadcrumb "› OOP Bet 33% pot · 7.92 bb".
- Grid aria-labels, e.g. "A4s: Check 74%, Bet 33% pot · 7.92 bb 19%, All-in 24 bb 7%".
- The turn labels are unchanged ("All-in 30 bb").

## Observations (not defects)
- Terminal actions (Fold, or a Call that ends the hand) are rendered as `<span class="pfl-act">`, not buttons. Scripts that collect `button.pfl-act` will miss them.
- The sample river after turn check/bet/call (River A♣): OOP checks 100 %. This is a sample-content matter for poker-critic, not a tester finding.

## New scripts (qa/scripts, no new unit tests this pass)
- `/home/user/gto-trainer/qa/scripts/p4-1-verify-probe.cjs` (preview): street-relative river bet, call, all-in and breadcrumb amounts; abort → re-solve → river loads with the new token, run twice.
- `/home/user/gto-trainer/qa/scripts/p4-1-verify-dev.cjs` (run against `npx vite --port 4173`): under StrictMode an unloaded river opens and focus moves to the H3; river grid aria-labels are street-relative; after an abort an opened river still opens and the others are disabled.

The fixer's new unit tests (`tests/p4-1-fixer.test.ts`, `tests/postflop-worker.test.ts`) already cover R-1, R-3, T-2, T-4 and P-1 at the lib level, so I added no new vitest files.
