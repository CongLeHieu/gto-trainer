# B-58 package ("Bàn của tôi": B-58, B-60, B-61, B-65a): tester report

Worktree `/home/user/wt-B-58`, branch `feat/B-58-my-table` at `434964a`. Preview on port 4173 (stopped when done). No `src/` changes. The
only tracked file a script overwrote was `qa/reports/B-6/tester-mobile.png` (b6-tester), and it was restored.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before new tests) | pass: 55 files, 974 tests |
| `npm test` (with `tests/b58-edge.test.ts`) | pass: 56 files, 1013 tests |
| `npm run build` | pass (DrillTab 35.33 / 13.93 KB gz, DrillRun 13.35 / 6.05 KB gz) |
| smoke.cjs | pass, 150/150 |
| b58-tester.cjs | pass, 31/31 |
| b6-tester.cjs | pass, 79/79 |
| ta-tester.cjs | pass, 43/43 |
| tb-tester.cjs | pass, 56/56 |
| ux1-tester.cjs | pass, 70/70 |
| p3-tester.cjs (URL passed in; its default port is 4177) | pass, 31/31 |
| p3b-tester.cjs (URL passed in) | pass, 27/27 |
| b2-verify.cjs | pass, 34/34 |
| Exploration `qa/scripts/b58-tester-explore.cjs` | 2 failures (T-1, T-2); every other check passes |
| Console errors / page errors (all runs) | none |

## Findings (highest priority first)

### T-1 (major): with Xoay button on, the run stops for good when the rotation reaches a button where the hero has no drillable node
- **Where:**
  - `src/components/DrillRun.tsx:140`: `prepareTable` calls `generateTableSpot` without a guard.
  - `src/lib/drillTable.ts:82`: `generateTableSpot` throws `DrillSetupError(plan.errors[0], false)` when that turn's plan has no node.
  - So the n-attempt loop (`DrillRun.tsx:135-147`) never moves to the next turn. The error is non-retry, and no "Thử lại" button is shown.
- **Repro:**
  1. Thiết lập giải → Mặc định, Loại giải Freezeout, Giai đoạn Bàn cuối, Số ghế 6, còn 6.
  2. Stacks `30, 10, 12, 9, 15, 11`, hero seat 1, button seat 5. At turn 0 the hero is BB.
  3. In Cấu hình, check Xoay button, press Bắt đầu drill, and answer and press Space repeatedly.
  4. Script: `node qa/scripts/b58-tester-explore.cjs http://localhost:4173/ rotateTrap`.
- **Actual:**
  - Hands come at BB, SB, BTN, CO and HJ.
  - When the button reaches the turn where hero seat 1 is UTG (30bb: open is `heroDeep`, and there is nothing to call), the drill shows "Bàn này không có tình huống push/fold (người shove ≤ 20bb) cho ghế của bạn".
  - The run is over, and there is no Thử lại.
  - Lib repro: `tablePlan(s, {rotate:true}, t)` gives 0 nodes at t=0 with button 4 and 5/5/4/2/1 nodes at the other turns. `generateTableSpot` throws only at that turn.
- **Expected:** rotation skips button positions with no node and goes on to the next seat. AC 6 gives a rotating table n attempts for this reason. The error should appear only when the full rotation has no node.

### T-2 (major): with Xoay button on, "Bắt đầu drill" is disabled when the current button has no node, even though the summary counts nodes over the rotation
- **Where:**
  - `src/components/DrillTable.tsx:33-39`: `planInfo` returns the errors of the turn-0 plan only, while `nodeCount` sums every turn.
  - `src/lib/drillTable.ts:72`: with `rotate` on, the turn-0 plan still pushes `NO_NODE`.
  - `src/components/DrillTab.tsx:223` (`blockedStart`) then disables the start button.
- **Repro:** same table as T-1, but button seat 4 (hero UTG at turn 0). Check Xoay button.
- **Actual:**
  - The summary reads "Cấu hình: Bàn của tôi · Bàn cuối (final table) · 6 người · bạn ghế 1 · xoay button · ICM · 17 tình huống (chưa hợp lệ)".
  - Start is disabled.
  - The error line says "Bàn này không có tình huống push/fold … cho ghế của bạn", with no hint, which contradicts the 17 situations.
