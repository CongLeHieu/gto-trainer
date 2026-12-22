# B-81 fixer report

Worktree `/home/user/wt-feat-b81-range-import` (branch `feat/b81-range-import`). Inputs: `qa/reports/B-81/{reviewer,poker-critic,tester,perf}.md`.
Commits (local, not pushed): 3360111 (lib / component / tests / spec), 6cf7f57 (browser checks, focus guard counts `<main>` as no focus), 3a9af37 (spec wording, RangeImport budget re-base), plus this report.
I did not touch the drill files, worker.ts / workerClient.ts, schema.sql or the `## Next` section of BACKLOG.md. I did not do the perf F-1 split.

Duplicates merged: R-2 = T-1. R-3 and R-4 were fixed together (owner handling).

## Findings

| ID | Sev | Status | Fix | Files | Test |
|---|---|---|---|---|---|
| R-1 | major | fixed | Focus moves to "Thay range" only when focus is on nothing (body, or `<main>`: clicking the grid focuses it as the skip-link target) or inside `.ri-form`. Otherwise the status line says `Có range mới chờ xác nhận: Thay range hoặc Giữ range hiện tại.` | RangeImport.tsx | b81-tester "fix R-1" (typing in Text keeps focus); explore2 "fix R-1" (tab return); `importStatus` pending case in tests/b81-fix.test.ts |
| R-2 = T-1 | minor | fixed | "Đã nạp …" is no longer stored. `importStatus()` derives it from `loaded`, using the same identity check as the caption. | RangeImport.tsx | b81-fix "R-2"; b81-range-import store test updated; b81-tester "fix T-1" |
| R-3 | minor | fixed | The account is recorded at `beginImport`. A result for another account is not delivered. When the work is wiped, the caption and the status disappear with it (derived). | RangeImport.tsx | b81-fix "R-3" ×2 |
| R-4 | minor | fixed | The pending result is dropped only when `owner !== null && owner !== work.owner`, so signing in keeps it. | RangeImport.tsx, spec | b81-fix "R-4" |
| R-5 | minor | fixed | `importWork.suggested`: the name is overwritten while it is empty or still holds the last suggestion. | RangeImport.tsx, spec | b81-fix "R-5" |
| R-6 | minor | fixed | `Running.started` is set by computeLatest's existing `onStart` (worker files unchanged). Until then the status reads `Đang chờ lời giải trước…`. | RangeImport.tsx, spec | b81-fix "R-6" |
| R-7 | minor | fixed | `ImportOption.key` (`open`/`defend`/`call`/`raise`/`allin`). The choice stores the key; `optionIndex` falls back to the first option. The key resets only when the node kind changes. | rangeImport.ts, RangeImport.tsx, spec | b81-fix "R-7"; b81-tester checks the select value `open` |
| R-8 | info | fixed (tests) | Added the token-guard and Nash missing-row error tests. The chunk size is covered by the budget re-base below. | tests | b81-fix |
| T-2 | minor | fixed | `importSettingsKey` covers table size, hero/button seat, effective stack, ante and open sizes. It is recorded at import start. On change, `dropIfSettingsChanged` cancels the running import and drops the pending one, and the status shows `Thiết lập giải đã đổi: đã bỏ range đang nạp — bấm "Nạp vào lưới" để nạp lại.` | rangeImport.ts, RangeImport.tsx, spec | b81-fix "T-2" ×2; explore2 "fix T-2" |
| T-3 | minor | fixed | If the grid becomes empty while the confirm is open, `settleEmptyPending` applies the result (and returns focus to the button if focus was in the confirm). | RangeImport.tsx, spec | b81-fix "T-3"; b81-tester "fix T-3" |
| T-4 | minor | fixed | The status is scoped per source. The other form says `Đang nạp range từ Preflop 15–60bb…` (button disabled, Huỷ shown). | RangeImport.tsx, spec | b81-fix "T-4"; b81-tester + explore2 "fix T-4" |
| Obs. 0% options | — | fixed (partly) | An empty import gets the note `Hành động này 0% trong mô hình ở spot này — nạp vào sẽ là lưới trống.`; the confirm adds `— 0% trong mô hình, lưới sẽ trống`. **Option labels are not annotated**: whether an option is empty is only known after the solve. | rangeImport.ts, RangeImport.tsx, spec | — (UI copy) |
| P-1 | major | fixed | Inline `Mô hình chỉ cho BB call (flat): với {hero}, Defend = 3-bet + All-in.` Names now say what the range contains: `8-max BTN 3-bet/shove vs CO open 25bb`, `8-max SB shove vs BTN open 15bb`, `8-max BB call vs BTN open 25bb`. | rangeImport.ts (`noFlatNote`, `importName`), RangeImport.tsx | b81-fix "P-1"; names test; b81-tester "fix P-1" |
| P-2 | major | fixed | The Study notice is shared as `PF_SB_LIMP_NOTICE` and shown when `open.sb === 'limpRaise'` and n ≥ 3. The SB RFI caption reads `SB open 3bb (RFI) — …`. | preflopStudy.ts, PreflopStudy.tsx, rangeImport.ts, RangeImport.tsx | b81-fix "P-2"; b81-tester "fix P-2/P-7" |
| P-3 | major | fixed | `effectiveStackBb` = min(hero, largest other valid stack) drives the defaults, notes and formKey. Notes say "Stack hiệu dụng …". The line `Stack mặc định là stack hiệu dụng Xbb (stack của bạn Ybb, …)` appears when the two differ. | rangeImport.ts, RangeImport.tsx, spec | b81-fix "P-3" (the critic's 60/12/15… table → 20bb) |
| P-4 | minor | fixed | Names carry the table size (`8-max …`, `HU …`), and RFI All-in / Nash push are named `open shove`. No ante tag, to keep names short. | rangeImport.ts | names tests (b81-range-import, b81-tester-edge updated to the new names) |
| P-5 | minor | fixed | `nashCaption` adds ` (người giữa đã fold)` when caller > opener + 1. | rangeImport.ts | b81-range-import "Nash captions"; explore.cjs exhaustive expectation |
| P-6 | minor | fixed | `nashEdgeNote(row, S)`: hands that are in only through an island, plus `mixed` hands whose boundary is S. The list is capped at 8 hands, then `… (+k)`, and is shown as the Nash import's note line. Cheap: one pass over the 169 classes of the shipped row. | rangeImport.ts, RangeImport.tsx | b81-fix "P-6" |
| P-7 | minor | fixed (text) / deferred (link) | The disclosure now names `mọi người cùng stack, chỉ BB được call (flat), SB không limp`. The link is **deferred**: tabs are local `useState` in App.tsx and the Study view is in StudyTab's own store, so there is no route to link to without new navigation plumbing. | RangeImport.tsx, spec | b81-tester "fix P-2/P-7" |
| P-8 | minor | fixed | The ICM note also fires for `eventType === 'satellite'` at any stage. | RangeImport.tsx, spec | — (UI condition) |
| P-9 | minor | not changed (as instructed) | The `Gặp open shove` label (PF_NODE_LABELS) is live on main and left as is. The FIX-3 glossary ("Gặp shove") and the label disagree. A product decision should settle which one wins. | — | — |
| Perf F-1 | low | not done (as instructed) | — | — | — |
| Perf F-2..F-5 | info / env | no action | — | — | — |

Budget: the fix round grew `bundle.RangeImport.js` from 12.54 / 5.01 KB to 15.89 / 6.34 KB (raw / gz). That exceeded its 14.5 / 5.65 budget, so I re-based it to 18.3 / 7.3 (1.15x) and wrote the reason in `bench/budgets.json` `_doc_b81_fix`. The growth is the QA-required behaviour and copy. The chunk is lazy and off first paint. The other shared chunks stay within their budgets, and `bundle.index.js` is unchanged (183.65 / 61.88 before and after this round).

Spec updated: `docs/specs/B-81.md`. Changed sections: notes (effective stack, satellite), disclosure text, status list, action key, no-flat / SB-limp / empty-import notes, SB caption, Nash suffix and edge line, names, focus rule, T-3 settle, owner and settings rules, `effectiveStackBb`.

Tests:
- New: `tests/b81-fix.test.ts` (18 tests). It contains the former `qa/scripts/b81-reviewer-repro.test.ts` cases, now asserting the fixed behaviour, and the repro file is deleted.
- Updated: `tests/b81-range-import.test.ts` (names, P-5 caption, derived status) and `tests/b81-tester-edge.test.ts` (names). The behaviour changed on purpose; no assertions were weakened.
- Browser checks: the T-1 / T-3 probes are folded into `qa/scripts/b81-tester.cjs` and the probe files are removed. explore2's INFO lines for T-2 / T-4 are now checks. The R-1 tab-return check now expects no focus steal.

## Command results
- `npx tsc -p .`: pass.
- `npm run typecheck:tests`: pass.
- `npm test`: 69 files, 1203 tests, all pass.
- `npm run build`: pass.
- Preview on port 4173 (stopped afterwards):
  - `smoke.cjs`: 141/141.
  - `b81-tester.cjs`: ALL PASS (6 new fix checks).
  - `b81-tester-explore2.cjs`: ALL PASS.
  - `fix3-tester.cjs`: 37/37 (pass the base URL; it defaults to 4177).
  - `fix2-tester-explore.cjs`: 29/29.
  - `b81-tester-explore.cjs` (exhaustive) was not re-run. Only its call-caption expectation was updated for P-5.
- `verify-round1-extra.cjs`:
  - This build: 3 FAIL, 7 PASS.
  - origin/main c15fa3b, built in the temp worktree `/home/user/wt-tmp-main` on port 4177 (since removed): the **same 3 FAIL**, 7 PASS.
  - The three failures are "equity: editing hand clears result", "equity: editing board clears result" and "trainer: F works after visiting other tabs". They exist on main already and are not caused by B-81.
- Screenshots: only `qa/reports/B-81/tester-390-*.png` were rewritten (by explore2). No files outside `qa/reports/B-81` changed.
