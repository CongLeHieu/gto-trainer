# T-A fixer report

Worktree `/home/user/wt-T-trainer`, branch `feat/T-trainer-phase2`. Nothing is committed.

Inputs: `qa/reports/T-A/{reviewer,poker-critic,tester,performance}.md`.

Duplicates merged:
- R-2 = tester T-1.
- R-8 = perf F-4.
- Tester I-1 = perf F-2.

## Findings

### Must fix

| ID | Status | What changed | Files | Test |
|---|---|---|---|---|
| R-1 | fixed | New `levelConfigErrors(draft, level, settings)`. It returns the errors of the level config plus those of the raw draft, so a draft with `nodes: []` is rejected at Cấp 1 as well. At Cấp 1 the node checkboxes stay editable while the draft has no node type, so the user can fix it. | `src/lib/drillLevel.ts`, `src/components/DrillTab.tsx` | `tests/ta-fix.test.ts` (R-1) |
| R-2 / T-1 | fixed | See "R-2 replay run" below. | `src/components/DrillTab.tsx` | browser: `ta-tester-explore` S7 (Thử lại resumes at 2/3) and S8 ("Drill lại dừng: g/1 … Còn 2 lỗi") |
| P-1 + P-8 | fixed | See "P-1 level gate" below. | `src/lib/drillLevel.ts`, `DrillTab.tsx` (progress line) | `ta-fix.test.ts` (P-1), updated `t2-levels` / `ta-edge` |
| P-2 | fixed | Cấp 1 now draws the answer first (shove or fold, 50/50), then a combo-weighted clear class with that answer. If one side has no clear class, it uses the other side. | `drillLevel.ts` (`dealClear`) | `ta-fix.test.ts` (P-2) |
| P-3 | fixed | See "P-3 Cấp 1 margin" below. | `drillLevel.ts`, `DrillTab.tsx` (`prepare`) | `ta-fix.test.ts` (P-3) |
| P-4 | fixed | See "P-4 tournament fingerprint" below. | `src/lib/drill.ts`, `src/lib/drillReport.ts`, `SessionReport.tsx`, `DrillTab.tsx` | `ta-fix.test.ts` (P-4) |
| F-1 | fixed | `pickDrillNodes` moved into `study.ts`, re-exported from `drill.ts`; the worker imports it from `./study`. Worker chunk `pushfoldMulti.js` is 12.78 / 5.81 KB (budget 14 / 6). There is no `drill.js` worker chunk any more. | `src/lib/study.ts`, `drill.ts`, `worker.ts` | `ta-fix.test.ts` (F-1: same function); bench |
| F-2 | fixed, with a written budget raise | See "F-2 DrillFeedback split" below. | new `src/components/DrillFeedback.tsx`, new `src/lib/drillExplain.ts`, `DrillTab.tsx`, `bench/budgets.json` | bench; existing `explainDecision` tests now import from `drillExplain` (import path only) |
| F-3 | fixed | `replayGroups(items)` groups the replay items by `gameKey`. Each group is one `drill` request (`count` = number of items). Reports are mapped back to items by node, and an item with no report is skipped. The first group's solve starts inside the "Drill lại" click, and the next group is pre-solved while the user answers. | `drillReport.ts`, `SessionReport.tsx`, `DrillTab.tsx` (`produce`) | `ta-fix.test.ts` (F-3) |

#### R-2 replay run
- The replay run keeps a `left` set: items that are neither answered nor skipped.
- Huỷ and a failed solve keep the run. "Thử lại" (and `next()` when there is no pre-solve) resumes the `left` items.
- Chia lại, Áp dụng or a new "Drill lại" stops the run and publishes "Drill lại dừng: g/n Best/Correct. Còn r lỗi chưa drill lại." when some progress was made.
- A config error with no Thử lại also publishes that partial result.
- The run now ends on its last answer or skip, so "Drill lại xong" no longer waits for the next normal spot. This also fixes the all-skipped case followed by a failing `prepare`.
- Tester's unconfirmed note is fixed: the banner number counts answered items, and k excludes skipped ones.

#### P-1 level gate
I chose to store `hard` in the window entries rather than cap each decision's stake. A stake cap would still mix in the random 20% of deals, while storing `hard` lets Cấp 2 be judged on exactly the hands it is meant to test.

- Window entries are now `{g, l, s, h?}`.
- `parseLevelState` stays backward compatible: entries without `h` are kept and count as not hard. A non-boolean `h` falls back to the default state.
- New `levelGate`:
  - **Cấp 1:** unchanged promotion rule (n ≥ 30, ≥ 85%, Accuracy ≥ 90).
  - **Cấp 2+:** only the hard-dealt decisions count, on Best/Correct %:
    - demote when hard n ≥ 20 (P-8: was 15) and Best/Correct < 50%;
    - promote (for T-B) when hard n ≥ 20 and Best/Correct ≥ 75%.
