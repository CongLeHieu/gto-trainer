# B-3 final verification (tester)

**READY TO MERGE: yes.** No blockers.

Branch `feat/B-3-pushfold-multiway`, run against `vite preview :4173`. No changes to `src/`, nothing committed.

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass (15 files, 299 tests) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass (86/86) |
| `qa/scripts/b3-tester.cjs` (includes mobile 390 and worker-error retry) | pass (75/75) |
| `qa/scripts/b3-fixer-ui.cjs` (fixtures from `b3-fixer-fixtures.mts`) | pass (17/17) |
| `qa/scripts/b2-verify.cjs` | pass (34/34) |
| `qa/scripts/b1-tester.cjs` | pass (60/60) |
| `qa/scripts/b3-verify-extra.cjs` (new) | pass (13/13) |

## Findings confirmed fixed in the browser
- **P-1:** the bubble field uses 2 groups and shows the note "Field đã đơn giản hoá: 3 nhóm stack gộp còn 2 (giữ nhóm stack ngắn)".
- **P-2:** PKO defaults:
  - It is off with uniform stacks and on with the stacks from settings.
  - The info line reads "Bounty ≈ 15 bb (= 1875% stack ngắn nhất)", and the ≥50% warning is shown.
  - When the per-seat stacks are removed in the settings drawer, the stack choice goes back to uniform, the settings radio is disabled and PKO turns off. This still holds after a reload.
- **P-4:** the summary reads "1 người call (đơn giản hoá)".
- **R-2:** forced callers are labelled "(bắt buộc)" (the 1bb and 0.8bb seats).
- **F-2:** the progress text "Bước 1/9" appears.
  - Huỷ re-enables Solve straight away.
  - No late result appears 3 s after cancelling.
  - A new solve after Huỷ completes.
  - The worker is terminated (`compute.ts` `abort`).
- **R-5:** a cached re-solve is labelled "… ms (cache)".
- **R-6:** solves survive tab switches and the HU/multi toggle:
  - A multiway solve survives a tab switch plus the HU/multi toggle.
  - A HU solve started before the toggle shows its result when you come back.
- **T-1:** only the players-left error is shown.
- **T-2:** exploitability shows the worst seat plus a labelled total: "tệ nhất: UTG+2; đã đạt … Tổng cộng mọi vị trí".
- **T-3:** worker errors are in Vietnamese with a retry hint, in both multiway and HU.
- **R-1 (ties):** only covered by unit tests (`tests/b3-fix.test.ts`, R-1 block, passing). The UI does not show tie outcomes separately.
- No `pageerror` or console errors in any context. At 390px there is no horizontal overflow (screenshot `qa/reports/B-3/verify/mobile-390.png`).

## Notes
- Running `b3-tester.cjs` rewrites `qa/reports/B-3/tester-mobile-390.png`. That file now shows as modified in git. Either revert it (`git checkout`) or keep it.
- New: `qa/scripts/b3-verify-extra.cjs`. Usage: `node qa/scripts/b3-verify-extra.cjs <fixtures.json> [baseUrl]`.
