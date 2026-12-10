# QA P3-1b tester report (B-43: shipped preflop grid + instant stack switching)

Worktree `/home/user/wt-P3-1b`, branch `feat/P3-1b-preflop-grid` @ `dcc20e0`, grid `df9ff312dc`. Preview on :4173 (stopped afterwards).
I made no changes under `src/`. The B-6 screenshot that `b6-tester.cjs` overwrote was restored with `git checkout`.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass: 46 files, 798 tests, including the new `tests/p3b-edge.test.ts` (39 tests) |
| `npm run build` | pass. `dist/preflop/` holds 189 files. `PreflopStudy` chunk is 17.39 kB, 7.32 kB gz |
| `qa/scripts/smoke.cjs` | pass, 141/141 |
| `qa/scripts/b6-tester.cjs` | pass, 78/78 |
| `qa/scripts/ta-tester.cjs` | pass, 42/42 |
| `qa/scripts/tb-tester.cjs` | flaky. The first run had 87/88 (T-5). Two reruns passed 56/56 and 68/68 |
| `qa/scripts/p3-tester.cjs` | pass, 31/31 |
| `qa/scripts/p3b-tester.cjs` | pass, 27/27 |
| Grid matrix: 5 tables × 3 antes × 3 opens = 45 combos, 7 stacks each | pass. Every combo loads the correct file with the badge "Dữ liệu tính sẵn" and no off-grid notice. All 189 distinct files were requested. bb1/none families never requested `Nmax` files and classic never requested `ring` |
| Stack switching after prefetch (270 switches) | pass. Median 70 ms, p95 113 ms, max 150 ms. No "Đang giải" status. 169 cells every time |
| Off grid: open 2.3 / 3, BB ante 1.2 / 0.5, classic 0.1 / 0.15 | pass. Notice shown, 1a slider 15–60, no "Stack khác", badge "Giải trực tiếp", no grid fetch |
| Typed `1.0` (BB ante) / `0.12500` (classic) | pass, both stay on the grid |
| PKO default / ICM bubble notices | pass. The chipEV notice is shown and the grid is still served. Freezeout early shows no notice |
| "Stack khác" with in-grid and out-of-grid values | pass, plus one minor issue (T-3) |
| Failed fetch (abort) | pass. Note "Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp." The fetch is retried |
| Fetch that never answers | **fail (T-1)** |
| Corrupted / stale files (10 variants) | pass. All fall back with a note; details below and T-6 |
| Offline after the first load | pass. Prefetched stacks still load from the grid and another family falls back with the "fetch" note. T-4 |
| Rapid switching (clicks, slider sweep, opener select) during loads | pass. The last choice wins and no status gets stuck |
| On-demand solve, then a grid stack straight away | pass, plus a minor issue (T-2) |
| Mobile 390 px | pass: no overflow, "Stack khác" wraps below the quick buttons, tap shows the detail. Minor T-7 (badge width) |
| Other tabs | pass. No `/preflop/` fetch before Preflop Study is opened and no fetches from other tabs |
| Console errors / page errors | none in any scenario. Fallbacks log a `console.warn` only |

## Findings (prioritized)

### T-1 (major): a grid fetch that never answers blocks the Preflop view with no way to cancel
- **Where**
  - `src/lib/worker.ts:50`: `fetchFile` is a plain `fetch` with no timeout or abort.
  - `src/lib/preflopService.ts:60` awaits it.
  - `src/components/PreflopStudy.tsx:102-104`: the grid busy state deliberately has no Huỷ.
  - `src/lib/compute.ts:72`: one request per channel, so later requests queue behind it.
- **Repro** (`node qa/scripts/p3b-tester-explore.cjs http://localhost:4173/ hang`)
  1. Route `**/preflop/**` so that `…-s25.json` never gets a response (a stalled connection).
  2. Open Study → Preflop 15–60bb.
  3. After 8 s the status still reads "Đang tải dữ liệu tính sẵn…". There is no Huỷ, no Solve and no results.
  4. Click stack 40 (another file, not stalled). After 5 s the title is still empty and the status unchanged: the 40bb request is queued behind the stalled one.
  5. Leaving the view and coming back does not unblock it.
  6. Only an off-grid setting (open 2.3) brings back a Huỷ, which shows as "Đang giải…" without progress. Otherwise only a page reload recovers.
- **Expected:** §8.4 says a fetch failure falls back to an on-demand solve with `gridNote: 'fetch'`. A stalled load should end the same way, for example after a timeout of a few seconds (`AbortSignal.timeout`) that rejects into the existing `'fetch'` path. Alternatively, a cancel control should exist.
- **Actual:** the view stays busy until the browser's own network timeout (minutes), and every later preflop request waits behind it.

