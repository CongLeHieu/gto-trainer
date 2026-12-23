# P4-1 fixer report

Worktree `/home/user/gto-trainer`, branch `claude/project-thread-9m4efc` (base 36cc372). Nothing is committed. `solver.wasm` has been rebuilt with the pinned 1.97.0 toolchain. A build into a fresh target dir is byte-identical (`cmp`).

## Findings

| ID | Status | Files changed | Test |
|---|---|---|---|
| reviewer R-1 (tokens restart per worker; stale `sol` written back) | fixed | `postflopClient.ts` (client-side token counter sent with the solve), `postflopWorker.ts` (uses `req.token`), `PostflopLab.tsx` (`enterRiver` uses a functional `setSol` guarded by token and a functional `setPath` guarded by the origin node, and does nothing after unmount; unloaded rivers are disabled while a solve runs) | `tests/postflop-worker.test.ts`: a stale token is refused after a worker restart, the right token is served |
| reviewer R-2 (no node cap; 70 MiB export) | fixed | `crates/postflop/src/game.rs`: `MAX_NODES = 200_000` checked in `push`, reported as `TreeTooLarge`; misleading memory comment rewritten. `lib.rs`: `export` uses `Vec::with_capacity` with the exact length | cargo `node_cap_refuses_huge_narrow_trees`: the reviewer's AA-vs-QQ config is refused; the wide perf spots stay under MAX_NODES/4 (12k / 17k nodes); export capacity == len. `tests/p4-1-fixer.test.ts`: the same config through the wasm shows "Cây quá lớn" |
| perf F-2 (trees that cannot converge in 60 s) | fixed (warning) | new FFI `pf_buffer_len`, `PostflopSolve.entries()`. The worker sends the entries in the first progress message, before solving starts. The lab warns above 2M entries with an ETA (entries × 30 ns × 150 it) and the deadline. `workerClient` progress accepts an optional 3rd value | worker test (first progress carries entries > 0); fixer test (`entries() > 0`) |
| reviewer R-3 / tester T-3 (old solve freed before the new one is created; silent failure after an abort) | fixed | `postflopWorker.ts`: `create` runs first, the previous solve is disposed only after it succeeds. `PostflopLab.tsx`: on abort the shown solution is marked `stale`, a note says unopened rivers need "Giải lại", and those river buttons are disabled (opened rivers still work) | `tests/postflop-worker.test.ts`: a refused config keeps the previous solve's streets loadable. Probe `p4-1-tester-probe.cjs` now asserts both cases |
| reviewer R-4 / tester T-1 (Result keeps state across solves) | fixed | `PostflopLab.tsx`: `<Result key={sol.token}>` | browser probe: re-solve while a river is open, then pick a river mid-solve: no error, new result at Gốc |
| tester T-2 (stack 0 labelled all-in) | fixed | `src/lib/postflop/labels.ts` `endNote`: a call into a showdown-only chance node is "all-in, chia nốt river", a check is "hết chip, chia nốt river" | fixer test (stack 0 and called all-in); probe |
| tester T-4 ("-0.00%") | fixed | `labels.ts` `fmtExploitability` clamps at 0 | fixer test |
| poker-critic P-1 (river amounts counted from the turn) | fixed | `postflop.ts` `streetStart(sol, path)` (x of the last chance node on the path); `labels.ts` `actionLabel(…, base)`: Bet / Raise lên / All-in counted from the street start, in buttons, grid aria-labels, the detail line and breadcrumbs | fixer test: after turn bet 6 + call, river "Bet 50% pot · 12 bb", "All-in 24 bb", "Call 12 bb"; turn labels unchanged |
| poker-critic P-5 (stack / SPR) | fixed | `labels.ts` `potLabel`: "pot X bb · còn Y bb (SPR z)" in picker and node headers (SPR only when no bet is pending); `stack` added to `SolveResponse` | fixer test |
| poker-critic P-2 (sample: OOP checks 100 %, one-colour grid) | fixed | `PostflopLab.tsx` `PRESETS`. BB has flatted Kx (KQo, KJo, KQs, KJs, KTs, K9s, K7s-K3s), 8x, 5x, pairs and draws. BTN has value, draws and air (QJs, QTs, JTs, J9s, T9s, A4s-A2s, AQo). The turn is 7♣ (Ks8h5d7c), OOP bets 33 %. OOP root: check 90 % / lead 10 %. 100 it, 0.29 % pot, ~1.7-1.9 s in Node. The copy states the line and depth (~35 bb, BTN opens 2.2, BB calls, ante 1; flop K85 check / c-bet 3 bb / call; turn pot 12, 30 behind). On a 2♣ brick the same ranges still checked 99 %, so the turn card was changed | fixer test (root mixed, converges, river preset continues the turn); `postflop-smoke.cjs` checks the root mixes |
| poker-critic P-4 (river sample not a continuation) | fixed | "Mẫu river" = turn check-check, river 2♠ (Ks8h5d7c2s), pot 12, stack 30. The copy says the ranges are kept from the turn for simplicity | fixer test |
| ux D-1 (flat picker) | fixed | `RiverPicker`: rank × suit matrix A→2, board cards as hidden slots; CSS gives 4 columns on phones and 4 suit rows × 13 ranks at ≥ 700 px | smoke: 52 slots |
| ux D-2 (hidden river change) | fixed | the current crumb is plain text with `aria-current="step"` (also "Gốc" at the root); a "Đổi lá river" button sits next to the board; the river card is set apart (margin + gold-leaf ring); rivers already opened are marked (`.pfl-seen`, "(đã xem)") | smoke |
| ux D-3 (focus lost) | fixed | node / picker `<h3 tabIndex={-1}>` is focused after every navigation (not on first mount); focus-visible style only | smoke checks `activeElement` is the H3 |
| ux D-4 (loading state far away) | fixed | the tapped card gets `aria-busy` + a gold outline pulse (0.15 s delay, off with reduced motion); the status "đang tải X…" sits in the heading; repeat taps are blocked in `enterRiver`, not by dimming all cards | manual (Playwright) |
| ux D-5 (36 px actions on phone) | fixed | `@media (max-width: 560px)`: `.pfl-act` min-height 44 px, full width, frequency right-aligned | measured 44 px at 390 px |
| ux D-6 (two "%") | fixed (cheap part) | bet label reads "Bet 50% pot · 6 bb" | fixer test |
| ux D-7 (wording) | deferred | "Gốc" / "all-in, chia nốt river" kept (the T-2 wording above was the needed change); copy polish for the next UI pass | - |
| ux D-8 (per-river info) | deferred | needs per-river EV from the solver (same work as P-3); added to POSTFLOP.md next steps. A one-line hint was added under the picker heading | - |
| ux D-9 (picker frames, Giải width) | deferred | brand polish, not requested | - |
| ux D-10 (stale CSS header / unused `.pfl-page`) | rejected (comment clarified) | `.pfl-page` is used by `src/postflop/LabPage.tsx`, which exists and is what the header named. The header now names both files | - |
| perf F-1 option 2 (simd128) | fixed | `crates/postflop/.cargo/config.toml` (wasm32 target rustflags). `scripts/build-wasm.sh` and CI (`sh scripts/build-wasm.sh` + `git diff --exit-code`) pick it up from the crate dir. Output is reproducible (fresh target dir `cmp` OK) and golden tests pass. Needs Safari 16.4+ | golden cargo / vitest tests |
| perf F-1 option 3 (skip terminals with zero opponent reach) | fixed | `solver.rs` `terminal` returns zeros when the opponent reach is all zero (exact up to the sign of zero) | `river_golden_output`, `tests/postflop*.test.ts` unchanged and green |
| perf F-4 (progress / deadline granularity) | fixed | `postflop.ts` `runSolve`: time slices of ≤ `sliceMs` (500 ms), the first a single iteration to measure speed, each clamped to the time left. Exploitability is still checked every `step`. `onSlice` posts progress after every slice. Results at a fixed iteration count are unchanged | fixer tests: sliced == unsliced exploitability; a 20 ms/it fake with step 500 and maxMs 300 stops < 450 ms with ≥ 3 slices |
| perf F-3 (lazy bundle budgets) | fixed (re-based) | `bench/budgets.json` `_doc_p41_fix`: LabPage.js 19.1 / 7.6, LabPage.css 2.75 / 1.1, postflopWorker.js 6.2 / 2.85, solver.wasm 89.8 / 35.9 (1.15x of 16.63/6.6, 2.37/0.96, 5.38/2.46, 78.06/31.2 KB). `turn.labDefault` now mirrors the new sample (`bench/postflop.bench.ts` LAB ranges / board): 1.71-1.92 s → 2,900 ms; memory 6.81 → 7.8 MB. index.js unchanged (193.2 KB) | - |
| perf F-1 options 1, 4, 5, 6 (multi-worker split, all-in runout precompute, single-sweep showdown, suit isomorphism) | deferred | structural work; POSTFLOP.md "Next steps" | - |
| perf F-5 (fresh instance after a huge solve) | deferred | the node cap bounds the worst case; POSTFLOP.md "Next steps" | - |
| poker-critic P-3 (river-root EV) | deferred | needs a per-street EV export; POSTFLOP.md "Next steps" | - |
| poker-critic P-6 (per-street sizes) | deferred | POSTFLOP.md "Next steps" | - |
| reviewer R-5 (chance-node allocations, duplicated chance logic) | deferred | perf measured allocations at 0-2 % (not a hot spot); POSTFLOP.md "Next steps" | - |
| reviewer R-6 (garbage regrets for blocked hands) | deferred (documented) | the invariant is documented at `Hands::strength` in `game.rs` | - |

