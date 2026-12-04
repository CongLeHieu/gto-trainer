# Tester report — P3-1a (B-42 preflop solver + Study "Preflop 15–60bb (xấp xỉ)")

Worktree `/home/user/wt-P3-1`, branch `feat/P3-1-preflop-solver` (HEAD c6efd41). Preview on port 4173 (stopped after the run).
Nothing under `src/` was changed. `qa/reports/B-6/tester-mobile.png`, which b6-tester.cjs overwrites, was restored with `git checkout`.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before new tests) | pass (41 files, 683 tests) |
| `npm run build` | pass (PreflopStudy chunk 14.47 kB / 6.16 kB gz) |
| `qa/scripts/smoke.cjs` | pass 136/136 |
| `qa/scripts/b6-tester.cjs` | pass 79/79 |
| `qa/scripts/ta-tester.cjs` | pass 41/41 |
| `qa/scripts/tb-tester.cjs` | pass 56/56 |
| `qa/scripts/p3-tester.cjs` | pass 31/31 |
| Matrix: HU, 6, 7, 8, 9-max × BB / classic / no ante × open 2 / 2.2 / 2.5 (`p3a-tester-matrix.cjs`) | pass 175/175 |
| Stacks 15–60 (quick buttons + slider 17/33/59), every 9-max RFI opener at 15/25/40/60, facing nodes, HU (`p3a-tester-stacks.cjs`) | pass 95/95. Every solve converged; slowest was about 1.5 s (9-max UTG 40/60bb) |
| Node picker, selects, clamping on table change, rare node, push/fold link, notices, fast switching, keyboard (`p3a-tester-explore.cjs`) | pass 42/42 |
| Stale / Huỷ probe (`p3a-tester-probe-stale.cjs`) | **3 findings** (T-1, T-2, T-3) |
| "−0.00bb" probe (`p3a-tester-probe-zero.cjs`) | **1 finding** (T-4) |
| Mobile 390px + other tabs after preflop (`p3a-tester-mobile.cjs`) | pass 8/8. One minor visual note (T-6) |
| Console / page errors (all scripts) | none |
| New unit tests `tests/p3-edge.test.ts` | 16 pass, **1 fails on purpose (T-4)** |

No critical or major functional bugs were found. Every finding below is minor, and each one was reproduced.

## Findings (by priority)

### T-1 (minor): "Huỷ" while a cached spot is shown cancels a different spot and shows "Solve" next to a fresh result
- File: `src/components/PreflopStudy.tsx:90-93` (`abort` stores `cancelledKey: key`, the key of the spot on screen, not `running.key`). Also `:140`.
- Repro (8- or 9-max, any settings):
  1. Open Study → Preflop. Pick RFI UTG+1, stack 50, and wait for the result.
  2. Pick hero UTG. A 50bb solve starts.
  3. Within about 150 ms, pick UTG+1 again. Its result comes from the main-thread cache.
  4. Click "Huỷ".
- Expected: the UTG solve is cancelled. The UTG+1 view stays as it is, with no Solve button.
- Actual: a "Solve" button appears next to the fresh UTG+1 result, because `cancelledKey === key`. Cancelling the UTG solve also does not stick. Going back to UTG starts the solve again automatically, because `cancelledKey` points at UTG+1. This goes against the comment at `:41`: "a cancelled request is not started again automatically".
- Probe: `qa/scripts/p3a-tester-probe-stale.cjs` (2nd and 3rd checks).

### T-2 (minor): the cached spot is shown with "Đang giải… i/2000 vòng lặp" + Huỷ belonging to another spot
- File: `src/components/PreflopStudy.tsx:103-106`. A cache hit sets `solved` but leaves `running` alone. The status is at `:135-139`.
- Repro: steps 1–3 of T-1, then look at the status row.
- Expected: no status, or a status that says which spot is solving.
- Actual: the UTG+1 result is shown with no stale banner, and next to it "Đang giải… 50/2000 vòng lặp" + Huỷ. That progress belongs to UTG, which is no longer on screen. The status clears when the UTG solve ends.