### T-2 (minor): a grid stack queued behind a running on-demand solve shows "Đang tải dữ liệu tính sẵn…" with no Huỷ
- **Where:** `src/components/PreflopStudy.tsx:102`. The test `busy && gridStack && !progress` is true while the request is only waiting. The progress of the superseded solve is suppressed in `compute.ts:59`.
- **Repro** (`node qa/scripts/p3b-tester-queue.cjs http://localhost:4173/`)
  1. 9-max, BB ante, open 2, hero UTG.
  2. "Stack khác" 57 → Giải 57bb.
  3. 300 ms later, click 50.
- **Expected:** the label matches what is happening, i.e. a wait behind a solve, and Huỷ is still offered while a solve occupies the worker.
- **Actual:** "Đang tải dữ liệu tính sẵn…" with no Huỷ for ≈ 1.1 s here, until the 57bb solve finishes. The wait grows with the solve: an 8/9-max UTG solve at 2,000 iterations can take several seconds on a slow device. The spec's reason for dropping Huỷ ("the load is sub-second") does not hold in this state.

### T-3 (minor): from an off-grid "Stack khác" stack, the slider cannot return to the grid stack its thumb already shows
- **Where:** `src/components/PreflopStudy.tsx:170-171`. The thumb's value is `nearestGridStack(27)` = 2 (25bb), so dragging or clicking to the 25 position fires no `onChange`.
- **Repro**
  1. 8-max default settings.
  2. Stack khác 27 → Enter. The solve finishes and the label reads "27 bb (giải trực tiếp)" with the thumb at "25 bb".
  3. Set the slider to position 2 (25). The label still reads "27 bb (giải trực tiếp)".
  4. ArrowRight goes to 30, so the arrow keys do work.
- **Expected** (§8.5): "moving it returns to grid stacks". Choosing the 25 position should load 25bb.
- **Actual:** no change. The user has to use the quick button 25.

### T-4 (minor): after a fetch fallback, that spot stays "Giải trực tiếp" with the "(mạng?)" note for the rest of the session, even once the network is back
- **Where**
  - `src/lib/preflopService.ts:112-115`: the fallback solve is cached under the canonical key, and the LRU is checked before the grid (`:99-100`).
  - `src/components/PreflopStudy.tsx:45`: the main-thread `lru(8)` keeps the answer, including `gridNote`.
- **Repro** (`… offline`)
  1. Load the default spot and go offline.
  2. Switch ante to none. This falls back with the "fetch" note, as expected.
  3. Go back online and click 15. It loads from the grid.
  4. Click back to 40, the offline spot. It shows `{"src":"Giải trực tiếp","note":1}`.
- **Expected:** AC 10 says "the failed fetch is not cached (the next request fetches again)". For the same spot I would expect a retry once the network is back. At least, a stale "mạng?" note should not persist.
- **Actual:** the on-demand answer (same model, similar accuracy) is shown with the network note until it is evicted. Low impact. The existing unit test only covers "another opener of the same file".

### T-5 (minor, not caused by this branch): `tb-tester.cjs` check "report: the timeout shows as "hết giờ: …" in the worst list" is flaky
- **Where:** `qa/scripts/tb-tester.cjs:196-197`.
- **Repro:** run `node qa/scripts/tb-tester.cjs http://localhost:4173/` several times. One run in three failed (87/88). The two reruns passed.
- **Cause:** the drill spots are random, so the timed-out spot does not always rank in the worst list. This branch makes no drill changes. The fix belongs in the script: assert on a deterministic spot, or relax the check.

### T-6 (minor / observation): file-level failures are classified inconsistently
- **Where:** `src/lib/worker.ts:50` (`r.json()` sits inside `fetchFile`) and `src/lib/preflopService.ts:58-63`.
- **Repro** (`… corrupt`): serve a truncated body, or an HTML 200 page from an SPA fallback, for `pf-bb1-ring-o2-s25.json`.
- **Expected:** both are "file is bad" cases.
- **Actual:** both show "Không tải được dữ liệu tính sẵn (mạng?)", which points at the network. Bad base64, a wrong format, a file for another game, a row over 200 units, empty openers and `n = 100` all show the "stale" note. All variants still fall back correctly with no console errors.
- **Observation:** a tampered file whose bytes stay valid (open-row bytes zeroed) is served silently as "Dữ liệu tính sẵn", because the files carry no checksum. This is acceptable given the content-hashed immutable path. I note it only for completeness.

### T-7 (minor, cosmetic): the badge width changes between its two texts
- **Where:** `src/components/preflop.css:5`, `min-width: 8.5em`.
- **Repro:** at 390 px (desktop uses the same font), measure `.pf-source` with "Dữ liệu tính sẵn" (105.1 px), then press Giải 27bb ("Giải trực tiếp", 102 px).
- **Expected** (B-43 UI notes): "No layout shift when the badge text changes".
- **Actual:** the width differs by 3 px. The badge is the last inline item, so nothing visible moves except the badge edge. A slightly larger `min-width` (≈ 9em) would cover it.

