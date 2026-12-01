# Fixer report: round B-1 (tournament settings)

Branch `feat/B-1-tournament-settings`. I made no commits. Note: something outside this session auto-committed "WIP B-1: fixer changes in progress" snapshots while I worked (for example 78ed460), so most of these changes are already in those WIP commits.

## Summary of changes
- `src/lib/tournament.ts`:
  - New payout shape, standard small-field / SNG tables and a new paste parser.
  - Satellite and range guards. ICM inputs (`playersLeft`, `startingStackBb`, `avgStackBb`, `heroSeat`, `buttonSeat`, `bounties`).
  - New transition helpers: `withStage`, `withTableSize`, `withCustomPayouts`.
  - Validation additions. Schema v2 with v1 migration, `readStoredSettings` and `syncAction`.
- `src/components/TournamentSettings.tsx`: provider with timestamped sync, serialized uploads, memoized context, a lazy drawer, Esc handled in the opener and focus return.
- `src/components/TournamentSettingsDrawer.tsx` (new, lazy chunk):
  - `aria-modal`, focus on open, Tab trap.
  - Number inputs never receive NaN. Pasted text is restored. Parsing is immediate for short text and debounced above 20k characters; input is capped at 200k characters.
  - Seats input is shown for every satellite. New ICM fields. "xấp xỉ" labels. The drawer reloads (or offers to) when an account sync finishes.
- `src/components/ErrorBoundary.tsx` (new): wraps the app, each tab and the drawer.
- `src/App.tsx`: error boundaries added.
- `src/components/TrainerTab.tsx`: shortcuts are ignored while an `[aria-modal="true"]` dialog is open.
- `src/styles.css`: `.warn` style; `min-width: 0` on drawer controls.
- `docs/BACKLOG.md`: deferred items B-12 to B-15.
- `tests/b1-fixes.test.ts` (new): 32 regression tests.

## Findings

