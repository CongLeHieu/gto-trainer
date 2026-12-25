# Tester report: round B-18-B-68

Commit 60e4719. The full test suite, typecheck and smoke were not rerun (as instructed).

**Verdict: no critical or major findings; 4 minor ones (2 of them older than this diff).** No NaN, no wrong or stale result, no page or console error in any run.

## Checks

| Check | Result |
|---|---|
| ICM engine, 50,000 left of 100,000, stacks 0.1-200bb: pool conserved, $EV rises with the stack (about 0.5 s with bubble factors) | pass |
| ICM: satellite with all seated / one off the bubble, ITM, busted and 1e-7bb stacks | pass |
| FGS solver: heads-up (also 0.1bb in SB or BB, FGS 3), 5-handed with 0.1bb, 3-handed FGS 3, 4-handed FGS 2, PKO, KO, satellite bubble, no ante: finite, converged | pass |
| FGS values from `fgsTable` (own loop, no helpers in Node) against the inline solve | pass within 1e-9; not bit-identical, see T-1 |
| Study: ICM / FGS, chipEV / ICM and back; FGS set to 0 inside the comparison; fast switching; stack change mid-solve | pass |
| Study: 3 to 6 seats mid-solve (FGS 3 becomes 1) and back | pass |
| Study: Huỷ mid-solve, then another spot; leaving the tab mid-solve and returning | pass, see T-3 |
| Study: bounty comparison with FGS; satellite bubble; all seated (FGS comparison disabled) | pass |
| Push/Fold multi: 3-handed FGS 3, heads-up FGS 3, PKO per-seat with 0.1bb, 50,000 left, ITM | pass |
| Push/Fold multi: Huỷ, then chipEV at once: 0.5-1.0 s, no worker restart | pass |
| ICM tab: 50,000 left, ITM, 0.1bb seat | pass, see T-4 |

## Findings

**T-1 (minor, comment/contract): the FGS table is not always bit-identical to the inline solve.**
- Repro: `npx vitest run --root . --dir qa/scripts qa/scripts/b18b68-tester-edge.test.ts`, case "0.1bb at 5" (stacks 0.1/8/14/0.4/9, BB ante 1, no field, FGS 1).
- Expected: identical, as `src/lib/fgsPool.ts:12` says. Actual: EVs and exploitability differ in the last digits; ranges differ by at most 2e-17. No visible effect.
- Suspected cause: the ICM cache key is rounded to 9 decimals (`stackKey`, `src/lib/pushfoldMulti.ts`). The inline solve shares that cache across games, `futureValue` starts an empty one per game. `qa/scripts/b18b68-tester-dup.mts` lists the shared keys.
- Suggestion: soften the comment, or round the stacks before evaluating them.

**T-2 (minor, UX): no time estimate for the slower short-handed FGS solves.**
- Repro: Push/Fold multi, ICM, per-seat stacks 4/9/14, 50,000 left, FGS 3.
- Actual: 9.3 s. 4-handed FGS 2 took 3.6-4.9 s, 3-handed FGS 3 on a final table 6.5 s. `fgsNote` (`src/components/FgsSelect.tsx`) gives the 5-15 s estimate only for 7+ seats. 9-max with uneven stacks took 13.7 s, inside the estimate.
- Times were taken while other agents loaded the 4 CPUs (load average about 5-7).

**T-3 (minor, older code): a cancelled spot stays cancelled after visiting an already solved spot.**
- Repro: Study, 9-max; "So sánh ICM ↔ FGS"; Huỷ; "Một lời giải" (already solved); "So sánh ICM ↔ FGS" again.
- Expected, from the comment "until the spot changes" in `src/components/latestSolve.ts`: it solves automatically. Actual: the old result with the stale warning, and a "Giải" button that works.
- `cancelledKey` is cleared only when a new solve starts. The file is not in this diff; slow FGS solves make cancelling more likely.

**T-4 (minor, older display): "% chip" reads 0.00% for every seat in a very large field.**
- Repro: ICM tab, 100,000 entries, 50,000 left. Seats show 0.00%, the field rows 0.001-0.002%.
- `src/components/IcmTab.tsx:347` and `:359` use 2 decimals, the field rows 3. Same on main.

## Not covered
- Helper worker crash or failed spawn, 2-core devices and phones.
- Whether the FGS strategies are good poker (poker-critic). FGS conclusions here are limited to finite, converged and consistent.

## New files (proposals, under `qa/scripts/`)
- `b18b68-tester-edge.test.ts`: 19 cases, all pass; candidates for `tests/`.
- `b18b68-tester.cjs`: browser checks, groups `study cancel table settings time icm`.
- `b18b68-tester-leave.cjs`: trace for T-3. `b18b68-tester-dup.mts`: probe for T-1.

Port 4173 was already in use by a preview of the same build that I did not start. The first `study` run used it; the other runs used my own server on 4174, now stopped.
