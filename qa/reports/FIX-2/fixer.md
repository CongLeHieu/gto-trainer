# FIX-2 fixer report (fix/backlog-bugs-2)

Worktree `/home/user/wt-fix-2`. Inputs: `qa/reports/FIX-2/reviewer.md`, `tester.md`, `performance.md`, and the spec in docs/BACKLOG.md "## Next". Nothing is committed.

## Findings

| ID | Severity | Status | Files changed | Test |
|---|---|---|---|---|
| R-1 `allSeated` read `s.seats`, not the payouts | major | fixed | `src/lib/tournament.ts` | `tests/fix2-fixer.test.ts` (R-1: satellite + custom [0.5, 0.3, 0.2] + 9 left gives false, and Study keeps ICM; seats + cash table; preset table; non-satellite with 0 left) |
| R-2 Push/Fold multi ignores the rule | minor | fixed | `src/components/MultiPushFold.tsx` | headless probe (ICM option disabled, warning shown) |
| R-3 worst-list cut-off used `>` | minor | fixed | `src/lib/drillReport.ts` | `tests/fix2-edge.test.ts` (a loss of exactly 0.05 is listed, 0.049999 is not); `tests/fix2.test.ts` B-65(c) case updated: the timeout fixture is now 0.049 |
| R-4 CTA shown while history loads or after a failed load | minor | fixed | `src/components/DrillTab.tsx` | by reading (needs a signed-in DB load); smoke and fix2-tester empty-history CTA still pass |
| R-5 CTA focuses a disabled Start | minor | fixed | `src/components/DrillTab.tsx` | headless probe (focus lands on `.dr-config-error`) |
| R-6(a) clearing the box after starting from a > 1,000-row table | minor | fixed | `src/components/TournamentSettingsDrawer.tsx` | headless probe; fix2-tester B-16 checks (AC 1–3) still pass |
| R-6(b) paste timer fires after a preset is chosen | minor | fixed | `src/components/TournamentSettingsDrawer.tsx` | headless probe (preset stays `top15`) |
| R-7 lost coverage of `isNearBoundary` / `dealWeighted` | minor | fixed | — | `tests/fix2-fixer.test.ts` (empty / full / checkerboard; `dealWeighted([], 1)` guard; share 0.5 ≈ 0.5 + 0.5·base) |
| R-8 stale NashChart JSDoc, unused `.severe` | nit | fixed | `src/components/NashChart.tsx`, `src/styles.css`, `src/components/RangesTab.tsx` (optional `emptyRange()`) | — |
| T-1 mixed field-row precision | minor | fixed | `src/components/IcmTab.tsx` | headless probe: `(×148, 14.6 bb)` next to `(×344, TB 50.9 bb)`; fix2-tester `TB 50.9 bb` passes |
| T-2 ICM tab shows the message for an invalid players-left value | minor | fixed | `src/components/IcmTab.tsx`, `qa/scripts/fix2-tester-explore.cjs` (expectation) | headless probe; explore C updated |
| T-3 Ranges loses the painted range on a tab switch | minor (predates FIX-2) | deferred → **B-82** in docs/BACKLOG.md "Open" | `docs/BACKLOG.md` | — |
| Perf F-1 HU bench wait | — | already fixed by perf (bench) | — | — |
| Perf F-2 satellite fast answers hit a solve | low | deferred → **B-83** in docs/BACKLOG.md "Open" | `docs/BACKLOG.md` | — |
| Perf F-3 `bundle.study.js` headroom | low | not needed: `lib/study.ts` not touched, budget unchanged | — | study.js 8.02 / 3.88 KB (≤ 8.1 / 3.9, the same as before) |

## Notes on the fixes

- **R-1.** I added `equalSeats(s)`: the number of equal leading prizes in `s.payouts` (relative tolerance 1e-9) for a satellite, and 0 for other events.
  - `allSeated` is `k > 0 && playersLeft <= k`. It is true only when the first `playersLeft` payouts are equal and `playersLeft <= payouts.length`.
  - `allSeatedMsg` prints the same count.
  - For the preset satellite table the count equals `seats`, so every existing test and message (`(9) đều có ghế (10)`) is unchanged.
  - `paidCount` is unchanged; drillSatellite and DrillRun still read it.
  - `SeatInfo` no longer needs `seats`.
