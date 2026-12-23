# Tester report: round B-44b

Checkout /home/user/gto-trainer, branch claude/project-thread-plq5ll, commit 875aaaa. No branch switch, no commit. Preview on port 4173 (I started it and stopped it myself).

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` (including the new test file) | pass |
| `npm test` (before new tests: 101 files, 1625 tests) | pass |
| `npm run build` | pass |
| `node qa/scripts/smoke.cjs http://localhost:4173/` | pass, 162/162 (B-44b check included), 40 s |
| ICM default (8-max, mid): BTN RFI 25bb, title "— ICM", `.pf-compare`, chipEV column, ringed cells | pass (ringed `.pf-moved` count matches the number in the line: 5 = 5) |
| ICM on every node and every hero at 25bb and 40bb (8-max) | pass, 126 spots. Every node shows an ICM answer, or the "missing node" note, or the rare-node note |
| Switching chipEV and ICM back and forth (3 times) | pass. The chipEV view has no comparison line, no rings and no chipEV column; ICM comes back from cache in under 50 ms |
| Stages early / near bubble / bubble / ITM / FT bubble / final table | pass. All solve with ICM. With chipEV shown at a late stage, the notice suggests the ICM model |
| Table sizes 6 / 9 with ICM | pass |
| UTG 9-max ICM timing (uncached) | 30bb 1.2 s, 60bb 3.2 to 4.2 s, 60bb final table 1.2 s, 50bb UTG+1 bubble 3.1 to 3.6 s |
| Huỷ during an ICM solve (during the fold-value phase) | pass. Status goes away, "Giải" is offered, a new solve works |
| Switching to chipEV while an ICM solve is running | pass. Fresh chipEV answer in 30 to 60 ms |
| "Stack khác" 27: ICM off with a reason, chipEV answer | pass |
| Off-grid family (BB ante 0.5): ICM off with a reason | pass |
| Satellite, everyone seated (20 seats, 15 left): ICM off with a reason | **fail on the wording** (T-1). Behaviour is otherwise correct |
| Satellite, 25 left for 20 seats: ICM available | pass (UTG+1 25bb: Raise 6.2% vs chipEV 17.3%) |
| Comparison line when the chipEV node is unreached | **fail** (T-2) |
| Model choice kept while ICM is disabled | minor UX issue (T-3) |
| pageerror / console errors (all scripts) | none |

## Findings