- The thresholds stay labelled as heuristics, in the code comment and in the UI ("Ngưỡng tạm tính, sẽ chỉnh theo dữ liệu.").
- The progress line now shows the hard-hand count and their Best/Correct %.

#### P-3 Cấp 1 margin
- `CLEAR_BB = 1`: a clear hand must be at least 1bb from the line, as well as freq ≤ 2% or ≥ 98%.
- If no class is clear, Cấp 1 falls back to the non-hard classes (same 50/50 split). It never deals a hard hand.
- If every class is hard, `prepare` skips that solved node at Cấp 1 (`level1Dealable`).
- One documented edge case remains: the only possible hard deal is a spot solved at Cấp 2 and shown after a demotion.

#### P-4 tournament fingerprint
- `tourneyPrint(settings)` builds a fingerprint of the tournament: event type, paid places, FNV-1a hash of the payouts, and bounty share/progressive.
- It is stored as `spot.tourney`, under 50 bytes, inside the `spot` jsonb. There is no schema change, and the test checks the 4000-byte limit.
- `replaySpot` sets `changed`. When it is true:
  - the replay banner shows "Thiết lập giải đã đổi kể từ lúc chơi … — kết quả có thể khác";
  - the report shows a count of the affected spots.
- The note was rewritten honestly: "Dựng lại đúng stack, vị trí, số bounty và tay; payout và cấu trúc bounty (tỉ lệ, progressive) theo thiết lập giải hiện tại, nên EV có thể khác lúc chơi."

#### F-2 DrillFeedback split
- `Feedback`, `MiniGrid` and `explainDecision` (now in `drillExplain.ts`) form a lazy `DrillFeedback` chunk. It is prefetched in `land()` when the first spot is shown.
- `DrillHistory` was **not** folded back, because it does not fit in the budget.
- The split removed about 1.8 KB gz from DrillTab, but the fixes in this round added about the same back. DrillTab is 32.28 / 12.56 KB, 0.04 KB under its old budget.
- The DrillTab budget was **raised** to 1.15× = 37.1 / 14.4 KB, with the written reason in `_doc`.
- New budget `DrillFeedback` 4.85 / 2.35 KB (1.15×).
- `SessionReport` was raised to 11.3 / 4.8 KB (1.15× of the new 9.79 / 4.14 KB), with the reason in `_doc`.

### Fix if cheap

| ID | Status | What changed | Files | Test |
|---|---|---|---|---|
| R-3 | fixed | The report ErrorBoundary is keyed per report. ErrorBoundary has a new optional `close` action, used here as "Đóng báo cáo". | `ErrorBoundary.tsx`, `DrillTab.tsx` | UI only |
| R-4 | fixed | A `ReportView` stores its `owner`. A report whose owner is not the current user is not rendered and is cleared. | `DrillTab.tsx` | UI only |
| R-5 | fixed | Exported `DRILL_SESSION_MAX`. The report shows "Chỉ hiển thị 1000 quyết định đầu của phiên." for the DB path, and a local-cap note when the session's oldest record was evicted from the 500-entry local history. | `db.ts`, `SessionReport.tsx`, `DrillTab.tsx` | `t4-db` unchanged and passing |
| R-6 | fixed | With no drill running and an invalid draft, "Drill lại" is disabled and shows "Sửa cấu hình drill trước khi drill lại: …". | `SessionReport.tsx`, `DrillTab.tsx` | UI only |
| R-7 | fixed | `LevelChange` is now `{dir, to}`. `levelBanner(change, nodes)` builds the text from the target level. | `drillLevel.ts`, `DrillTab.tsx` | `ta-fix.test.ts` |
| R-8 / F-4 | fixed | Replay items are cached per record in a WeakMap, reset when the settings change, so an answer rebuilds only new worst records. Items are grouped on click. The cache is still filled at render time, because the label needs the count. | `SessionReport.tsx` | bench `drill.replay.rebuild10` ok |
| F-6 | fixed (client); index deferred | See "F-6 session report loads" below. | `DrillTab.tsx`, `SessionReport.tsx`, `docs/BACKLOG.md` | — |
| P-5 | fixed | The headline StatsLine and the stage, node, position and depth tables exclude replays. Replays get their own line, "Drill lại (không tính vào các số trên): …". "Theo cấp độ" keeps its "Drill lại" group. Worst mistakes keep replays. | `drillReport.ts`, `SessionReport.tsx` | updated `t4-report.test.ts` |
| P-6 | fixed | See "P-6 Cấp 2 copy" below. | `drillLevel.ts`, `DrillTab.tsx` | `ta-fix.test.ts` |
| P-7 | fixed | Tooltip on the "EV mất" column header explaining the bb ranking for ICM. | `SessionReport.tsx` | — |
| P-9 | fixed | See "P-9 copy" below. | `SessionReport.tsx` | browser scripts |
| BACKLOG wording | fixed | `level?: 1 \| 2 \| null`: `null` = Tự chọn; absent = pre-T-2. The spec text was also updated for P-1/P-2/P-3/P-4/P-6/R-2/R-7/F-3, and the PARITY row too. | `docs/BACKLOG.md`, `docs/PARITY.md` | — |
| Tester note (skip numbering) | fixed | Covered by R-2: i counts answered items, k excludes skipped ones. | `DrillTab.tsx` | — |