- **R-2.** MultiPushFold now does what Study does:
  - when `allSeated(settings)`, a stored ICM choice is solved as chipEV;
  - the ICM `<option>` is disabled, with the message as its title;
  - `<p class="warn small">` shows the message.
  - `update()` keeps the stored mode, so ICM comes back when the settings change.
- **R-3.** The filter is now `ev_loss_bb >= EV_TIE_BB`, which matches `gradeOf`.
  - The empty-list text "Không có lỗi nào mất hơn 0.05bb" is still true: an empty list now means every loss is below 0.05. The text is unchanged, so smoke and ta-tester are unaffected.
  - The developer's B-65(c) unit case used a timeout at exactly 0.05 as "not listed". It is now 0.049, and the "exactly 0.05 is listed" case is a new edge test.
- **R-4.** `historyStore` has a `loading` flag. It is set while a signed-in load runs and cleared on success or error.
  - While loading with no rows, the panel shows "Đang tải lịch sử…" (`role=status`).
  - After a failed load it shows only the error: no "Chưa có quyết định nào." and no CTA.
- **R-5.** The CTA calls `focusStart()`.
  - If Start is enabled, the CTA scrolls to it and focuses it.
  - If Start is disabled, focus goes to the first config error. These are `<p class="error small dr-config-error" tabIndex=-1>`. If there is no error (for example, the table plan is still loading), focus goes to the "Giai đoạn" select, and the config `<details>` is opened first.
- **R-6(a).** I chose the friendlier option. When custom starts from a table of more than 1,000 rows, the box starts empty and that table is remembered. If the user later empties the box, the remembered table comes back, along with the muted hint "Đang dùng bảng hiện tại (n giải) — dán bảng mới để thay.". There is no error and Lưu stays enabled.
  - B-16 AC 1 and AC 2 are unchanged: a custom table started from a short table still fills the box, and clearing it gives the error.
  - AC 3 holds.
  - The hint also shows for a whitespace-only box.
- **R-6(b).** The preset `onChange` clears `pasteTimer` before it applies the preset.
- **T-1.** Both field-row kinds use `fmtStack`: 3 significant digits, with whole units kept (14.6 bb, 50.9 bb, 14643 chip). Merged rows keep the `TB ` prefix.
- **T-2.** `seatedMsg` is shown only when `parsed.errors` is empty. `fix2-tester-explore.cjs` asserted the old behaviour at 3 and 2 left (both below the 8 seats at the table). It now expects the message iff the input is valid.

## Checks

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass |
| `npm test` | pass: 63 files / 1124 tests |
| `npm run build` | pass |
| Spec bundle limits (vite units) | index.js 182.11 / 61.29 kB (≤ 182.5 / 61.4); DrillTab 37.25 / 14.78 kB (≤ 38.5 / 14.9); moduleStore 5.68 / 2.74 |
| `bench/budgets.json` bundle budgets (bench units, KiB, every chunk) | 0 failures. Closest: study.js 8.02 / 3.88 (99.1% / 99.6%, unchanged), DrillTab 37.54 / 14.43 (97.5% / 96.9%), index.js 179.12 / 59.85 |

Browser scripts against `npx vite preview --port 4178` (base URL as the first argument):

| Script | Result |
|---|---|
| smoke | 136/136 |
| fix2-tester | 41/41 |
| fix2-tester-explore | 27/29. The 2 FAILs are the fixture artefacts the tester explained ("min-cash" with the drawer open; the renormalised 0.0049% fixture). The T-2 expectation was updated. |
| fix1-tester | 34/34 |
| ux1-tester | 70/70 |
| b58-tester | 31/31 |
| b6-tester | 76/76 |
| ta-tester | 41/41 |
| tb-tester | 66/66 |
| p3-tester | 31/31 |
| p3b-tester | 27/27 |
| b1-tester | 61/61 |
| b1-verify | 67/67 |
| b2-verify | 34/34 |
| b2-tester | 76/76 |
| b3-tester | 74/74 |

Additional headless probe (scratchpad, not committed): R-1 (no warning for satellite + 50/30/20 + 9 left), R-2, R-5, R-6(a), R-6(b), T-1 and T-2 all PASS, with no page or console errors.

Screenshots overwritten by b3-tester / b6-tester (`qa/reports/B-3/tester-mobile-390.png`, `qa/reports/B-6/tester-mobile.png`) were restored with `git checkout`. The preview server is stopped.