### T-1 (minor): satellite reason says "ICM không áp dụng:" twice
- Steps: open Study, then Preflop 15–60bb. In Thiết lập giải set Loại giải = Satellite, Số ghế (seat) = 20, Số người còn lại = 15, and save.
- Expected: `ICM không áp dụng: mọi người còn lại (15) đều có ghế (20) — mọi hành động có cùng $EV.`
- Actual (`.pf-model-off`, and the radio's title): `ICM không áp dụng: ICM không áp dụng: mọi người còn lại (15) đều có ghế (20) — mọi hành động có cùng $EV.`
- Cause: `src/components/PreflopStudy.tsx:38-39` (`icmOffReason`) adds `ICM không áp dụng: ` in front of `icm.reason`. For a satellite that reason is `allSeatedMsg(s)` (`src/lib/preflopIcm.ts`, `preflopIcmGame`), and `src/lib/tournament.ts:399-400` already starts it with the same prefix. Reasons coming from `gameFromSettings` errors may not have the prefix, so the fix should add it only when it is missing.
- Reproduced in `qa/scripts/b44b-icm-explore.cjs` and `qa/scripts/b44b-icm-stale.cjs`.

### T-2 (minor/major, UX correctness): the comparison line shows "chipEV 0.0%" for every action when chipEV never reaches the node
- Steps (default settings: 8-max, mid): Preflop 15–60bb, stack 40, Mô hình = ICM, Tình huống "Gặp 5-bet shove", hero LJ (villain BTN).
- Actual: `So với chipEV: Fold 27.1% (chipEV 0.0%, +27.1) · Call 72.9% (chipEV 0.0%, +72.9) · không loại tay nào đổi ≥ 20% tần suất`. The chipEV percentages add up to 0%. Under chipEV, LJ never 4-bets small against BTN at 40bb (the vs3bet line says "4-bet 3.2% (chipEV 0.0%)"), so the chipEV node has reach 0. `preflopReport` then returns `pct = 0` for every action, and `icmComparison` uses those numbers as if they were real. The same happens at HJ (`Call 77.0% (chipEV 0.0%)`). A similar case is a chipEV node that is reached but rare: UTG+1 gives `Fold 31.1% (chipEV 0.0%) · Call 68.9% (chipEV 100.0%)`, a comparison against a handful of combos.
- Expected: the line says chipEV does not reach (or rarely reaches) this spot, for example "chipEV: không đến được tình huống này", instead of percentages. Adding up to 100% would be fine for a reached node.
- Suspected code: `src/lib/preflopStudy.ts:565` (`icmComparison` rows; it does not check `chip.reachFreq` / `chip.rare`) and `icmComparisonText` just below. The detail column already handles this correctly by showing "—" for unreached chipEV classes.
- Regression test (failing on purpose, left failing): `tests/b44b-edge.test.ts` › "icmComparison when the chipEV answer never reaches the node".

### T-3 (minor, UX): the ICM choice stays on silently while ICM is disabled, and the chipEV radio cannot turn it off
- Steps: choose ICM at 25bb (BTN). Use "Stack khác" 27, then "Giải 27bb". The chipEV radio now shows as checked and ICM is disabled. Click chipEV (nothing happens, since it is already checked). Click the quick stack 25.
- Actual: the page goes back to ICM (`— ICM`, ICM radio checked), and an ICM solve starts if the answer is not cached. The store still holds `model: 'icm'`. The same happens when leaving an all-seated satellite.
- Expected: either the page shows that ICM will come back when it applies again, or picking chipEV while ICM is disabled actually stores chipEV.
- Code: `src/components/PreflopStudy.tsx` `ModelChoice` (the `checked={!icmShown}` radio's `onChange` never fires when it is already checked) and the `icm` derivation around line 97. This may be intended (the choice is remembered), so it is up to ux-critic / product.

### Observations (not bugs)
- The ICM answer for 9-max at 25bb BTN is identical to 8-max (58.5 / 41.5). The chipEV answer is the canonical grid, so this is plausible.
- Non-BB heroes on "Gặp open shove" show the rare-node note in ICM too, with no comparison line. That is consistent with chipEV.
- With 40bb "Gặp 3-bet", UTG gets 4-bet 19.1% in ICM vs 0.0% in chipEV. Plausibility is for poker-critic to judge.
- After a cancel, re-choosing ICM resumes the solve that was already running in the background (LJ 60bb: 740 ms in the UI, footer 1.2 s). This is fine.

## New tests

`tests/b44b-edge.test.ts` (10 tests, 9 pass, 1 fails because of T-2):
- `gameUtility`: at the table's stacks the bb-equivalents add up to the chips on the table, and equal stacks give each seat its stack. ICM utility rises with a player's own stack and is concave. chipEV mode gives the stacks themselves, chipValue 1 and a linear payoff. A busted player's utility is 0 on the bubble.
- Fold-value chain under ICM: the SB opener's fold value equals `preflopWalkValue`. Final-table ICM fold values are finite, and their total is ≤ the chips in play (and close to it).
- `getIcm` edge inputs: the BB as opener is rejected, and so is an ICM game with the wrong seat count. An equal ICM game passed as a new object is served from cache (the key depends on content, not on object identity). An ICM request in chipEV mode ends up within 0.05 of the chipEV solve.
- `icmComparison` with an unreached chipEV node (T-2): **fails**.

Scripts (one-off, under `qa/scripts/`):
- `b44b-icm-explore.cjs`: full ICM exploration (all nodes and heroes, stages, table sizes, timings, cancel, Stack khác, satellite, off-grid family).
- `b44b-icm-stale.cjs`: model state across the off-grid stack and the all-seated satellite (T-1, T-3).
- `b44b-icm-switch-latency.cjs`: switching to chipEV while an ICM solve is running, then switching back.
