# B-46 code review (SB limp)

No critical finding. The solver branch and the grid are sound; the problems are in rollback, old records and small UI/coverage gaps.

## Findings

### R-1 (major, PLAUSIBLE: read from the SQL, not run on Postgres): reverting the release breaks the next deploy
`supabase/schema.sql:231-238`. The previous schema re-adds `preflop_decisions_node_check` (8 kinds) whenever it is absent.
- Scenario: B-46 ships and one user stores a `vsLimp` decision. Production breaks and the merge is reverted, as release step 5 says. The old schema.sql finds no `preflop_decisions_node_check`, runs `add constraint`, the `vsLimp` row violates it, `scripts/migrate.mjs` exits 1 and the revert deploy fails.
- Fix: state in the PR and release notes that a revert must keep the B-46 `schema.sql` (the wider check is compatible with the old app: `readPfdDecision` drops unknown kinds). Alternative: ship the schema change in its own earlier PR.

### R-2 (minor, CONFIRMED): replaying an old mistake loses the "Xem trong Study" link, even for spots the limp cannot change
`src/lib/drillPreflopHistory.ts:236,245`; used at `src/components/PreflopDrill.tsx:405`. Records without `sbLimp` replay as `raiseOnly` (right for grading), and `sameSolution` now compares `open.sb` for every node.
- Scenario: default settings (`limpRaise`), stored chipEV UTG RFI from before B-46: `sameSolution` is false and the link is hidden. The chipEV solution of any opener but the SB is identical.
- Fix: pass the node (or `opener` and `n`) and compare `open.sb` only when `model === 'icm' || opener === n - 2`.
- Related: `pfdSpotKey` (line 207) adds `limp` only for the SB opener. Under ICM the SB's limp also changes earlier openers' fold values, so two different ICM solutions share one review card. Use the same condition in both places.

### R-3 (minor, CONFIRMED by reading): hand histories refuse spots the new tree solves, with a wrong reason
`src/lib/hhAnalysis.ts:87`. The hero SB limps, the BB raises or shoves, and the hero's second decision returns "chỉ có mô hình cho BB gặp SB limp". The model has `vsIso` and `vsLimpJam`.
- Fix: map these to `limpNode(gn, 'vsIso' | 'vsLimpJam')` with the `ISO_RANGE` check on the BB's size, or change the message to "SB limp rồi gặp raise: chưa chấm".

### R-4 (minor, CONFIRMED by reading): missing space in the Study settings line
`src/components/PreflopStudy.tsx:211` renders "open 2bb· SB limp hoặc raise 3bb". Write `bb · {sbText(settings)}`, as PreflopDrill does.

### R-5 (minor, CONFIRMED by reading): saved custom drills never get the limp nodes
`src/lib/drillPreflop.ts` `parsePfdConfig`. A stored config that had all 8 old kinds ticked is read back with those 8, so a returning "Tự chọn" user has to find and tick the four new boxes.
- Fix (product choice): treat a stored list equal to the 8 old kinds as "all"; or accept and mention it in the release note.

### R-6 (minor, CONFIRMED by reading): leak direction text says "call" for a check or a limp
`src/lib/leaks.ts:25,57`. In `vsLimp` a raise where checking is best reads "raise / all-in khi nên call"; a limp where raising is best reads "call khi nên raise / all-in".
- Fix: word it as "call / check / limp".

## Simplification
- `src/lib/preflop.ts:1005,1008`: the limp and iso `sums3` calls pass the empty `NONE` as the third table, so the loop reads out of bounds and writes NaN to `vQ`. Harmless today (`vQ` is overwritten before use, or unused when `iso === null`), but fragile. Pass `w` instead.
- `PreflopReport.evVsFold` is relative to the check in `vsLimp`; rename it to `evVsBase` when convenient.

## Checked, no problem found
- Shipped grid: all 945 raise-only sub-games are byte-identical to HEAD's, plus 189 limp entries. `src/lib/play` and `public/flops` have no diff, and the bots' game never sets `sbLimp`.
- Limp line: SB EV + BB EV after a limp equals the two seats' chips (n2 25bb: 50.0000; n2 10bb, no iso-raise: 20.0000; n8 25bb: 50.0000).
- `iso === null`: masses and values stay 0, and `vsIso` / `vsLimpRaise` are null. Scratch arrays are refilled by every `evaluate`, which runs before `seatValues` and `nodeEvs`.
- Cache: `preflopKey` separates the two games, `canonicalPreflop` drops the option for other openers, and the ICM keys and fold chain carry it.
- Kinds: the exhaustive `Record`s and switches cover the four new kinds. A timeout checks when there is no fold.
- SQL: RLS policy, grants and trigger are unchanged; the constraint text is static, so there is no injection path.
- Speed: 400 iterations heads-up take about 455 ms with the limp and 240 ms without; raise-only time is unchanged after a limp solve.

Not run: full test suite, build, browser, Postgres.
Probe: `npx vite-node qa/scripts/b46-review-probe.mts`.
