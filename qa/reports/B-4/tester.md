# B-4 tester report: Nash chart view (branch feat/B-4-nash-chart)

## Summary
| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass (17 files, 326 tests, including the 13 new ones) |
| `npm run build` | pass (NashChart 7.7 KB and nash-charts 17 KB / 5 KB gz are separate lazy chunks) |
| `qa/scripts/smoke.cjs` | pass, 95/95 |
| `qa/scripts/b3-tester.cjs` (regression) | pass, 75/75 |
| `qa/scripts/b2-verify.cjs` (regression) | pass, 34/34 |
| `qa/scripts/b4-tester.cjs` (new) | 48/52; the 4 failures are T-1..T-3 below |
| Shipped charts (9/8-max × none / BB 1bb / classic 12.5%): cells match the JSON for UTG shove, SB shove and call vs BTN; opener counts and labels right; no compute button | pass |
| Colours (one colour per bin, "—" uses the cell colour), legend with 8 swatches and "*", flagged cells = gap list, hover text for flagged cells | pass |
| Hover, mouse-leave placeholder, click selection that stays and is highlighted, selection kept across opener change | pass |
| Keyboard: focus shows info, Tab moves between cells, Enter selects; aria-label "AA: 20+" | pass |
| On demand (7-max BB ante): estimate shown, button disabled while busy, progress moves (Stack n/39), another setup shows "Đang tính chart khác", shipped charts can be viewed meanwhile, Cancel works, second run took ~7.4 s, cached when switching setups and tabs | pass |
| On demand HU: computes in ~0.3 s; K2o 11.5, 72o 1.5, 32o 1 (in line with published HU Nash) | pass |
| A computation keeps running when you switch to the Multi view and back; the HU view still solves afterwards | pass |
| A settings ante of BB 0.5bb gives a 4th option that is selected and offered for computation | pass |
| Mobile 390px: no horizontal overflow, cells 23×23 px with no text overflow, value font 8 px, tapping cells works, controls stay inside the viewport | pass |
| pageerror / console errors (desktop, mobile, custom-ante page) | none |

## Failures

**T-1 (major): when the shipped-chart chunk fails to load, the error stays on screen and the chart never retries.**
Steps:
1. Block `nash-charts-*.js` (offline, or a redeploy replaced the hashed file).
2. Open the Push/Fold tab, then Nash chart. An error appears.
3. Restore the network. Switch Số người from 8 to 9.

Expected: the chart loads, or there is a way to retry. Actual: there is no grid, the error stays, and there is no retry button. The effect only depends on `[chart, shipped]`, and both are unchanged between two shipped setups.

Going 7-max then 9-max does reload the chart, but the stale error stays visible under the chart, because `err` is only cleared in `compute()`.

Suspected: `src/components/NashChart.tsx:72-80` (effect deps; `err` never reset) and `:144`.

**T-2 (minor): the load-error text points to a button that is not there.**
Same steps as T-1. The message says "Kiểm tra kết nối rồi bấm Solve để thử lại", but the chart view has no Solve button. Its button is "Tính chart", and for shipped setups there is no button at all. The compute-error text ("Bấm Solve để thử lại") has the same problem.

Suspected: `src/lib/workerError.ts:10,12`, used from `src/components/NashChart.tsx:77,86`.

**T-3 (minor): after choosing a standard ante, you cannot pick the tournament's custom ante again.**
Steps:
1. Set BB ante 0.5bb in the settings.
2. Open Nash chart. The Ante dropdown shows the 4th option "BB ante 0.5bb", which is right.
3. Pick "BB ante 1bb".

Expected: the 0.5bb option stays in the list. Actual: it disappears. The list is built from the current selection, not from `settings.ante`, and `store.ante` is never reset, so the only way back is a page reload.

Suspected: `src/components/NashChart.tsx:96`.

Notes (not bugs):
- Once the user picks n or ante inside the view, the view stops following changes made in the settings drawer. This matches the "null: follow the tournament settings" design.
- Cancelling terminates the worker, so the worker's caches are lost (this is the B-3 design).

## New tests and scripts
- `tests/b4-nash-chart-edge.test.ts` (13 tests, all pass) covers:
  - `chartRow`: NaN frequencies, a frequency exactly at the threshold, a class missing only at the smallest grid stack, one played only at the top stack.
  - `formatChartValue`: NaN, negative and above-plus values.
  - `decodeChart` / `encodeChart`: wrong length, a bad character, negative values.
  - `chartGame`: no aliasing.
  - `chartKey` / `isShipped`: different ante amounts.
  - Shipped-chart invariants: only grid values; gap lists sorted, unique and non-zero; suited ≥ offsuit; pairs in order (AA ≥ … ≥ 22); SB wider than UTG.
  - No-ante and BB-ante 9-max opener k+1 is identical to 8-max opener k, but not with a classic ante.
  - On-demand 7-max classic 10% and HU labels and shapes.
- `qa/scripts/b4-tester.cjs`: browser run of the Nash chart view (desktop, chunk-failure, custom ante, mobile 390). Screenshots go to `$SHOTS`.
- `qa/scripts/b4-tester-probe.mts`: invariant probe of the shipped charts. It found 0 suited<offsuit cases, 0 pair-order breaks, and 10–21 per chart where a later opener's value is below an earlier one's.
