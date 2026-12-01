# Tester report: round B-1 (tournament settings drawer)

I tested the working tree on branch `feat/B-1-tournament-settings`. I did not switch branches, did not change `src/`, and did not commit anything. The build was served with `npx vite preview --port 4173` and driven by headless Chromium through Playwright. The server has been stopped.

Scripts:
- `qa/scripts/smoke.cjs`: regression of all four tabs (already existed)
- `qa/scripts/tournament-settings.cjs`: the developer's B-1 check (already existed)
- `qa/scripts/b1-tester.cjs`: new. It probes the drawer: presets, payouts, paste, validation, Esc and focus, persistence, and a 390px viewport.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | PASS |
| `npm test` without the new file (5 files, 109 tests) | PASS |
| `npm test` with the new `tests/b1-tournament-edge.test.ts` | **FAIL**: 4 fail, 132 pass. All 4 failures are real bugs (T-1 to T-4). |
| `npm run build` | PASS |
| Regression `smoke.cjs`: Trainer (buttons, R/F/Space/Enter, Shift+R, counter), Ranges (presets, paint, drag, Import/Export, invalid input), Equity (default, board, 4–6 players, invalid and conflicting cards), Solver (1/2/10/20bb, the 30bb input clamps to 20, ranges widen as the stack shrinks) | PASS 69/69, 0 console errors |
| Developer check `tournament-settings.cjs` | PASS 20/20 |
| Site presets GG / Stars / WPT / Live: valid, Save enabled; WPT classic ante 0.125, 500 entries → 63 paid | PASS |
| Payout presets × field sizes 9/18/45/100/10000 (30 combinations): all valid | PASS |
| Custom field size (1, 100001, empty → error; 237 → 36 paid) | PASS |
| Custom paste: %, single line, multi-line `$1,200`, increasing table, junk, more places than players | PASS |
| Custom paste: place ranges `4-5: 10%` | **FAIL** (T-1) |
| Custom paste: single-line `$1,200, $600, $200` | **FAIL** (T-2) |
| Custom paste: decimal comma `50,5%` and vi-VN amounts `12.000.000 đ` | **FAIL** (T-3) |
| Satellite: default seats, seats ≥ field → error, 10 seats valid | PASS |
| Satellite + custom pasted table | **FAIL** (T-4) |
| Validation messages: ante > 2bb, open 6bb or empty, stacks (non-number, single stack, zero), bounty 100%, progressive 150% | PASS (all in Vietnamese, Save disabled) |
| Huỷ, Esc (also with focus in a select), backdrop click: close and discard edits | PASS |
| Keyboard: focus moves into the dialog, focus is trapped, focus returns to the button, `aria-modal` is set | **FAIL** (T-5) |
| Trainer R/F shortcuts while the drawer is open | **FAIL** (T-6) |
| Persistence across reload: all 11 fields (site, table, event, speed, custom field 777, payout, stage, stacks, open, SB, KO progressive), custom payouts 60/40, header summary | PASS |
| Garbage or future-version localStorage → defaults, no crash; "Mặc định" resets | PASS |
| No console errors or warnings in the drawer | **FAIL** (T-7, warnings only) |
| Mobile 390×844: no horizontal overflow, drawer is full width, no control overflows, Save reachable after scroll, ✕ closes, no page errors | PASS |
| Pasted text restored when the drawer is reopened | minor UX issue (T-8) |

## Failures

### T-1 (major): place ranges in a pasted payout table are silently misread
- **Repro:** open ⚙ → Trả thưởng → "Tự nhập (dán bảng)" → paste
  ```
  1: 30%
  2: 20%
  3: 15%
  4-5: 10%
  6-9: 3.75%
  ```
- **Expected:** 9 places (30/20/15/10/10/3.75×4). An explicit error would also be acceptable. Most sites print their tables with place ranges.
- **Actual:** "Đọc như số tiền, đã chuẩn hoá theo tổng — 5 giải". The table becomes 5 places, with 1st = 38.1% and min-cash ≈ 11.29× buy-in. It passes validation (decreasing, sums to 1), so it **can be saved**, and every later ICM calculation would use the wrong prizes.
- **Suspected cause:** `src/lib/tournament.ts:162`. Only the last number on each line is used, so `4-5` is never expanded. The sum is 78.75, which is not ≈100, so the table falls back to the "amounts" interpretation and is renormalized.
- **Test:** `tests/b1-tournament-edge.test.ts` › "place ranges "4-5: 10%" are expanded (or rejected), never silently mis-read"

### T-2 (minor): a single line of amounts with thousands separators is split at the comma
- **Repro:** paste `$1,200, $600, $200` on one line.
- **Expected:** 3 places: 60/30/10.
- **Actual:** "4 giải": 0.10% / 20.0% / 59.9% / 20.0%. The UI then shows the "giảm dần" error, so the table cannot be saved. The same table pasted on several lines works.
- **Suspected cause:** `src/lib/tournament.ts:160`. The single-line split `/[,\s]+(?=\S)/` runs before the `(\d),(\d{3})` thousands normalisation on line 162.
- **Test:** "single-line amounts with thousands separators"

