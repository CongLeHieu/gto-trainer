# T-A tester report: T-2 difficulty levels + T-4 session report / "Drill lại"

Worktree `/home/user/wt-T-trainer`, branch `feat/T-trainer-phase2` (HEAD `cad641f`), preview on port 4173 (now stopped). Read-only on `src/`; I did not commit anything.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before my tests) | pass, 524/524 (32 files) |
| `npm test` (with `tests/ta-edge.test.ts`) | pass, 544/544 (33 files) |
| `npm run build` | pass. `DrillTab` chunk is 32.09 kB / 12.85 kB gz in Vite units, which is 12.55 KB in bench units, against a 12.6 KB budget (see I-1) |
| `qa/scripts/smoke.cjs` | pass, 131/131, no console errors |
| `qa/scripts/b6-tester.cjs` | pass, 79/79 |
| `qa/scripts/ta-tester.cjs` | pass, 41/41 |
| New `qa/scripts/ta-tester-explore.cjs` (manual exploration) | 44/45. The one FAIL is finding T-1 |
| Level promotion and demotion from seeded localStorage | pass |
| Report with 0, 1 and many decisions | pass |
| Replay: full run, cancel mid-replay, level change and config change mid-replay | pass, with T-1 |
| Keys with the report open | pass |
| Mobile 390 px | pass, no horizontal overflow |
| Other tabs unaffected | pass |
| Console errors / pageerror | none |

None of the acceptance criteria (AC 1–10) failed in the browser, and no unit test fails. AC 7 signed in (DB path) was only checked at unit level (`tests/t4-db.test.ts` mocks Supabase). I did not run a real signed-in session.

## Findings (prioritised)

### T-1 (minor): a replay that is cancelled or replaced mid-run disappears without a result line
- **Where:** `src/components/DrillTab.tsx:205-211` (`stopRun` sets `rp = null`). The result line is only written in `show()` at `DrillTab.tsx:179-182`, when the first normal spot is shown.
- **Repro (cancel):**
  1. Seed `gto.drillHistory:anon` with a session of 3 mistakes. Open its "Báo cáo" in the history panel and click "Drill lại 3 lỗi này".
  2. Answer item 1/3, then press Space and click "Huỷ" while item 2 is loading.
  3. Click "Thử lại".
- **Repro (config change):**
  1. Do step 1 above and answer item 1/3.
  2. Change "Giai đoạn" and click "Áp dụng & chia lại".
- **Expected:** the session panel shows a result for the part already done, such as "Drill lại xong: g/1 Best/Correct." (or a note that the replay stopped). Alternatively "Thử lại" resumes the replay queue.
- **Actual:** normal drilling continues. The replay banner is gone and no "Drill lại xong" line appears, so the answered replay item is only visible in the report under "Drill lại". Reproduced in `ta-tester-explore.cjs` scenarios S7 and S8.
- **Spec:** silent here. It only says that starting a replay aborts the current run. Changing the level mid-replay works: the replay continues at 2/3 (S8).

### I-1 (info, perf): `DrillTab` chunk is at 99.6% of its gzip budget
- **Where:** the `bundle.DrillTab.js.gzip` result in `qa/reports/T-A/bench-results.json`.
- **Detail:** the bench measures 12.55 KB against the 12.6 KB budget; Vite prints the same chunk as 12.85 kB because it uses 1000-byte units. It is within budget, but only 50 bytes are left, so the next DrillTab change (T-B levels 3–4) will probably exceed it. This is for the performance engineer; nothing is broken.

### Not reproduced (code-read only, not reported as bugs)
- **Replay counter after a skip:** `DrillTab.tsx:196` numbers items as taken from the queue, including skipped ones. If item 1 were skipped, the first banner would read "Drill lại lỗi 2/3". I could not force a worker "no report" result in the browser to confirm this.
- **PKO record replayed under non-PKO settings:** checked with a probe. It rebuilds with the recorded bounties: `drillStageSettings` sets the event type to PKO for a PKO config. This is fine.

## Exploration detail (`qa/scripts/ta-tester-explore.cjs`)
- **S1:**
  - With 29 Best answers seeded at Cấp 1 (Tự động on), the 30th answer promotes to Cấp 2.
  - The banner text and `role=status` are exact. The banner stays through Space and disappears after the next answer.
  - The select shows 2, the window resets to 0/30 and the stored state is `{level:2, window:[]}`.
  - The next hand is recorded with `level: 2`, and the max-level line is shown.
- **S2:**
  - With 14 Mistakes seeded at Cấp 2, the 15th answer demotes to Cấp 1 with the exact demotion banner.
  - Across two runs, the next 6 hands were `call,open,open,open,open,open` and `open×6`. That is at most one stale call spot, within the accepted 3.