- **Expected:** with rotation, the plan is valid when any turn has a node (the 17 here). The start is enabled, and the run begins at the first turn that has a node (this ties in with T-1).

### T-3 (minor): a table with no node shows "Bàn này chỉ có 0 tình huống … — bật Xoay button" next to the error
- **Where:** `src/components/DrillTable.tsx:56`. The condition `g && !draft.rotate && p.nodes.length < 3` is also true when the plan has the `NO_NODE` error.
- **Repro:**
  1. Stacks `45, 22, 28, 30, 60, 21, 33, 25`, hero 4, button 2, Bàn cuối.
  2. Open Cấu hình (`qa/scripts/b58-tester-deep-hint.cjs`).
- **Actual:** the panel shows "Bàn này chỉ có 0 tình huống cho ghế của bạn — bật Xoay button để luyện mọi vị trí." The `.error` line already says "… — thử bật Xoay button". On this table rotation does not help either: every seat is over 20bb, so it gives "0 tình huống".
- **Expected:** show the hint only when `0 < nodes < 3`, or only when there are no plan errors.

### T-4 (minor, doc): stale module name in comments
- **Where:** `src/lib/drill.ts:271` and `src/lib/drill.ts:280`.
- **Actual:** both comments say "drillScenario.ts". The module is `src/lib/drillSatellite.ts`.

### Observations (not bugs; for the critic or PM)
- **Satellite in table mode:**
  - "Bàn của tôi" with a satellite event sets no `sat` on the spot (`drillTable.ts:88`). Its feedback is in % pool, not "% ghế".
  - The bounded unit applies only through the < 0.3 ratio rule.
  - The spec scopes B-60 to the random drill, so this matches the spec. A satellite player using their own table might still expect "% ghế".
- **The "Bàn" select resets PKO:** changing it (`DrillTab.tsx`, the `onChange` of `aria-label="Bàn"`) resets `pko` to `defaultPko(...)` and discards a manual PKO choice. This looks intended (AC 1 / B-61 defaults); noted for UX.
- **"chip thừa" line:** it appeared on 4 of 8 fold-best spots with hero > 28bb. The others had a hero under 1.3·A = 36.4bb, so this is correct per the spec.

## Exploration coverage (all pass unless listed above)
`qa/scripts/b58-tester-explore.cjs` (parts: ft9, shortTable, heroSB, allDeep, rotateTrap, midRunEdit, satellite, studyPko, phone, otherTabs):
- **9-seat final table** (hero seat 7 = UTG+1 11bb, button 3):
  - summary "9 người · bạn ghế 7 (UTG+1) · ICM, PKO · 1 tình huống";
  - 9 preview lines, one "(bạn)"; only the 40bb UTG is marked "quá sâu";
  - 8 hands with stacks and bounties by seat; 9 "ghế N" labels.
- **3-handed table** (hero BB, seat 3): "3 người · bạn ghế 3 (BB)", calls vs BTN / SB only.
- **Hero SB** (6-max, BTN 25bb):
  - the preview drills open SB plus calls vs UTG / HJ / CO, and the BTN is "quá sâu";
  - 10 hands mix open and call, with no BTN shove.
- **All seats over 20bb:** start disabled and the error has the rotate hint. With rotate on, still disabled and no hint ("0 tình huống").
- **Settings edited mid-run:**
  - "Áp dụng & chia lại" and its warning appear; the preview updates to 17bb, and the next spot uses 17bb.
  - Toggling Xoay button mid-run gives "Áp dụng & chia lại".
  - Switching to Bàn ngẫu nhiên re-enables Độ khó, and switching back deals table spots.
  - Clearing the stacks mid-run disables start and shows "Nhập stack từng ghế"; the current spot stays and nothing crashes.
- **"Nhập stack từng ghế" path** (focus, Huỷ changes nothing, Lưu enables start): covered by b58-tester, passing.
- **Satellite** (100 runners, bubble, ICM, Tự chọn, 24 hands):
  - players left were 11, 12 and 13; 9 of 24 hands had a safe hero (> 28bb);
  - the seat-equity line was on 24 of 24; all 12 losses show "% một ghế"; the largest bb loss was 0.071 × the stack.
  - The session report's worst list shows "(x% ghế)". A satellite replay ("Drill lại lỗi 1/10") keeps the "% một ghế" line.