### T-3 (minor, perf/UX): a superseded solve is not stopped, so the new spot waits for it
- File: `src/components/PreflopStudy.tsx:75-89` together with `src/lib/compute.ts:33-61`. `computeLatest` queues the new call behind the running one, and the old request's `AbortController` is dropped from the store without being aborted.
- Repro: 9-max freezeout, RFI, stack 59 (slider). Pick UTG+1. After 200 ms pick BTN.
- Measured: the BTN result arrives 1,469 ms later, but its own solve took 0.5 s. The rest is the UTG+1 solve (about 1.1 s) finishing in the worker. This has an upside: going back to UTG+1 is then instant ("(cache)", 67 ms).
- Expected (open question): a spot that is clearly abandoned could be aborted. Or keep the current behaviour (warm cache) and document it. During the wait the status shows "Đang giải…" with no counter, because progress is only reported for the latest call.
- No wrong result is ever shown. After rapid switching through 6 stacks and 3 heroes, the final title always matched the controls, and the stale banner "Tình huống đã thay đổi — đang hiển thị lời giải trước." showed while solving.

### T-4 (minor): "−0.00bb" in red for EV differences that round to zero
- File: `src/lib/preflopStudy.ts:253` (`fmtEvBb` checks the sign before rounding). The red class is applied at `src/components/PreflopStudy.tsx:313` (`< 0` → `error`).
- Repro: default settings (8-max BB ante, open 2), Study → Preflop, BTN RFI 25bb. Hover K6o or Q8o.
- Expected: "+0.00bb" (or "±0.00bb") with no red, because the hand is indifferent.
- Actual: "Raise 2bb 57.7% −0.00bb", in red (class `numc error`), with ★ on Fold. On a mostly-raised hand this reads as "raising loses".
- Failing test: `tests/p3-edge.test.ts` › "fmtEvBb › a value that rounds to zero is shown without a minus sign" (`fmtEvBb(-0.004)` returns `'−0.00bb'`). It is left failing on purpose, so `npm test` is currently red because of this one test.

### T-5 (minor / product): from "Gặp open raise", the push/fold link opens a "call vs shove" node
- File: `src/components/PreflopStudy.tsx:130` (`action: node.kind === 'rfi' ? 'open' : 'call'`).
- Repro: Preflop → "Gặp open raise", hero BB, opener CO, stack 20 → "Mở Study push/fold 20bb".
- Actual: push/fold title "BB call vs CO shove (người giữa đã fold) — 20bb". PREFLOP.md §4.5 only defines RFI → open shove and facing all-in → call. Facing a 2bb raise is a different spot from facing a shove. The note above the button does say "cho cùng spot".
- Suggestion: hide the link for vsRaise, or reword it for that case (e.g. "…khi bị all-in"). All other link cases checked map correctly: RFI UTG+1 15bb, SB 18bb, vsJam SB vs BTN 16bb, HJ vs UTG 17bb, HU 15bb. At 21bb there is no link or note.

### T-6 (minor, mobile): at 390px the "★ tốt nhất" column of the detail table is clipped
- File: `src/components/PreflopStudy.tsx:303-318`. The table sits inside `.scroll-x`, so it scrolls sideways. There is no page overflow.
- Repro: 390×844 viewport, BB vs BTN 15bb, tap AA. The last cell shows "★ tố". Screenshot: `qa/reports/P3-1a/tester-mobile-bb15.png`.
- Grid cells are 23 px with 7 px labels. This is readable but tight, and the same as the push/fold grid. The page has no horizontal overflow at 390px on any tab.