- **S3:** with Tự động off, the level stays at Cấp 2 and the window becomes 15/30 with the "Tự động đang tắt" note. Turning auto on does not change the level by itself; the next counted answer demotes.
- **S4:**
  - Under Tự chọn, Tự động is disabled and the "Tay khó" slider and node checkboxes are enabled. There is no progress line, and "Báo cáo phiên" is disabled with 0 decisions.
  - The record has `level: null`, the window does not change, and the report has a "Tự chọn" group.
  - A report with 1 decision shows 0 phút, and every breakdown sums to 1.
  - The no-mistakes path shows the exact line and no "Drill lại" button.
  - The open current-session report updates live. "Phiên mới" closes it.
- **S5:** if the hand was shown at Cấp 1 and the level is switched to Cấp 2 before answering, the record keeps `level: 1` and does not count toward the Cấp 2 window.
- **S6:**
  - A past session (signed out) with 72o 2.5, AA 9 and KK 8 lists the worst mistakes as AA, KK, 72o, with "3 quyết định · 2 phút".
  - "Drill lại 3 lỗi này" gives banners 1/3 AA, 2/3 KK, 3/3 72o, then "Drill lại xong: 2/3 Best/Correct.".
  - 3 records were saved with `replay: true` and no `level`; the adaptive window was untouched. The "Theo cấp độ" table shows "Drill lại 3".
  - With focus on "Đóng báo cáo", F still answers, and Space activates the button natively (it closes the report and does not deal the next spot). This matches the CONTROL guard.
  - `ta-tester.cjs` covers Space and S with the report heading focused.
- **S9 (mobile 390 px):** the level banner, the progress line and a past report with the worst-mistakes table all render with no document overflow, and no element sticks out outside `.scroll-x`.
- **S10:** switching through every tab after drilling (Trainer, Study, Ranges, Equity, Push/Fold 8–9 người, ICM) gives no errors.

## New tests added
`tests/ta-edge.test.ts` has 20 tests, all passing:
- **`sessionReport`:**
  - Postgres `timestamptz` strings (`+00:00`, trimmed microseconds) give the correct start, end and minutes.
  - An unparseable `created_at` never produces NaN minutes.
  - A single decision gives 0 minutes and groups of 1.
  - `worstN = 0` lists nothing, and Correct with a positive EV loss is excluded.
  - Dedupe keeps the oldest on equal loss, and different bounties count as different spots.
  - Open from the BB, or a call with opener = hero, shows as "Không rõ".
  - Level groups: replay wins over level, and a level of 3 or `"1"` (string) is unknown.
- **`replaySpot`:**
  - Stacks exactly at MIN_BB / MAX_BB are accepted.
  - n = 2 rebuilds on a heads-up table; n = 3 (hero 0 and 1) and n = 5 rebuild with n seats.
  - Replaying a replay is idempotent: same stacks, ante, bounties, players left, field size and class.
  - The `hard` flag is copied when recorded and absent otherwise.
  - More invalid summaries return null without throwing: string stacks, out-of-range stacks, zero or infinite bounties, fieldSize 0 or 1e9, playersLeft out of range, negative or NaN ante, non-integer hero, unknown stage.
- **Levels:**
  - `clearClasses` boundaries: 0.02 and 0.98 are included, 0.0201, 0.9799 and NaN are excluded.
  - Cấp 1 dealing is weighted by combos (AA : AKo ≈ 1 : 2).
  - `levelConfig` does not mutate the config, and Cấp 2 keeps a call-only config.
  - `adaptStep`:
    - does not mutate its input;
    - ignores a level stored as a string, and excludes `replay === true` answers;
    - keeps a sliding window of 30 with auto off;
    - accuracy alone drives demotion: 61 stays, 59 demotes. Exactly 60 depends on floating-point sums, so I did not assert it.
  - `parseLevelState`: 12 more malformed inputs fall back to the default (`null`, `[]`, string `v`, level 0 / 1.5 / `"1"`, missing level, `1e400`, a null entry, an object window). A valid `level: null, auto: false` state round-trips, and a 31-entry window is trimmed to its last 30.

## Scripts
- `qa/scripts/ta-tester-explore.cjs` (new): runs scenarios S1–S10 above. Usage: `node qa/scripts/ta-tester-explore.cjs [baseUrl]`.

## Housekeeping
- Running `b6-tester.cjs` overwrites `qa/reports/B-6/tester-mobile.png`. I restored it with `git checkout` so the run leaves no change.
- The preview server on port 4173 is stopped.