## QA artefacts touched
- Removed `qa/scripts/p41-reviewer-worker.probe.ts` and `qa/scripts/p41-reviewer-vitest.config.ts`: they asserted the R-1 / R-3 bugs. Their scenarios now live in `tests/postflop-worker.test.ts` and assert the fixed behaviour.
- `qa/scripts/p4-1-tester-probe.cjs`:
  - The current crumb is no longer a button, so the "crumb before River" index moved.
  - The abort case now asserts disabled rivers and the stale note.
  - The failed re-solve case now asserts that the river opens.
  - All lines PASS.
- `qa/scripts/postflop-smoke.cjs`:
  - New checks: the turn root mixes, the current crumb has `aria-current`, "Đổi lá river" returns to a 52-slot picker, and focus lands on the heading.
- `tests/p4-1-tester.test.ts`: unchanged, passes.

## Final command results
- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: pass (107 files, 1678 tests, including the new `tests/p4-1-fixer.test.ts` (9) and `tests/postflop-worker.test.ts` (2))
- `npm run build`: pass
- `(cd crates/postflop && cargo test --release)`: 18 passed, 2 ignored
- `npm run build:wasm`, then a fresh-target rebuild and `cmp`: identical (reproducible)
- `npx vite preview --port 4173` (stopped afterwards):
  - `node qa/scripts/postflop-smoke.cjs`: OK. Turn: 100 it, 1.8 s, 0.29 % pot. River: 175 it, 33 ms, 0.09 % pot.
  - `node qa/scripts/smoke.cjs`: 163/163
  - `p4-1-tester-probe.cjs`: all PASS
