# FIX-2 tester report

Worktree `/home/user/wt-fix-2`, branch `fix/backlog-bugs-2`, HEAD `6df6a59`. Build served with `npx vite preview --port 4173`
(server stopped after the run). Read-only on `src/`. Nothing committed.

**Verdict: no critical or major defects reproduced.** Every FIX-2 acceptance criterion I checked holds. There are 3 minor
findings: one is new polish, one is a small status-line wording issue, and one predates FIX-2.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` (B-10) | pass, 0 errors (also with the new `tests/fix2-edge.test.ts`) |
| `npm test` | pass, 62 files / 1117 tests (1098 before the new file + 19 new) |
| `npm run build` | pass |
| Bundles vs spec budgets | index.js 181.99 / 61.22 KB gz (spec ≤ 182.5 / 61.4) pass; DrillTab 36.88 / 14.67 (≤ 38.5 / 14.9) pass; moduleStore 5.68 / 2.74 (≤ 6.6 / 3.2) pass; index.css 12.22 / 3.63 unchanged |
| smoke.cjs | 136/136 |
| fix2-tester.cjs | 41/41 |
| fix1-tester.cjs | 34/34 |
| ux1-tester.cjs | 70/70 |
| b58-tester.cjs | 31/31 |
| b6-tester.cjs | 76/76 |
| ta-tester.cjs | 41/41 |
| tb-tester.cjs, 5 consecutive runs | 5/5 green (56, 74, 56, 56, 58 recs; the count depends on the branch taken) |
| p3-tester.cjs / p3b-tester.cjs | 31/31, 27/27 |
| b1-tester.cjs / b1-verify.cjs (T-6 rewritten on the drill) | 61/61, 67/67 |
| b2-verify.cjs (QA-1: runs to the end) | 34/34 |
| b2-tester.cjs (QA-2: runs to the end) | 76/76 |
| b3-tester.cjs | 74/74 |
| New exploration `qa/scripts/fix2-tester-explore.cjs` | 27/29. Both FAILs are fixture artefacts, explained below. No product defect. |
| B-67 static ACs (`presets'`, `saveDrill`, `dealCards`, `grade(`, `RFI_RANGES`, `from('drill_*')`, `git diff origin/main -- supabase/`) | pass. All empty; the deleted QA files are gone; CI runs `typecheck:tests` (ci.yml:21) |
| Console / page errors (all scripts, 1280 + 390) | none |

## Exploration results (headless, port 4173)

- **No cash / RFI content.** I searched the visible text of all 6 tabs, the 3 Push/Fold views, both Study views, a drill spot and its feedback, and the open drawer.
  - `100bb`: 0 hits.
  - `RFI`: only in Study → Preflop ("Open (RFI)", "BTN open (RFI) — 25bb…"), which is expected.
  - `cash`: 1 hit, `min-cash ≈ 1.80× buy-in` in the open drawer's payout preview. The AC regex `/(?<!min-)cash/i` exempts this, and the AC is defined with the drawer closed. It is the intended tournament term, not a defect.
- **Ranges.**
  - Starts at 0.0% with 169 cells and no preset buttons.
  - Paint 72o at 100% and AKs at 50%, then Export, gives `AKs:0.50, 72o`.
  - Clear goes to 0%, and Import restores the range (1.1%).
  - An invalid import shows `Không đọc được: ZZ+` and leaves the range unchanged.
  - Signed out, the panel shows "Đăng nhập để lưu range vào database." with no name input or Lưu button.
  - An empty Import silently gives 0% with no error (unchanged behaviour).
- **Satellite where everyone left has a seat.** Setup: GG satellite, 100 entries, 10 seats. Matrix of table sizes 8 / 9 / 6 × all 7 stages = 21 saved settings, 8 of them all-seated.
  - Drawer: warning present exactly when left ≤ 10, and Lưu stays enabled.
  - Study: `p.warn.small` shown and the ICM option disabled.
  - ICM tab: status line carries the message.
  - Drill: the stage `<option>` is disabled with the suffix "(satellite: mọi người đã có ghế)".
  - All 21 settings are consistent across these four places.
  - Study Preflop is chipEV-only by design and shows no ALL_SEATED line, which is correct.
