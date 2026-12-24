# B-45 tester report: preflop drill 15–60bb

Worktree `/home/user/gto-trainer`, branch `claude/project-thread-w8xa9z` (not switched). Build in `dist/` served at http://localhost:4173 (not rebuilt).

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` (with the new test file) | pass |
| `npm test` (before the new file) | pass: 108 files, 1686 tests |
| new `tests/b45-drill-preflop-edge.test.ts` | pass: 16 tests, about 1 s |
| `node qa/scripts/smoke.cjs` | pass: 167/167, no pageerror or console errors |
| Each node kind alone, all 7 stacks, 5 hands each (8 kinds) | pass |
| Keys F/C/R/A (upper and lower case), 1–4, Space, Enter, Next button | pass |
| Ignored keys: `9`, Ctrl+F, `x`, letters of actions the node lacks, a second key after answering | pass |
| Space before answering: no new hand, no page scroll | pass |
| Focused checkbox: Space toggles it natively; letters still answer | pass |
| Keys are blocked while the settings dialog is open | pass |
| Config: no kinds or no stacks gives an error and disables Start; the running hand stays playable | pass |
| Config change → "Áp dụng & chia lại" with a warning → only vs4betJam 40bb is dealt → persists after reload | pass |
| Stored config edge cases (bad JSON, `kinds: []`, an unknown stack, string stacks) → defaults | pass |
| Settings change (8-max → 6-max) → Apply → 6 seats | pass |
| ICM bubble and early on the grid family (25/40bb) | pass (about 4–6 s for 3 hands) |
| Off-grid settings (open 3bb, BB ante 1.5 at 6-max, open 2.3bb + ICM): off-grid notice shown, hands solved in about 1 s | pass (but see T-1) |
| Grid families thought to be off-grid (9-max classic ante, HU, no ante, 6-max open 2.5): correctly on the grid | pass |
| Phone width 360px: no horizontal overflow before or after answering, buttons 36px tall | pass (screenshot `qa/reports/B-45/tester-phone.png`) |
| Tab switch mid-hand (Ranges and back): same hand; F/R/Space pressed on Ranges did not answer | pass |
| View switch push/fold ↔ preflop: answer kept; Space on the push/fold view did not deal a preflop hand | pass |
| Leaving to Equity while the next hand loads, then coming back: hand shows | pass |
| Double "Chia lại", then "Phiên mới" resets the session | pass |
| pageerror or console errors in all of my runs | none |

## Findings

### T-1 (minor): wrong ICM fallback message with off-grid settings
- **Repro:** run `node qa/scripts/b45-tester-icmoff.cjs`. By hand, the steps are:
  1. Set the open size to 2.3bb in Thiết lập giải (8-max, BB ante 1, stage Bubble).
  2. In Trainer → Preflop 15–60bb → Cấu hình, choose ICM, only RFI, stack 25.
  3. Click Bắt đầu drill.
- **Actual:** the hand is `BTN open (RFI) — 25bb — chipEV · 8-max · giải trực tiếp` with the note "ICM chỉ có ở các mức stack tính sẵn — chọn 15, 20, 25, 30, 40, 50 hoặc 60bb. Tay này chấm theo chipEV." The stack is already 25bb, one of the listed stacks. The real cause is that the tournament settings (open 2.3bb) are not on the grid family. The user cannot act on this message. Before Start, nothing says ICM will not apply: the config summary still says "ICM", and every hand falls back to chipEV.
- **Expected:** a message that names the actual cause (settings off the precomputed grid: open size / ante / table). Ideally also a notice before starting when ICM is chosen with off-grid settings.
- **Suspected location:** `src/components/PreflopDrill.tsx:79` passes `onPreflopGridFamily(game)` as `gridStack` to `icmOffText`. The text for `gridStack=false` (`src/lib/preflopStudy.ts:619`) assumes the stack is the problem, which is true in Preflop Study but never true in the drill, because drill stacks are always grid stacks.

### T-2 (minor, only reachable by editing localStorage): config select shows a different value from the one used
- **Repro:** set `gto.pfDrillConfig = {"kinds":["rfi"],"stacks":[25],"model":"chipEV","hardShare":0.3}` and open the drill.
- **Actual:** `parsePfdConfig` accepts 0.3, so the drill deals with 30% hard hands. The "Chia tay" select has no 0.3 option and shows "Tự nhiên" (value 0).
- **Expected:** the shown value matches the one used. Either snap to a `HARD_CHOICES` value when parsing, or show the stored value.
- **Location:** `src/lib/drillPreflop.ts:62` (the parse accepts any value in [0, 1]); `src/components/PreflopDrill.tsx` `HARD_CHOICES` and the select.

### Observations (not defects)
- **ICM at the "early" stage:** ICM is applied (1000/1000 players left), with no fallback to chipEV. This is the same behaviour as Preflop Study.
- **Rapid redeals with off-grid settings:** solves are not aborted (by design, see the file header), so they queue up. One click shows a hand in 1.0–2.0 s; 6 rapid "Chia lại" clicks show one in 3.6 s (9-max, open 3bb, 60bb). Acceptable. Script: `qa/scripts/b45-tester-redeal.cjs`.
- **`scorePreflop` with a non-integer `chosen` (e.g. 0.5):** passes the range guard, and the result would be NaN. It cannot be reached from the UI (indices are always integers), so there is no test for it.

## New tests
`tests/b45-drill-preflop-edge.test.ts` (16 tests, all passing):
- **Nodes for n = 2..9:** counts (RFI n−1; facing kinds n(n−1)/2), opener < responder, the BB never opens, hero = opener or responder by kind, no duplicates. In HU, every facing node is SB vs BB.
- **`candidateNodes`:** exactly the enabled nodes of the drawn opener, the draw first, each node once.
- **`drawNode`:** the kind is uniform among enabled kinds, not weighted by how many nodes a kind has (9-max, rfi vs vs3bet ≈ 50%).
- **`seatStates` for every node, n = 2..9:** one hero; seats before the opener fold; the villain seat is raise or shove; only RFI / vsRaise / vsJam have waiting seats, and only behind the hero; no NaN or undefined.
- **`pfdPrompt` for every node:** names the hero's position, ends with "?", starts with a capital, no NaN or undefined.
- **`pfdNotes`:** the SB no-limp note appears exactly at the SB RFI for n ≥ 3; the no-flat note appears exactly for a non-BB 3-bettor after a raise.
- **`parsePfdConfig`:** canonical order and dedupe; bad `model` and `hardShare` values (NaN, negative, >1, string, null, Infinity) fall back to defaults; non-array fields mean "all"; arrays with nothing usable give null. **`pfdConfigErrors`:** NaN share and unknown kind are errors; each grid stack alone is valid.
- **`dealPreflop` on a synthetic report:** with no hard classes and share 1 it falls back to natural weights, never marks a deal hard, and never deals below `PREFLOP_REACH_EPS`. Share 0 never marks hard. A first decision (reach null) deals by combo weight (pair, suited and offsuit shares).
- **`scorePreflop`:** loss and stake arithmetic; index −1 or out of range throws; a NaN EV throws.
- **Sweep of shipped grid files** (HU 15/60, ring 15/25/60, 6-max classic ante open 2.5 at 40bb), every opener and every usable node: ≥ 2 actions, unique keyboard keys, no NaN or undefined in prompt, seats or labels, hard classes reached, deals reached, best action loses 0, 0 ≤ loss ≤ stake. All 8 node kinds are drillable somewhere in the sweep.

## Scripts (qa/scripts)
- `b45-tester-drill.cjs [baseUrl] [section…]`: browser checks of the drill. Sections: `kinds`, `keys`, `config`, `icm`, `offgrid`, `phone`, `switching`, `settings`.
- `b45-tester-icmoff.cjs`: reproduces T-1.
- `b45-tester-redeal.cjs`: rapid-redeal latency.

Note: in the `icm` section, two cases print FAIL because my own expectations were wrong, not because of app bugs. The "early" case assumed ICM would be off, but the app (like Preflop Study) applies it. The "final table" case stored an invalid stage id (`final`), so the settings fell back to the defaults. Both have been checked and are not defects.