### T-3 (minor to major; this UI is Vietnamese): decimal comma and vi-VN dotted thousands are misread
- **Repro A:** paste `1. 50,5%` / `2. 30%` / `3. 19,5%`. The parser reads 5, 30, 5, giving 12.5% / 75% / 12.5% and the error "giảm dần", which is misleading. With an input such as `50%` / `30,5%` / `19,5%`, the misread values (50, 5, 5) are decreasing, so a wrong table passes **silently**.
- **Repro B:** paste `1. 12.000.000 đ` / `2. 6.000.000 đ` / `3. 2.000.000 đ`. The error is "Mỗi giải thưởng phải lớn hơn 0", which is wrong because every value is positive: `12.000.000` is matched as `12.000` and then `000`.
- **Suspected cause:** `src/lib/tournament.ts:162`. The number regex is `\d+(?:\.\d+)?`, and the last match on the line wins.
- **Test:** "decimal comma "50,5%" is read as 50.5 (or rejected)". This test covers only repro A.

### T-4 (major): a satellite with a pasted (custom) payout table can never be saved
- **Repro:** ⚙ → Loại giải = Satellite → Trả thưởng = "Tự nhập (dán bảng)" → paste 10 lines of `1`.
- **Expected:** valid: 10 equal seats.
- **Actual:** the error "Satellite phải có số ghế (seat) nguyên ≥ 1" appears and Save stays disabled. The seats input is hidden because it only renders when the preset is `satellite`, so the user cannot fix it.
- **Suspected cause:** `src/lib/tournament.ts:235` deletes `seats` for any non-satellite preset, while `validateSettings` at `tournament.ts:283` still requires `seats` whenever `eventType === 'satellite'`. The UI at `src/components/TournamentSettings.tsx:239` explicitly offers `custom` for satellites, and `TournamentSettings.tsx:243` hides the seats field.
- **Test:** "satellite with a custom (pasted) table is valid"

### T-5 (minor, accessibility): the drawer has no focus management
- **Repro:** click ⚙. Focus stays on the header button outside the dialog. Press Tab: focus leaves the dialog straight away and reaches the controls behind the backdrop. After Esc, focus does not return to ⚙; it was on a Trainer checkbox. The dialog also has no `aria-modal="true"`.
- **Expected:** focus moves into the dialog (for example the first select or ✕), Tab cycles inside the dialog, and focus returns to the opener on close.
- **Where:** `src/components/TournamentSettings.tsx:156` (`<aside role="dialog">`), and the Esc handler at `:122`.

### T-6 (minor): Trainer shortcuts fire behind the open drawer
- **Repro:** Trainer tab, counter "Phiên này: 0/0". Click ⚙, which leaves focus on the header button. Press `R`, or focus "Huỷ" and press `F`.
- **Expected:** the modal blocks the page behind it.
- **Actual:** the counter becomes "0/1" (seen as "1/1" on another run). The hidden spot was answered and counted, and when the user is signed in it is saved to `drill_results`.
- **Suspected cause:** `src/components/TrainerTab.tsx:89`. The window keydown handler only skips text-entry targets and ignores open dialogs. This is related to T-5, since focus is never moved into the dialog.

### T-7 (minor): "NaN" console warnings when a number field is cleared
- **Repro:** ⚙ → clear "Open size (bb)". The same happens with "Mức ante" and both bounty inputs.
- **Actual:** the console warns twice: `The specified value "NaN" cannot be parsed, or is out of range.` Validation still works and shows the error. Only warnings appear, never errors or page errors.
- **Where:** `src/components/TournamentSettings.tsx:274`, `:211` and `:184` pass `valueAsNumber` (NaN) straight into `value`. The custom field-size input already guards against this.

### T-8 (minor, UX): a custom pasted table is not shown again when the drawer is reopened
- **Repro:** paste `60` / `40`, click Lưu, reload, open ⚙. Trả thưởng shows "Tự nhập" and the preview shows "2 giải · 60% / 40%", but the textarea is empty. To change one prize the user has to paste the whole table again.
- **Where:** `TournamentSettings.tsx`. The `paste` state starts as `''` instead of being built from `initial.payouts`.

Related observation, not counted as a bug: after an invalid paste, the payouts from the previous paste are kept. The error list can then show the parse error together with stale errors from that table, for example "giảm dần".

## New tests added

`tests/b1-tournament-edge.test.ts` has 27 tests. 23 pass and 4 fail on purpose (T-1 to T-4). Following the instructions, the failing tests are not marked `it.fails`.

- `generatePayouts` boundaries: 2, 3 and 4 entries; the min-cash cap of half the pool (capped and uncapped cases); `MAX_FIELD_SIZE` for every curve (sums to 1, strictly decreasing, last place = min-cash); fractional and 0 field sizes.
- `parsePayoutTable`: CRLF, tabs, blank lines, `1st` prefixes; a single value; a single line split by `;`; whitespace only; the tolerance for reading values as percentages or fractions; exact sum of 1. Failing: single-line thousands (T-2), place ranges (T-1), decimal comma (T-3).
- Transitions: PKO→KO keeps the bounty share and resets progressive to 0; KO→freezeout drops the bounty; `withFieldSize(NaN or 1)` keeps the table; a satellite keeps its seats when the field size changes; seats ≥ field → error; serialize/deserialize round trip for every preset, as a string and as already-parsed jsonb. Failing: satellite + custom (T-4).
- Validation boundaries: ante (2 / 2.01 / classic 0 / none 0 / NaN), open size (2, 5, 5.01, NaN, invalid SB), field size (100000, 100001, Infinity), bounty (0.99/1 valid, progressive 1.01, NaN), stacks (exactly tableSize, NaN, Infinity, empty), satellite seats (2.5, 0, mismatch), payout sum tolerance ±1e-6.
- `deserializeSettings` with malformed or untrusted input (null, numbers, arrays, `settings: null/[]/'x'`, null stacks, open or bounty, string payouts, string tableSize): returns null and never throws.
- `summarize`: HU, satellite, SNG, 12,345 entries.
