# P4-2 tester report

Code under test: 8a5a9bb, existing `dist/`. Full suites were not rerun (told they pass on this code).

| Check | Result |
|---|---|
| `qa/scripts/postflop-smoke.cjs` | pass (turn 0.21 %, river 0.08 %, flop 0.47 % pot) |
| `qa/scripts/smoke.cjs` (every app tab) | pass, 190/190 |
| Paired / monotone / trips flops: checked-down EV = equity by `evaluator.ts` | pass |
| Suit symmetry vs symmetry broken by 1e-9 weights | pass at 160 iterations |
| Flop with no flop betting = 49 separate turn solves | pass within the two solves' exploitability |
| 1-combo ranges, blocked combos, identical ranges, ranges that never coexist | pass / refused with a clear message |
| Stack 0, 1e-6, 0.01, 0.5 | pass (blank stack: T-2) |
| Empty sizes on one street; blank later fields = first street | pass |
| Donk off: lead allowed after OOP's called check-raise, not after calling a bet or a 3-bet | pass |
| Oversized flop tree: refused, old solution can still load new cards | pass |
| Stop during a flop solve: unloaded cards disabled, loaded ones open, notice shown, next solves work | pass |
| New solve while viewing a street; card click and Giải together; stop right after a card click | pass |
| Equivalent turn (2s opens 2d) then equivalent river (As opens Ah) on 777 | pass |
| Switching presets, also during a solve | pass (all fields reset) |
| pageerror / console errors in the smoke and probe runs | none |

## Findings
No critical or major finding.

### T-1 (minor) A hidden "later streets" field blocks a river solve
1. `/?lab=postflop`, "Mẫu flop", type `abc` in "Turn, river: bet OOP".
2. Set the board to `Ks 8s 5d 7c 2h` (the later fields disappear). Press Giải.

Expected: the river solves, later sizes do not apply. Actual: `Size cược không hợp lệ: "abc"`, no solve, and the field to fix is not on screen.
Suspect: `src/components/PostflopLab.tsx`, `solve()`, `later` is parsed whatever the board length.

### T-2 (minor) A blank stack is solved as stack 0
Clear "Stack hiệu dụng", press Giải. Expected: "Stack không hợp lệ". Actual: solves a check-down (10 iterations, 0.00 % pot), no message.
Suspect: `positive()` in `PostflopLab.tsx`, `Number('') === 0` passes the -1e-9 minimum. The same call was there before P4-2.

### T-3 (minor) Boards typed without spaces get the wrong later-street fields
`Ks8s5d7c` labels them "Turn, river" (should be "River"); `Ks8s5d7c2h` still shows them for a river-only solve. The solve accepts these boards.
Suspect: `cardsTyped` in `PostflopLab.tsx` counts whitespace-separated tokens.

### T-4 (minor) Raise caps are rounded before the range check
"raise tối đa" = `-0.4` solves instead of showing "Số lần raise: 0–4". Suspect: `raiseCount()`, `Math.round` before validation (from reading the code, 1.6 would become 2; not run).

## Note, not a bug
Flop results before convergence are sensitive to i16 rounding: monotone Ks8s5s at 40 iterations reads 0.15 % with symmetry and 0.36 % with it broken; both reach 0.026 % at 80 and 0.018 % at 640. Two of my first assertions failed because they compared unconverged runs or assumed a positive EV; I corrected the tests, there was no solver fault.

## Not covered
Memory-allocation failure (error 6), the 180 s flop deadline, phones, the full-width flop sample. Exploitability itself was not recomputed outside the solver.

## Added
- `tests/p4-2-tester.test.ts`: 21 tests, all passing: textures, symmetry, 49-turn cross-check, ranges, tiny stacks, per-street sizes, donk, size cap, shared cards. T-1 to T-4 are UI findings without a unit test.
- `qa/scripts/p4-2-tester-probe.cjs`, `p4-2-tester-probe2.cjs` (UI), `p4-2-tester-probe.mts` (convergence).