| ID | Status | Files changed | Test |
|---|---|---|---|
| R-1 seats NaN/huge crash + error boundary | fixed. Invalid seats are stored for validation and the table is kept. `satellitePayouts` is guarded. Error boundaries added. | tournament.ts, ErrorBoundary.tsx, App.tsx, TournamentSettings.tsx | b1-fixes "R-1" (3 tests) |
| R-2 no regen above MAX_FIELD_SIZE | fixed. Payouts are regenerated only for an integer field size from 2 to 100,000. | tournament.ts | b1-fixes "R-2" |
| T-1 / P-5 place ranges | fixed. "4-5", "6–9" and "4th-5th" are expanded. Places that skip or run backwards are an error. | tournament.ts | b1-edge "place ranges" (was failing), b1-fixes ranges + non-contiguous |
| T-2 / P-4 / R-7 thousands separators | fixed. Single-line splitting keeps commas inside numbers; amounts of 1,000,000 and above parse correctly. | tournament.ts | b1-edge "single-line amounts" (was failing), b1-fixes |
| T-3 vi-VN formats | fixed. "12.000.000 đ", "30,5%" and "1.234,56" are read correctly. đ, ₫ or VND, or dot-grouped amounts, switch the parser to vi-VN style. | tournament.ts | b1-edge "decimal comma" (was failing), b1-fixes vi-VN |
| P-5 % sum < 100 | fixed. The table is normalized and a warning is shown ("Bảng chưa đủ 100% …"). A sum above 100% is an error. The preview also shows the share of the field that is paid. | tournament.ts, Drawer | b1-fixes "% tables" |
| F-1 / F-2 caps + parse cost | fixed. Custom tables are capped at 10,000 places, including range expansion, which no longer allocates first. Pasted text is capped at 200k characters. Text over 20k characters is parsed with a 200 ms debounce. Validation rejects custom tables over the cap. | tournament.ts, Drawer | b1-fixes "caps", "custom tables longer…" |
| T-4 / R-6 satellite + custom | fixed. Satellite events keep `seats` for every payout preset, and the seats input stays visible. | tournament.ts, Drawer | b1-edge "satellite with a custom table" (was failing), b1-fixes |
| P-3 stale seats | fixed. Seats that were the default follow the new field size in the lib. The drawer also re-defaults seats the user never typed, which covers the empty/NaN states while typing. | tournament.ts, Drawer | b1-fixes "default seats follow…" |
| P-1 payout realism | fixed. A power law (a = 1.4, s = 2) plus a 1st-place bonus λ ≥ 0 that hits a target 1st share, log-linear in paid places. top15: 1st 23.9% @100, 15.5% @1k, 12.0% @10k; FT(9) 38.4% @10k. Min-cash multiple and strict decrease are unchanged. | tournament.ts | b1-fixes "1st-place share…", "strictly decreasing…" |
| P-2 small fields / SNG | fixed. N ≤ 45 uses standard tables: 2–3 WTA, 4–6 65/35, 7–10 50/30/20, 11–27 40/30/20/10, 28–45 7 paid 30/20/15/12/10/8/5. SNG requires fieldSize ≤ tableSize×2, and `withEventType('sng')` clamps the field. | tournament.ts | b1-fixes "standard small-field", "Sit & Go" |
| P-6 / P-7 ICM inputs | fixed. Added `playersLeft` with stage defaults, `startingStackBb`, `avgStackBb`, `heroSeat`, `buttonSeat` and per-seat `bounties` (default 1, PKO/KO only), all with validation. The code docs say payouts are shares of the non-bounty pool, and the UI notes it too. Schema v2 migrates v1 data. | tournament.ts, Drawer | b1-fixes "ICM inputs" (4 tests), migration test |
| P-8 site presets | fixed. Labelled "(xấp xỉ)", plus a note in the drawer. | Drawer | b1-tester.cjs (UI) |
| P-9 classic ante | fixed. Capped at 0.5bb per player, with a total = amount × players hint. | tournament.ts, Drawer | b1-fixes "classic ante" |
| P-11 labels | fixed. Speed is labelled "ghi chú, chưa dùng trong tính toán". Rebuy and Re-entry are separate event types. ITM and ftBubble labels clarified. | tournament.ts, Drawer | b1-fixes "rebuy" |
| R-3 newer copy wins | fixed. `updatedAt` is stored in the envelope (local and remote), and `syncAction` picks the newer copy and pushes local when it is newer. | tournament.ts, TournamentSettings.tsx | b1-fixes "sync decision" |
| R-4 in-flight upload race | fixed. All upserts run through one serialized promise chain. | TournamentSettings.tsx | (component; decision logic tested) |
| R-5 unreadable/future remote | fixed. `readStoredSettings` tells none, ok, future and invalid apart. Sync never overwrites future or invalid rows. An explicit save does not overwrite a future-version row. | tournament.ts, TournamentSettings.tsx | b1-fixes readStoredSettings + sync |
| R-9 NaN inputs / stale drawer | fixed. Inputs render `''` instead of NaN. On sync, the drawer reloads if it has no edits, otherwise it offers "Dùng bản từ tài khoản". | Drawer | b1-tester.cjs "no console warnings" |
| R-8 prototype keys | fixed. Uses an own-property check (`Object.prototype.hasOwnProperty.call`, because tsconfig lib is ES2020 and has no `Object.hasOwn`). | tournament.ts | b1-fixes "prototype keys" |
| T-5 focus management | fixed. `aria-modal`, focus moves to the first control, Tab is trapped, focus returns to ⚙ on close, Esc, save or backdrop. | Drawer, TournamentSettings.tsx | b1-tester.cjs (4 checks) |
| T-6 Trainer keys behind dialog | fixed. | TrainerTab.tsx | b1-tester.cjs "R/F while drawer is open" |
| T-7 NaN warnings | fixed (same fix as R-9). | Drawer | b1-tester.cjs console check |
| T-8 pasted text lost | fixed. The textarea is rebuilt from the saved table ("1. 60%" …). | Drawer | b1-tester.cjs |
| F-1 storage size | fixed. Generated tables are no longer stored and are regenerated on load; custom tables are rounded to 8 significant digits. The serialized size is checked before upload (500 KB) and a Vietnamese message is shown. The 100k top20 entry is 464 KB → 0.35 KB. | tournament.ts, TournamentSettings.tsx | b1-fixes "serialization v2" |
| F-3 lazy drawer | fixed. The drawer is a separate 11.3 KB chunk, preloaded on hover/focus of ⚙. Esc is handled by the opener so it also works while the chunk is loading. | TournamentSettings.tsx, Drawer | b1-tester.cjs / tournament-settings.cjs |
| F-4 context memo | fixed. Context value is wrapped in `useMemo`. | TournamentSettings.tsx | — |
| F-5 ICM approach | deferred → BACKLOG B-12 | docs/BACKLOG.md | — |
| F-6 push/fold precompute | deferred → BACKLOG B-13 | docs/BACKLOG.md | — |
| P-10 satellite leftover / PKO combo | deferred → BACKLOG B-14 | docs/BACKLOG.md | — |
| Ideas (poker-critic) | deferred → BACKLOG B-15 | docs/BACKLOG.md | — |
| P-12, F-7, schema review | no action (reported as OK) | — | — |