### Known model limitation, already documented (not a new bug, listed for visibility)
The BB defends 100.0% in the UI against every open at every depth, e.g. "BB vs UTG open 2.2bb — 25bb: Defend 100.0% … Fold 0.0%", and HU BB vs SB at 15bb and 60bb as well. 72o vs BTN 40bb shows "Call 100% +0.41bb". This is the documented gap in PREFLOP.md §5.4 (B-49) and is covered by an `it.fails` test. The UI only says "BB defend có thể quá rộng" (may be too wide), which understates "Fold 0.0% vs UTG". The poker-critic / PM may want stronger wording in the BB-facing view until B-49 lands.

### Observations (behaviour matches the spec)
- With open 2.2 / 2.5, the BB has no small 3-bet at 25bb (4×2.2 = 8.8 → 9 > 24/3). With open 2, the BB 3-bets 8bb. This follows the ≤ 1/3-stack rule (unit-tested at the boundary in `p3-edge`), but it means the 3-bet colour is missing from the BB grid for the common 2.2 open until 28bb.
- Notices are correct for all 7 stages × freezeout / PKO / KO / reentry / rebuy / satellite / SNG, and for SB limp (none in HU).
- The node picker works as expected:
  - Hero lists: RFI is UTG..SB, facing is 2nd..BB. The opener list is the seats before the hero.
  - Switching BB → SB resets the opener to BTN. Facing BB → RFI clamps to SB.
  - Moving from 9-max UTG+2 to 6-max clamps to UTG, and the select stays consistent.
  - Rare nodes hide the grid, legend, summary and filters but keep the footer.
- Other tabs (Trainer, Ranges, Equity, Push/Fold, ICM, push/fold Study) work after the preflop view has solved.

## New tests — `tests/p3-edge.test.ts` (17 tests, 16 pass, 1 fails = T-4)
- `preflopGameErrors` exact bounds: 10 / 100bb, open 2 / 5, ante 2bb / classic 0.5. Just outside: NaN, Infinity, n ∈ {0,1,3,4,5,10,6.5}, bad antes, one message per problem.
- `solvePreflopOpener` rejects opener ∉ 0..n−2 (BB, −1, 1.5) and a 9bb stack with Vietnamese messages.
- `preflopKey` is distinct for every sub-game input (n, S, open, ante type/amount, allowRaise, realization, flats, k) and stable under explicit defaults.
- `preflopSizes` at the 1/3-stack boundary: BB vs BTN 2.2 needs 28bb with BB ante / 27bb without; IP 3×2.2 rounds to 6.5 at 20bb; 7.5 needs 23bb. SB open = setting + 1 at 6–9 max (BB vs SB 3-bet 10.5 IP); HU open = setting, HU BB 3-bet 9 (OOP). Classic all-in = S − ante.
- Chip conservation for every terminal × outcome at 10bb / 100bb, BB ante 2bb, classic 0.5, HU and 9-max.
- Solver + report at the validator edges: HU 10bb open 5 ante 2, HU 100bb no ante, 6-max 15bb classic (no 3-bet anywhere). Every node: rows sum to 1, freq in [0,1], EVs finite, combos 1326, equity in [0,1], summary / title format.
- A rare vsJam node (UTG 60bb) is flagged rare without throwing. AA is never folded first in at 100bb. A report of a node not in the sub-game throws the Vietnamese message.
- `fmtEvBb` signs / non-finite values, plus the failing "−0.00bb" case (T-4). Report arrays use grid order.

## Scripts added (`qa/scripts/`)
`p3a-tester-lib.cjs` (helpers), `p3a-tester-matrix.cjs`, `p3a-tester-stacks.cjs`, `p3a-tester-explore.cjs`, `p3a-tester-probe-stale.cjs` (T-1/T-2/T-3), `p3a-tester-probe-zero.cjs` (T-4), `p3a-tester-mobile.cjs` (writes `qa/reports/P3-1a/tester-mobile-*.png`). All take `[baseUrl]`, default `http://localhost:4173/`.