#### F-6 session report loads
- "Báo cáo" on the current session's history row uses the in-memory records.
- Past DB sessions are cached per owner and id, keeping the last 5.
- The `session_id` index is deferred as BACKLOG B-28.

#### P-6 Cấp 2 copy
- `levelLabel(level, nodes)` builds the Cấp 2 option label from the enabled node types: "cả call", "chỉ open shove" or "chỉ call vs shove".
- The level note in the config panel and the promotion banner are conditional on the enabled node types in the same way.

#### P-9 copy
- Action words in the worst-mistakes table: "tất tay (shove) / theo (call) / bỏ (fold)".
- PKO rows show "% quỹ thưởng" instead of "% pool".
- A session shorter than a minute shows "< 1 phút".

### Deferred
Added to `docs/BACKLOG.md`:
- **B-28:** the `session_id` index (F-6).
- **B-29:** weakness map and leak summary.
- **B-30:** spaced repetition for "Drill lại".
- **B-31:** a separate adaptive level per node type.

### Skipped
- **P-7 tie-break by `ev_loss_icm`:** marked optional by the critic.
- **P-8 "≥ 26/30" wording:** not requested. The promotion line still says "≥ 85%".
- **Poker-critic idea "Cấp 1 → 2 bridge" (range grid after a wrong answer):** not added to the backlog. MiniGrid already shows the node's range grid with the hand highlighted after every answer.

## Tests changed for intended spec changes (not weakened)

Each of these was rewritten to assert the new rule:
- **`t2-levels.test.ts`:**
  - Cấp 2 records default to hard-dealt;
  - the "15 at 50%" case became "20 hard at 45% demote, 19 do not";
  - "low accuracy alone demotes" became "Cấp 2: only hard answers gate; EV accuracy not used";
  - the change shape is now `{dir, to}`.
- **`ta-edge.test.ts`:** the accuracy-boundary demotion case became the Best/Correct-on-hard boundary (59 accuracy stays, 50% stays, 45% demotes).
- **`t4-report.test.ts`:** totals and the four breakdowns are now asserted without replays (P-5), and `rep.replay` equals `drillStats(replays)`.
- **`explainDecision` tests (`drill`, `b6-fix`, `b6-drill-edge`):** import path changed to `src/lib/drillExplain`; no assertion changed.

New file: `tests/ta-fix.test.ts`, 16 tests.

## QA script expectations updated (intended UI changes only)

**`ta-tester.cjs`:**
- report title accepts "< 1 phút";
- worst-table action words;
- new honest note.

**`ta-tester-explore.cjs`:**
- S2 and S3 seed 20 hard window entries (P-1/P-8).
- S4 expects "< 1 phút".
- S7:
  - uses three different games so that item 2 needs its own solve;
  - now **asserts** that Thử lại resumes the replay at 2/3 (was INFO only).
- S8 asserts "Drill lại dừng: g/1 Best/Correct. Còn 2 lỗi chưa drill lại." (was the FAIL for T-1).

**Restored:** `qa/reports/B-6/tester-mobile.png`, overwritten by `b6-tester.cjs`, with `git checkout`.

## Check results

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass, 560/560 (34 files, including `ta-edge.test.ts` and the new `ta-fix.test.ts`) |
| `npm run build` | pass |
| `smoke.cjs` on `vite preview --port 4177` | 131/131 |
| `b6-tester.cjs` | 78/78 (79 checks before; one of its checks is conditional) |
| `ta-tester.cjs` | 40/40 (41 before; one replay check only runs when the forced mistake is the worst one) |
| `ta-tester-explore.cjs` | 47/47 (was 44/45) |
| `npm run bench -- T-A-fix` | green except B-22 (see below); results in `qa/reports/T-A-fix/bench-results.json` |

Bench details:
- The only budget failure is `drill.spot.9max.icm.pko.bubble.p90` at 13,047 ms, the known B-22.
- `bundle.pushfoldMulti.js` is 12.78 / 5.81 KB, back within 14 / 6.
- There is no `bundle.drill.js` worker chunk.
- `bundle.DrillTab.js` is 32.28 / 12.56 KB (budget 37.1 / 14.4, raised with the written reason).
- `bundle.DrillFeedback.js` is 4.21 / 2.04 KB (budget 4.85 / 2.35).
- `bundle.SessionReport.js` is 9.79 / 4.14 KB (budget 11.3 / 4.8).
- The ">10% REGRESSION" flags on CPU-bound rows are host noise, as the perf review describes. The comparison was against T-A-perf.