- **Table replay** (seats, stacks, bounties and "ghế N" equal, plus a "Bàn của tôi" row in the report): covered by b58-tester, passing.
- **PKO:**
  - Push/Fold and Study with uniform stacks: the checkbox is disabled and unchecked, with its title (b58-tester and smoke).
  - Study per-seat: "Bounty TB ≈ 21.21 bb (1.41× bounty khởi điểm) ≈ 2.12× stack hiệu dụng" plus the warning.
  - Push/Fold mixed stacks: ratio 1.22×, and the warning is shown (shown exactly when the ratio is > 1).
- **Phone 390×844:** the 9-seat plan preview, the start row, the table spot, the feedback and the session report all have `scrollWidth` 390.
- **Other tabs:** Trainer, Study, Ranges, Equity, Push/Fold 8–9 người and ICM all open without an error line. No console or page errors anywhere.

## New tests: `tests/b58-edge.test.ts` (39 tests, all pass)
- **pushFoldSkip boundaries:**
  - shover exactly 20 vs 20.5;
  - UTG effective stack 12 vs 12.5;
  - a 20bb UTG with ≤ 12 behind is allowed;
  - BTN deep hero with effective 20 vs 20.5;
  - heads-up deep SB, and the 3-handed BTN exception.
- **isDegenerate boundaries:** exactly 0.995 / 0.005, one class just inside, ICM vs chipEV, typed arrays.
- **Rotation:**
  - `turnSettings` with negative turns and turns ≥ n; rotate off returns the same object;
  - a full cycle visits 8 distinct buttons, and turn k + n equals turn k;
  - stacks and bounties by seat stay the same on every turn.
- **tablePlan edge settings:**
  - hero seat off the table;
  - open-only with the hero in the BB; call-only;
  - 100bb accepted and 100.5bb names the seat;
  - all-deep table, with and without rotate;
  - non-bounty event with PKO on;
  - default FT units ≈ 11.18, and KO units = 1;
  - a 400-table property: nodes pass the rule, skipped seats carry the rule's reason, and the counts are conserved.
- **generateTableSpot:** candidates are a permutation of the plan nodes, `nodeType` is the first candidate's, the button moves on rotation, and `table.seats` is set.
- **Satellite:**
  - `satelliteDraw` never throws and always passes `pushFoldNodeOk` for n = 2..9 with both node types; stacks are in [MIN_BB, 80];
  - players left is clamped when the field is S + 1;
  - `drawFieldStacks` stays on the 0.5 grid, inside its bounds, with the mean preserved.
- **bountyMean:** returns 1 when players left ≥ field; the progressive share is clamped to [0, 1].
- **Other helpers:**
  - `effectiveChoice` returns the same object when nothing changes;
  - `bountyRatio` returns null for empty units or a non-bounty event;
  - `defaultPko` for each source.
- **Premium dealing:** the 4.9% / 5.1% play-share boundary, no PRNG draw at non-premium nodes, chipEV / no-freq.
- **Bounded unit:**
  - on the call-best side, loss and stake are capped at the stack;
  - `ownAvg` is null in chipEV, with no stacks, or with EV(fold) ≤ 0;
  - a missing or zero marginal chip value uses the own-average unit.
- **B-65(a):** |d| exactly `EV_TIE_BB` is not a tie, and just under it is; the verdict follows d when equity disagrees.
- **Table records (9-seat PKO):**
  - the spot is < 4,000 bytes with `prem`; `readRecord` round trip;
  - the replay deep-equals the game, with hero / button seats restored;
  - a replayed table record groups as 'replay';
  - avg 1 and 1000 accepted, a non-integer seat rejected;
  - `sat` is kept on replay.

T-1 and T-2 are UI / engine-flow bugs (DrillRun and DrillTable), so no failing unit test was added. Both reproduce with `b58-tester-explore.cjs rotateTrap`. A fixer's lib-level regression could assert that a rotating plan reports no error when some turn has nodes.

## Scripts added (qa/scripts)
- `b58-tester-explore.cjs`: headless exploration (above).
- `b58-tester-deep-hint.cjs`: T-3 repro (expects the preview on 4173).
- `b58-tester-probe.mts`: lib probes (satellite draw at every table size, plan edge settings, rotation turns).