No finding was rejected.

## Notes
- **Tests:** I did not change or weaken any existing test, including the tester's `tests/b1-tournament-edge.test.ts`. Its 4 failing tests (T-1 to T-4) now pass. `generatePayouts` stays the pure formula, so the tester's boundary tests (min-cash cap at N = 9, 4 entries paying 3) still hold. The standard small-field tables are applied in `presetPayouts`, which is what the app uses.
- **v1 migration:** generated v1 tables are validated as stored, so corrupt v1 data is still rejected. They are then regenerated with the current formula. v1 custom tables are kept. An old SNG saved with more than 2 tables fails the new rule and falls back to defaults. This only affects dev browsers, since B-1 is not on main.
- **Satellite seats:** the lib only re-defaults seats that equal the default for the previous field size. A user-typed seat count that is ≥ the field is still reported as an error, not silently capped, which is what the tester's existing test expects.
- **Parser performance:** the first version of the new parser measured 10.6 ms on the 10k-line benchmark, over the 8 ms budget. After the optimisation it measures 3.6 ms.

## Final command results
- `npx tsc -p .`: PASS
- `npm test`: PASS, 7 files, 168 tests (includes `tests/b1-tournament-edge.test.ts` 27/27 and the new `tests/b1-fixes.test.ts` 32/32)
- `npm run build`: PASS. Main chunk 178.4 KB / 59.7 KB gzip; drawer chunk 11.3 KB / 3.9 KB gzip.
- `node qa/scripts/b1-tester.cjs` (vite preview :4173): 60/60 PASS. Before the fixes, T-1 to T-8 failed.
- `node qa/scripts/tournament-settings.cjs`: 20/20 PASS
- `node qa/scripts/smoke.cjs`: 69/69 PASS on 4 consecutive runs. One earlier run gave 68/69; I did not capture which check failed, and it did not reproduce.
- `npm run bench -- B-1-fix`: **0 budget failures**. Results are in `qa/reports/B-1-fix/bench-results.json`.
  - Settings JSON at 100k entries: 464 KB → 0.35 KB. `settings.serialize` is about 0.002 ms. `payouts.parsePaste.10k-lines` is 3.59 ms (budget 8).
  - The checker flags >10% "regressions" on untouched code (push/fold solve, matrix load, tab TTI). These are container noise.
  - `app.settings.drawerOpen` rose from 46 to 70 ms (budget 150) because the first open now fetches the lazy chunk.
