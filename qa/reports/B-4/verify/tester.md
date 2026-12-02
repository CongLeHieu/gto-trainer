# B-4 final verification — tester

**READY TO MERGE: yes.** No blockers. Branch `feat/B-4-nash-chart`, nothing in `src/` changed, nothing committed.

## Summary
| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass (19 files, 348 tests) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | 97/97 pass |
| `qa/scripts/b4-tester.cjs` | 68/68 pass |
| `qa/scripts/b3-tester.cjs` | 75/75 pass |
| `qa/scripts/b2-verify.cjs` | 34/34 pass |
| `qa/scripts/b1-tester.cjs` | 60/60 pass |
| `qa/scripts/b4-verify-final.cjs` (new, see below) | 32/32 pass |

## What was checked in the browser (vite preview :4173)
- **EV-margin classification and hatched cells:** the note says "Phân loại theo EV, không theo tần suất". Hatched cells use a `repeating-linear-gradient`. The hatched and `*` cells for 9-max/no ante/UTG match the JSON (b4-tester).
- **Shipped setups:** 2/6/7/8/9-max × none / BB 1bb / classic 12.5% all load as shipped, with no compute button. The cell values match the JSON for 6–9-max. HU with a 10% classic ante (set in the settings) is also shipped.
- **No "20+\*":** I went through all 15 standard setups × every opener × push/call × every caller (384 views). There is no "20+\*" cell, and no "20+\*" or "20–20+" in any tooltip or footnote. The footnote lists the gap ranges (e.g. "A5s: ≤5, 6, 9–20+").
- **Custom ante on demand:** the button shows an estimate. Progress shows "Stack x/39, còn ≈ N giây", and Huỷ cancels it. The build keeps running when you switch views. A finished chart is saved in localStorage and is still there after a reload. A cancelled build is not saved.
- **Not blocked during a 9-max chart build:** equity took 123 ms, ICM 609 ms, and the HU solver also ran. The build was still running afterwards.
- **Caller charts:** SB vs BTN and BTN vs CO both work and match the JSON.
- **Notes:** the deep-stack note ("Trên ~12–15bb, open-raise/limp…") and the one-caller note ("tối đa 1 người call… Khác HRC/ICMIZER") are both shown.
- **Error recovery:**
  - **Blocked data chunk:** a Vietnamese error appears and there is no automatic retry (1 request in 3 s). Each "Tải lại chart" click sends exactly 1 more request. The error only shows on the failing setup (9|bb and 8|none load cleanly). Once the network is back, the chart loads and the error clears.
  - **Blocked view chunk:** "Thử lại" sends 1 request per click with no loop, and loads the view once the network is back.
  - **Blocked worker during a compute:** a Vietnamese error appears and the "Tính chart" button is enabled again. Retrying after the network is back builds the chart.
- **"Theo thiết lập giải":** the option is hidden while the view follows the settings. It appears in both selects once you override one. Choosing it restores the settings setup, and later settings changes (7-max) are picked up.
- **Mobile 390px:** no horizontal overflow, cell text fits, font is ≥ 8px, tapping a cell shows its info (b4-tester).
- **Errors:** no pageerror or console errors in any run (apart from the deliberately blocked requests).

## Failures
None.

## Observation (not a blocker)
- **T-1 (minor, UX):** if the chart worker script itself fails to load during "Tính chart", the message is "Lỗi khi giải: Worker lỗi: không tải/chạy được Web Worker. Bấm Tính chart để thử lại." It is correct Vietnamese and the retry works. But it does not use the clearer "mất mạng / trang vừa được cập nhật" text that `LOAD_FAILED` gives for chunk failures (`src/lib/workerError.ts:6`), because the worker's error text doesn't match that regex. Repro: block `/chartWorker-*.js` and the equity/pushfoldMulti chunks, use a custom ante (6-max BB 0.7bb), then click Tính chart.

## New files
- `qa/scripts/b4-verify-final.cjs`: a browser script for the checks above that b4-tester.cjs does not cover.
- No unit tests added (verification-only pass; `src/` not touched).
- Note: `b3-tester.cjs` rewrites `qa/reports/B-3/tester-mobile-390.png`. I restored it with git checkout so the tracked file is unchanged.