- **Paste box and `<0.01%`.**
  - Whitespace-only text after a table counts as cleared: error shown and Lưu disabled.
  - Invalid text, then clear: exactly one "Dán bảng…" error, with no stale parse error.
  - Esc and reopen: no stale error.
  - A 3rd place of 0.004% shows `<0.01%`; 0.005% and 0.01% show `0.01%`.
  - (My 0.0049% case expected `<0.01%`. The table is renormalised: 0.0049 / 90.0049 = 0.0054%, so `0.01%` is correct. This is the fixture's fault.)
- **Study title and hero reason.**
  - U-16 case: covered by fix2-tester and passes.
  - Call node with the hero seat at UTG: `ghế 4: UTG → UTG+1 (UTG không gặp shove)`.
  - Per-seat equal stacks give `— 20bb`; uniform gives `— 10bb`. Neither contains "hiệu dụng".
  - BB facing a 6bb BTN shove at 30bb: `BB call vs BTN shove (người giữa đã fold) — hiệu dụng 6bb (hero 30bb)`.
  - With a manual hero position the settings option has no arrow.
- **Merged ICM row is monotonic.** Checked on GG 1,000 mid (U-10), 1,000 near bubble, 10,000 mid and 500 early.
  - Seats plus field rows, sorted by stack, have non-decreasing $EV on every fixture.
  - U-10 shows one row: `Ngoài bàn, nhóm vừa + lớn (gộp, xấp xỉ) (×344, TB 50.9 bb)`.
  - 10,000 mid shows one row: `nhóm ngắn + vừa + lớn (gộp, xấp xỉ) (×4.992, TB 40 bb)`.
- **RNG rule.** Read 8 hands across Cấp 3 and Cấp 4. Every `.dr-rng` line matches `RNG: n (nếu tay hỗn hợp: … ; tay thuần: bỏ qua RNG)`, for both shove and call.
- **Timeouts in the worst list.** Speed mode at 5 s, 2 hands timed out (losses 0.98 and 1.03bb). Both appear as `hết giờ: …` rows, and the report reads "Hết giờ: 2".
  - The 5 tb-tester runs recorded timeout losses of 0.72, 0.63, 0.055, 0.22 and 0.84bb. All took the "> 0.05" branch, so the ≤ 0.05 branch was never hit in the UI. It is covered by unit tests (`fix2.test.ts`, `fix2-edge.test.ts`).
- **Placeholders.** On Nhiều người and HU: 1 and 2 placeholders before Solve, gone after it (fix2-tester). At 390px they sit inside the viewport (x 33–357) with no horizontal overflow. The empty-history CTA at 390px scrolls Bắt đầu drill into view and focuses it.
- **Mobile 390.** No horizontal overflow on any tab (scrollWidth 390).
- **Console.** No `pageerror` or console error in any script or in the exploration.

## Findings (prioritized)

### T-1 (minor, new polish): field rows mix stack precisions side by side
- **Where:** `src/components/IcmTab.tsx:369`. Unmerged rows use `fmtNum(toUnit(g.avgStack))` (default precision); merged rows use `TB ${fmtNum(…, 3)}`.
- **Repro:**
  1. ICM tab at default settings (GG, 1,000 entries, mid).
  2. Look at the field rows.
- **Expected:** both rows use the same stack precision, e.g. `14.6 bb` and `TB 50.9 bb`.
- **Actual:** `Ngoài bàn, nhóm ngắn (×148, 14.6427 bb)` sits next to `Ngoài bàn, nhóm vừa + lớn (gộp, xấp xỉ) (×344, TB 50.9 bb)`. The 4-decimal unmerged label predates FIX-2 (main IcmTab.tsx:363), but B-64 now puts the two formats side by side.
- **Note:** fix2-tester asserts `TB 50.9 bb` exactly, so a change should only touch the unmerged label.

### T-2 (minor): ICM tab shows the ALL_SEATED status for an invalid players-left value
- **Where:** `src/components/IcmTab.tsx:267`. `seatedMsg` checks only `Number.isInteger(left)`, not the validation at :89 (`left < stacks.length`).
- **Repro:**
  1. Drawer: Loại giải = satellite, Số người chơi = 100, Số ghế = 10, Lưu.
  2. ICM tab: set "Số người còn lại" to 3 (8 players at the table).
- **Expected:** only the input error "Số người còn lại phải là số nguyên ≥ số người ở bàn (8)". Alternatively the ALL_SEATED line only when the input is valid; AC 5 says "the results are still shown", and nothing can be shown here.
- **Actual:** the status reads `ICM không áp dụng: mọi người còn lại (3) đều có ghế (10) — …` next to the validation error, and the table has no results. It describes a state that cannot exist (3 left with 8 seated). Low impact. Valid values (10 left) behave as specified: message plus results.

### T-3 (minor, predates FIX-2, out of scope; backlog candidate): Ranges loses the painted range on any tab switch
- **Where:** `src/App.tsx:62` unmounts `RangesTab`; its state lives in `src/components/RangesTab.tsx:8`.
- **Repro:**
  1. Ranges: paint any cell (shows 0.6%).
  2. Switch to Equity, then back to Ranges.
- **Expected:** the work in progress survives a tab switch. A signed-out user has no other way to keep it, since Save needs sign-in.
- **Actual:** back to 0.0%.
- **Note:** on main it reset to the UTG preset. With B-67 the editor starts empty, so the loss is more visible. FIX-2 does not require any change here.

### Not defects (reported for completeness)
- `min-cash` in the open drawer is allowed by the AC regex (see above).
- The `git status` of the worktree shows `bench/*.mjs|ts` modified and `qa/reports/FIX-2-perf/` untracked. These belong to the parallel perf agent, not this tester.
- `qa/reports/B-3/tester-mobile-390.png` and `qa/reports/B-6/tester-mobile.png` were overwritten by b3-tester / b6-tester and restored with `git checkout`.

## Test and script changes verified (spec "deliberate removals")
- `tests/b5-simplify.test.ts:83` now expects `'ghế 3: BB → SB (BB không open-shove)'`.
- `tests/tb-rng.test.ts:108` has the conditional RNG_RULE.
- `tests/fixtures/rangeStrings.ts` exists.
- Deleted as specified: `qa/scripts/b1-verify-probe.cjs`, `fixer-round1-ui.cjs`, `pc-presets.ts`.
- `pc-misc.ts` keeps only the matrix part.
- The RFI references are gone from b3 / b6 / ux1-explore; the smoke `RFI` hits that remain are the new "no RFI" assertions and Study Preflop labels.
- `SessionReport.tsx:115` reads `Không có lỗi nào mất hơn {EV_TIE_BB}bb trong phiên này.`

## New tests and scripts
- **`tests/fix2-edge.test.ts`** (19 tests, all passing, typechecks under `tsconfig.tests.json`):
  - **pctShare:** just below the threshold (0.0000499999, 1e-300, `Number.MIN_VALUE`), d = 0 / 3, and negative or -0 values never reading `<`.
  - **allSeated:** every non-satellite event type at 2 left; the seats / seats + 1 boundary; NaN players left; the message text.
  - **Drill config, every table size × every drill stage:** a config error appears iff the stage settings are allSeated. Every stage that passes config never generates an allSeated spot (40 seeds each).
  - **titleStack:** call-node effective stack, open node with the shortest hero, `perSeat` false, fractional formatting.
  - **HU hero labels:** BB on open and SB on call each give exactly one reason.
  - **fieldRows:**
    - three-way merge (chip-weighted mean, `chipShare`, members);
    - empty groups and `groupMerge = -1`;
    - non-adjacent merge;
    - monotonicity, pool conservation and count conservation on 9 fixtures (500 / 1,000 / 3,000 entries × mid / near bubble / bubble).
  - **RNG_RULE('call').**
  - **Worst list:** excludes a NaN loss and a Best grade with a big loss; keeps 0.050001.
- **`qa/scripts/fix2-tester-explore.cjs`:** the headless exploration above (sections A–I). Run: `node qa/scripts/fix2-tester-explore.cjs http://localhost:4173/`.
- **`qa/scripts/fix2-tester-probe.cjs`:** probe for the Study title with per-seat stacks and the ICM tab at 11 / 10 / 3 / 2 left (T-2).
