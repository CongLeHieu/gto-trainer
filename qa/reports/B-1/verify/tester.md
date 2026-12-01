# B-1 final verification (tester)

**READY TO MERGE: yes.** Nothing is blocking. I found one flaky QA script (T-9, a timing race in the test script, not in the app) and two cosmetic or UX nits (T-10, T-11). None of them needs fixing before the merge.

- Branch: `feat/B-1-tournament-settings` (HEAD e08138b).
- I made no changes to `src/` and no commits.
- Running `smoke.cjs` rewrote `qa/scripts/smoke-results.json`, so that file now shows as modified.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | PASS |
| `npm test` | PASS: 8 files, 184/184 tests |
| `npm run build` | PASS. Main chunk 180.42 KB (60.64 KB gzip). Drawer chunk 10.46 KB (3.69 KB gzip). |
| `qa/scripts/smoke.cjs` (preview :4173) | PASS: 69/69 on 4 of 4 runs |
| `qa/scripts/tournament-settings.cjs` | PASS: all checks pass, no console errors |
| `qa/scripts/b1-tester.cjs` | 60/60 on 6 of 8 runs. 59/60 on 2 of 8 runs; that failure is a race in the script itself (T-9). |
| New `qa/scripts/b1-verify.cjs`: every T-/R-/P-/F- finding re-checked in the browser, plus mobile at 390px | PASS: 67/67 on 3 of 3 runs |
| New `qa/scripts/b1-verify-probe.cjs`: exploratory probes | No errors. Two nits found (T-10, T-11). |
| Console errors, pageerror, React NaN warnings (desktop and mobile) | none |

## Findings re-checked in the browser (b1-verify.cjs)

| Finding | Result |
|---|---|
| T-1 / P-5 place ranges | Fixed. "4-5: 10%" expands to 5 places. "1-2: 500 / 3-5: 200" gives 5 places at 31.3/31.3/12.5…%. A backwards range ("2-1") shows an error. |
| T-2 / P-4 / R-7 thousands separators | Fixed. "$1,200, $600, $200" reads as 60/30/10, "$1,200 $800 $500" as 48/32/20, and amounts over $1,000,000 as 50/30/20. |
| T-3 vi-VN formats | Fixed. "12.000.000 đ" reads as 60/30/10 and "50,5%" as 50.5%. |
| P-5 % totals | Fixed. A sum under 100% shows the warning "Bảng chưa đủ 100%…". A sum over 100% shows an error and disables Save. The preview shows the share of the field that gets paid. |
| T-4 / R-6 satellite with a custom table | Fixed. The seats input stays visible, and a 10-seat satellite with "1-10: 10%" saves. |
| R-1 seats crash | Fixed. Clearing the seats field or typing a huge value shows an error and disables Save, with no crash. |
| P-3 stale seats | Fixed. Default seats follow the field: 1000 → 100 entries moves seats from 100 to 10. |
| R-2 huge field size | Fixed. 999999999999 shows an error with no freeze (about 0.4 s). 100000 is accepted and gives 15000 places. |
| F-1 storage size | Fixed. The stored copy at 100k entries is 325 characters. |
| F-3 lazy drawer | Fixed. The drawer chunk is not requested at startup and loads on open. The "Đang tải…" fallback shows while it loads, Esc closes the dialog during loading, and R is blocked meanwhile. |
| T-5 focus | Fixed. `aria-modal` is set, focus moves into the dialog, 60 Tab and 20 Shift+Tab presses stay inside it, and Esc returns focus to ⚙. |
| T-6 Trainer keys | Fixed. R, F and Space are ignored while the dialog is open and work again after it closes. |
| T-7 / R-9 NaN | Fixed. Clearing field size or players left gives a validation error and no React warnings. |
| T-8 pasted text | Fixed. The textarea shows "1. 60%\n2. 40%" after a reload. |
| P-2 SNG | Fixed. Picking SNG clamps the field size. A 9-player SNG pays 50/30/20. An SNG with 1000 entries shows the error "tối đa 16 người chơi". |
| P-6 / P-7 ICM inputs | Fixed. All five inputs are present, and the bubble stage defaults players left to 151 (paid + 1). Bounty count must match stack count, and non-numeric bounties are reported. |
| P-8 / P-9 / P-11 | Fixed. Site presets are labelled "(xấp xỉ)". A 1bb classic ante is rejected and the total hint is shown. Speed is labelled as a note. Rebuy and Re-entry are separate types. |
| R-8 prototype keys | Fixed. Stored values `constructor` and `__proto__` are rejected and the defaults load. |
| Legacy key migration (simplify) | Works. The unkeyed copy moves to `:anon` and the legacy key is removed. |
| R-3 / R-4 / R-5 account sync | Not testable in the browser: the preview has no Supabase configured ("Local mode"). They are covered by unit tests in `tests/b1-fixes.test.ts` (sync decision, readStoredSettings, per-owner copies), which pass. |
| Mobile 390px | Pass. No horizontal overflow on any tab. The dialog is exactly 390 wide, no control overflows, the custom paste UI fits, the dialog scrolls, Save closes it, and there are no errors. |