### T-8 (minor / UX): the results panel jumps on every instant stack switch
- **Where:** `src/components/PreflopStudy.tsx:101-111`. The status row is empty when idle and holds a status line during the ≈ 70 ms grid load.
- **Repro:** `node qa/scripts/p3b-tester-shift.cjs http://localhost:4173/`. The `.pfs-results` top on a 25→40 switch goes 471 → 507 → 490 → 471 px at 1280 px wide; at 390 px it goes 850 → 886 → 869 → 850.
- **Note:** CLS is reported as 0 only because the shift happens within 500 ms of the click.
- **Expected:** "instant" switching without visible flicker. For example, reserve the row height, or show the grid-load status only after ~150 ms.
- **Actual:** a 17–36 px down-and-up jump on each switch.

## Details of explored behaviour (no defect)
- **Matrix:** 315 requests for 189 distinct files. The repeats are ring files fetched again after file-LRU(32) eviction caused by my traversal order (all 45 combos in one session). This is expected; Vercel's immutable header makes repeats cache hits.
- **Corrupt variants** (badge / note):
  - truncated JSON: solve / fetch
  - base64 −8 chars: solve / stale ("data too short")
  - format 2: solve / stale
  - s40 content for s25: solve / stale ("file holds another game")
  - byte 255: solve / stale ("row over 200 units")
  - HTML 200: solve / fetch
  - empty openers: solve / stale
  - bad base64: solve / stale (atob error)
  - `n = 100`: solve / stale
  - zeroed but valid bytes: grid, silent
- **"Stack khác" input matrix:**
  - Disabled: 15, 25, 60, 14, 61, 0, -27, 27.5 and 1e3. The browser rejects typing "abc" into the number field.
  - Enabled: 27, 27.0, 2.7e1, " 27", 16 and 59.
  - Enter works. Huỷ on an on-demand solve shows Solve again, and the next grid stack loads from the grid after the worker restart.
  - 45bb carried over to 6-max stays on demand with the "(giải trực tiếp)" label. On off-grid settings the label has no suffix, as specified.
- **Rapid:** 10 quick-button clicks during the first load end on the last one (40bb, grid). A 14-step slider sweep on a cold family (9-max classic open 2.5) ends on 60bb from the grid. Rapid opener changes end on BB vs UTG.
- **Offline:** prefetched stacks of the family load from the grid with no "Đang giải". The settings drawer is a lazy chunk, so it fails offline unless it was opened before. That behaviour predates this branch.

## New tests: `tests/p3b-edge.test.ts` (39 tests, all pass)
- **`decodeOpener` malformed input (19 cases):**
  - null, string or array input; missing solver; quant 100; non-numeric buildTarget; missing game or ante; `n = 1`; stack 0;
  - openers not an array or containing null; kFile out of range, negative or fractional; NaN iterations; missing decodedExploitability; non-string or empty data.
  - Each must throw an `Error` that is not a `TypeError`.
  - Also checked: a ring file decodes k = 0..7 and rejects k = 8, and a foreign gridId argument is rejected.
- **Reach-sparse masks of the shipped files** (all files at 25 and 60bb, every opener): `vsJam` / `vsRaise` are never masked (the §8.8 deviation); seats at or before the opener have no rows; the `vsResponderJam` mask equals exactly the classes whose quantized open-raise is 0.
- **Grid membership:** values a float computation can produce (2.2 + 1e-12 is off, 0.1 + 0.025 classic is on, 25.000001 is off); none with an amount, bb 0.125 and classic 1 are off; tables 3–5 are off; the HU file is "hu" for all antes; file names use `String(x)`.
- **Canonical keys:** canonicalizing twice is a no-op; HU and classic are the identity; the SB opener key is shared by 6/7/8/9-max but not by HU; remap is the identity at 9-max.
- **Loader:**
  - two concurrent openers of one file share one fetch;
  - another-stack and ring-for-classic files are rejected as stale;
  - a failed prefetch is not cached;
  - off-grid settings and stacks never fetch;
  - an invalid opener throws before fetching;
  - 6-max prefetch requests ring files in order;
  - a 7-max answer has 7 labels and 7 per-seat arrays.
- **UI helpers:** `otherStack` (whitespace, "27.0", negatives, 1e3, NaN, Infinity, every grid stack); `nearestGridStack` (midpoints go to the smaller stack, out-of-range values clamp).

## Scripts and artifacts
- `qa/scripts/p3b-tester-explore.cjs`: sections matrix, offgrid, other, hang, corrupt, offline, rapid, mobile, tabs. Run it as `node … <base> <sections>`.
- `qa/scripts/p3b-tester-queue.cjs` (T-2) and `qa/scripts/p3b-tester-shift.cjs` (T-8).
- `qa/reports/P3-1b/tester-mobile-390.png`: new screenshot from the mobile section.