## New issues (none blocking)

### T-9 (minor, QA script only): `b1-tester.cjs` check "custom payouts persist" is flaky
- **Repro:** run `node qa/scripts/b1-tester.cjs` against `vite preview --port 4173` 8 times. It failed 59/60 on 2 runs.
- **Expected vs actual:** the check reads the preview right after reload and ⚙ click. `preview()` uses `locator.count()`, which does not wait, so it reads `''` while the lazily loaded form is still mounting. The detail logged on the next line, read later, shows the correct text "2 giải · 1st 60.0% · 2nd 40.0%…".
- **App behaviour:** correct. `b1-verify.cjs` checks the same thing with a proper wait and passes every time (T-8 rows).
- **Cause:** `qa/scripts/b1-tester.cjs:24`. It became visible after simplify item 1, when the dialog shell started rendering before the lazy form.
- **Fix:** have `preview()` wait for `.payout-preview` (or for `Site preset`) before reading.

### T-10 (minor, UX): emptying the paste box keeps the last parsed table and Save stays enabled
- **Repro:**
  1. Open ⚙ and set Trả thưởng to "Tự nhập".
  2. Paste "1. 70%\n2. 30%".
  3. Clear the textarea.
- **Result:** no error is shown, Save is enabled, and the preview still says "2 giải · 1st 70.0%…". Saving stores 70/30.
- **Expected:** either an error such as "dán bảng", or the preview making clear that the previous table is still in use.
- **Cause:** `src/components/TournamentSettingsDrawer.tsx`, `parsePaste`. An empty text only calls `setPasteMsg(null)`.

### T-11 (cosmetic): the paid share rounds to "0.00%" for very large fields
- **Repro:** set the field size to 50000 and paste a 2-place table. The preview shows "trả 0.00% số người".
- **Cause:** `pct()` in `TournamentSettingsDrawer.tsx:9` shows 2 decimals below 10%. The true value is 0.004%.

## Notes
- The fixer and simplify reports list deferred items as B-12 to B-15 in `docs/BACKLOG.md`: F-5, F-6, P-10 and the poker-critic ideas. They are not part of this verification.
- Simplify reported that a signed-in reload briefly shows the anon copy or the defaults until `INITIAL_SESSION` arrives. I could not observe this without Supabase, and it is not blocking.

## Files added
- `/home/user/gto-trainer/qa/scripts/b1-verify.cjs`: 67 browser checks covering every B-1 finding, plus mobile at 390px.
- `/home/user/gto-trainer/qa/scripts/b1-verify-probe.cjs`: probes for a pending field size followed by Save, an emptied paste box, and a slow chunk with Esc and R during loading.
- No new unit tests. The existing 184 tests cover the lib fixes, and the open items are UI-only.
