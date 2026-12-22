# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

_FIX-3 shipped in PR #35; its spec stays below until the next package spec replaces it._

### Package FIX-3 (fix/copy-pass): B-71, the copy pass

**Why now.** FIX-2 shipped in PR #33 and removed the cash content (B-67), so the copy is now tournament-only. Dogfood D-7
found the same concept under three or four names ("Facing shove", "Call vs shove", "Gặp open all-in", "vs shove từ"),
an English "Solve" button next to Vietnamese labels, a session report that says "bỏ (fold) → tất tay (shove)" while
the drill says "fold / shove", several "xấp xỉ" labels in one view, and a tab named "Push/Fold 8–9 người" that also
serves 6-max, 7-max and HU tables. This package is copy only. No poker maths, no state, no layout and no behaviour
changes.

#### User story
As a tournament player studying push/fold and preflop spots, I want each spot type, action and button to have one
Vietnamese name across Trainer, Study and Push/Fold, so I can carry what I learn in one tab to the others without
working out whether "Facing shove", "Call vs shove" and "Gặp open all-in" are the same spot.

#### Glossary (binding; one term per concept)
Rule of thumb: spot types and buttons get Vietnamese names. Poker action verbs stay as the English poker terms the
drill already uses: **shove / call / fold** (lowercase in sentences, capitalised on buttons and table headers).
"all-in" is kept only as a noun ("equity all-in", "thua all-in", "all-in 2 người") and as the size name "All-in" in
the Preflop 15–60bb action legend, where it covers 3-bet and 4-bet jams too.

| Concept | Term (exact) | Current variants found (file:line) |
|---|---|---|
| Spot: first in, everyone folded to hero, hero shoves or folds | **Open shove (được fold tới)** in selectors / filters / group tables; **Open shove** in prose | "Shove khi được fold tới" (NashChart.tsx:134); "Open shove (được fold tới)" (StudyTab.tsx:168, drill.ts:48, already correct); "open-shove" (study.ts:147) |
| Spot: someone shoved, hero calls or folds | **Gặp shove (call / fold)** in selectors / filters / group tables; **gặp shove** in prose | "Facing shove (call / fold)" (StudyTab.tsx:169); "Call vs shove" (NashChart.tsx:135, drill.ts:48); "Gặp open all-in" (PreflopStudy.tsx:29, 275); "chỉ call vs shove", "có cả call vs shove" (drillLevel.ts:61, 79); "vs shove từ" (StudyTab.tsx:180); "gặp all-in (reshove)" (PreflopStudy.tsx:157); "call vs một vị trí all-in" (NashChart.tsx:111) |
| Spot: someone open-raised (not all-in), hero acts | **Gặp open raise** | already used (PreflopStudy.tsx:29, 275); no variants |
| Spot: first in at 15–60bb (preflop solver) | **Open (RFI)** | already used (PreflopStudy.tsx:29); no change |
| Heading / title of a single node (compact poker shorthand, unchanged form) | "{pos} shove khi được fold tới", "{hero} call vs {opener} shove[ (người giữa đã fold)]", "{hero} vs {opener} open {x}bb", "{hero} vs {opener} shove" | NashChart.tsx:200 uses "{who} call khi {pos} all-in" → align to the Study form; preflopStudy.ts:236 "vs {opener} all-in" → "vs {opener} shove"; StudyTab.tsx:53–54, 467 and drillReport.ts:194–196 already use the canonical form |
| Action verb "go all-in" in push/fold models | **shove** ("shove hoặc fold") | "all-in hoặc fold" (MultiPushFold.tsx:89, 229; NashChart.tsx:182; SolverTab.tsx:66; StudyTab.tsx:129, 198); "all-in / fold" (PreflopStudy.tsx:122); "Khi {X} all-in và" (MultiPushFold.tsx:215) |
| Action words in the session report and the drill feedback | **shove / call / fold** (same words as the drill buttons S / C / F and the feedback line) | "tất tay (shove)", "theo (call)", "bỏ (fold)" (SessionReport.tsx:79); DrillFeedback.tsx, drillRng.ts and drillTimebank.ts already use shove / call / fold |
| Button that starts a solve | **Giải** (busy state stays "Đang giải…") | "Solve" (MultiPushFold.tsx:118, SolverTab.tsx:73, StudyTab.tsx:120, PreflopStudy.tsx:145); "Bấm Solve" (MultiPushFold.tsx:165); default action "Solve" in error text (workerError.ts:13) |
| Button that solves an off-grid stack (Preflop "Stack khác") | **Giải {S}bb** when a stack is entered; **Giải stack này** when none is entered (disabled) | "Giải" when none is entered (PreflopStudy.tsx:233). It would otherwise share the exact name "Giải" with the solve button above it |
| Ranges text box buttons | **Text → lưới**, **Lưới → text**, **Xoá lưới**; heading **Range dạng text**; brush heading **Cọ tô** | "Import", "Export", "Clear", "Import / Export", "Brush" (RangesTab.tsx:27, 33, 36–38) |
| Approximation disclosure | The word **xấp xỉ** appears **once per view**, in that view's assumptions block (heading or `<summary>`); canonical heading suffix "(xấp xỉ, không phải solver đầy đủ)" | see the "xấp xỉ" table below |

Out of the glossary, by decision: preflop prose about "reshove", "3-bet jam", "4-bet jam" (PreflopStudy.tsx:157–158),
drill messages "Bấm Thử lại" (DrillRun.tsx), "Effective stack (stack hiệu dụng)" (SolverTab.tsx:71; jargon is B-66),
and every `title=` tooltip.

#### Tab names (decided)
| Now | After FIX-3 | Why |
|---|---|---|
| Trainer, Study, Ranges, Equity, ICM | **unchanged** | Established study-tool terms; renaming would touch ≈ 150 nav selectors for no comprehension gain. Jargon review is B-66 |
| Push/Fold 8–9 người | **Push/Fold** | The tab follows the settings' table size (2, 6, 7, 8 or 9 seats) and has an HU view, so "8–9 người" is wrong for most tables |

Bench budget ids do not change: `bench/app.bench.mjs` maps `PF_TAB` to the id `PushFoldSolver` (line 93).

#### "xấp xỉ": one disclosure per view (decided)
| View | Keeps (the one disclosure) | Removes |
|---|---|---|
| Push/Fold → Nhiều người | h3 "Giả định của mô hình (xấp xỉ, không phải solver đầy đủ)" (MultiPushFold.tsx:227, unchanged) | nothing |
| Push/Fold → Heads-up | intro sentence "Push/fold chỉ là mô hình xấp xỉ…" (SolverTab.tsx:68, unchanged) | nothing |
| Push/Fold → Nash chart | h3 "Cách đọc và giả định (xấp xỉ, không phải solver đầy đủ)" (NashChart.tsx:176: add ", không phải solver đầy đủ") | nothing |
| Study → Push/fold ≤ 20bb | h3 "Giả định (xấp xỉ, không phải solver đầy đủ)" (StudyTab.tsx:127, unchanged) | nothing |
| Study → Preflop 15–60bb | `<details class="pfs-why">` summary "Vì sao xấp xỉ?" (PreflopStudy.tsx:152; it is open on the first visit, so it is visible) | the h2 badge (PreflopStudy.tsx:110), the title badge (PreflopStudy.tsx:271), "(xấp xỉ)" in the view toggle (StudyTab.tsx:58 → "Preflop 15–60bb"). Delete the now-unused `WHY` const (PreflopStudy.tsx:28) and the `.pf-approx` rule (preflop.css:2) |
| Trainer → drill (both modes) | the grid caption "Lời giải Nash push/fold (một người call tối đa), xấp xỉ — không phải solver đầy đủ…" (DrillFeedback.tsx:75, unchanged) | ", xấp xỉ" in the "Bàn của tôi" plan (DrillTable.tsx:59 → "(mô hình push/fold)") |

Exempt (data-dependent warnings or data labels, not a view's disclosure): the merged-field notes
(MultiPushFold.tsx:172, StudyTab.tsx:302), the ICM tab's "xấp xỉ" status on merged computations (IcmTab.tsx:136–147,
435), the site-preset labels and sentence in the settings drawer (TournamentSettingsDrawer.tsx:70, 183; QA B-1 P-8
honest labelling), and the "Dữ liệu tính sẵn" tooltip (preflopStudy.ts:288).

#### Exact string changes (source)
Line numbers are at `main` 089d547.

| # | File:line | Now | After |
|---|---|---|---|
| 1 | src/App.tsx:15, 64 | `'Push/Fold 8–9 người'` (both) | `'Push/Fold'` |
| 2 | src/components/MultiPushFold.tsx:89 | "mỗi vị trí (UTG…SB) all-in hoặc fold" | "mỗi vị trí (UTG…SB) shove hoặc fold" |
| 3 | src/components/MultiPushFold.tsx:118 | `'Solve'` | `'Giải'` |
| 4 | src/components/MultiPushFold.tsx:165 | "Bấm Solve để giải lại." | `Bấm "Giải" để giải lại.` |
| 5 | src/components/MultiPushFold.tsx:215 | "Khi {X} all-in và những người giữa" | "Khi {X} shove và những người giữa" |
| 6 | src/components/MultiPushFold.tsx:229 | "Chỉ có all-in hoặc fold" | "Chỉ có shove hoặc fold" |
| 7 | src/components/SolverTab.tsx:66 | "(SB all-in hoặc fold, BB call hoặc fold)" | "(SB shove hoặc fold, BB call hoặc fold)" |
| 8 | src/components/SolverTab.tsx:73 | `'Solve'` | `'Giải'` |
| 9 | src/components/NashChart.tsx:111 | "hoặc range call vs một vị trí all-in" | "hoặc range call khi gặp shove của một vị trí" |
| 10 | src/components/NashChart.tsx:134 | "Shove khi được fold tới" | "Open shove (được fold tới)" |
| 11 | src/components/NashChart.tsx:135 | "Call vs shove" | "Gặp shove (call / fold)" |
| 12 | src/components/NashChart.tsx:176 | "Cách đọc và giả định (xấp xỉ)" | "Cách đọc và giả định (xấp xỉ, không phải solver đầy đủ)" |
| 13 | src/components/NashChart.tsx:182 | "chỉ all-in hoặc fold" | "chỉ shove hoặc fold" |
| 14 | src/components/NashChart.tsx:200 | `` `${who} call khi ${pos} all-in${…}` `` | `` `${who} call vs ${pos} shove${…}` `` (same suffix) |
| 15 | src/components/StudyTab.tsx:58 | `'Preflop 15–60bb (xấp xỉ)'` | `'Preflop 15–60bb'` |
| 16 | src/components/StudyTab.tsx:120 | `Solve` | `Giải` |
| 17 | src/components/StudyTab.tsx:129, 198 | "chỉ all-in hoặc fold" (both) | "chỉ shove hoặc fold" |
| 18 | src/components/StudyTab.tsx:169 | "Facing shove (call / fold)" | "Gặp shove (call / fold)" |
| 19 | src/components/StudyTab.tsx:180 | visible label "vs shove từ" | "Người shove" (equals its aria-label, WCAG label-in-name) |
| 20 | src/components/PreflopStudy.tsx:28 | `const WHY = …` | delete (unused after #22, #26) |
| 21 | src/components/PreflopStudy.tsx:29 | `'Gặp open all-in'` | `'Gặp shove'` |
| 22 | src/components/PreflopStudy.tsx:110 | h2 "Study — Preflop 15–60bb `<span class="pf-approx">xấp xỉ</span>`" | h2 "Study — Preflop 15–60bb" |
| 23 | src/components/PreflopStudy.tsx:122 | "(chỉ all-in / fold, có ICM + bounty)" | "(chỉ shove / fold, có ICM + bounty)" |
| 24 | src/components/PreflopStudy.tsx:145 | `Solve` | `Giải` |
| 25 | src/components/PreflopStudy.tsx:157 | "người open gặp all-in (reshove)" | "người open gặp reshove" |
| 26 | src/components/PreflopStudy.tsx:271 | the `pf-approx` span in the title | delete the span (the source badge stays) |
| 27 | src/components/PreflopStudy.tsx:233 | `custom === null ? 'Giải' : …` | `custom === null ? 'Giải stack này' : …` |
| 28 | src/components/PreflopStudy.tsx:274 | "không open {raise \| all-in}" | "không open {raise \| shove}" |
| 29 | src/components/PreflopStudy.tsx:275 | " Thử Gặp open all-in hoặc stack sâu hơn." / " Thử Gặp open raise hoặc stack nông hơn." | ` Thử "Gặp shove" hoặc stack sâu hơn.` / ` Thử "Gặp open raise" hoặc stack nông hơn.` |
| 30 | src/components/PreflopStudy.tsx:367 | "Equity vs range {open \| all-in} của" | "Equity vs range {open \| shove} của" |
| 31 | src/components/preflop.css:2 | `.pf-approx { … }` | delete |
| 32 | src/components/DrillTable.tsx:59 | "(mô hình push/fold, xấp xỉ)" | "(mô hình push/fold)" |
| 33 | src/components/SessionReport.tsx:78–80, 135 | `ACTION_WORDS` map + `actionWord()` | delete both; the cell renders `{r.action} → {betterAction(r)}` (shows "fold → shove") |
| 34 | src/components/RangesTab.tsx:27 | h3 "Brush" | "Cọ tô" |
| 35 | src/components/RangesTab.tsx:33 | h3 "Import / Export" | "Range dạng text" |
| 36 | src/components/RangesTab.tsx:36, 37, 38 | "Import", "Export", "Clear" | "Text → lưới", "Lưới → text", "Xoá lưới" |
| 37 | src/lib/drill.ts:48 | `call: 'Call vs shove'` | `call: 'Gặp shove (call / fold)'` (open stays "Open shove (được fold tới)") |
| 38 | src/lib/drillLevel.ts:61 | `'cả call'` / `'chỉ call vs shove'` | `'cả open shove và gặp shove'` / `'chỉ gặp shove'` |
| 39 | src/lib/drillLevel.ts:79 | `' và có cả call vs shove'` | `' và có cả tình huống gặp shove'` |
| 40 | src/lib/preflopStudy.ts:236 (+ doc comment at 230) | `: 'all-in'` | `: 'shove'` ("BB vs BTN shove — 25bb — chipEV") |
| 41 | src/lib/study.ts:147 | "không open-shove" | "không open shove" |
| 42 | src/lib/workerError.ts:13 (+ doc comment) | `action = 'Solve'` | `action = 'Giải'` (messages read `Bấm "Giải".`) |

Comments that quote the old strings (e.g. drillLevel.ts:56, preflopStudy.ts:230) are updated in the same edit; identifiers (`useAutoSolve`, `handsPerSolve`, `coldSolve`, …) are not renamed.

#### Unit tests to update (string expectations only)
- tests/b3-fix.test.ts:187, 189; tests/b4-fix.test.ts:98–102; tests/b6-fix.test.ts:56: `"Solve"` → `"Giải"`.
- tests/p3-preflop-study.test.ts:125: "BB vs BTN all-in — 25bb — chipEV" → "BB vs BTN shove — 25bb — chipEV".
- tests/ta-fix.test.ts:124, 126, 129 and tests/tb-rng.test.ts:142: the levelDesc / levelBanner strings of #38–#39.
- New, in `tests/fix3.test.ts` (≈ 40 lines): `NODE_LABELS` equals `{ open: 'Open shove (được fold tới)', call:
  'Gặp shove (call / fold)' }`; `workerErrorMessage('boom')` is `Lỗi khi giải: boom. Bấm "Giải".`; `nodeTitle` of a
  vsJam node ends in "shove — {S}bb — chipEV"; `levelDesc(2, ['open', 'call'])` is "tay sát ngưỡng, cả open shove
  và gặp shove"; a source scan of `src/components/*.tsx` and `src/App.tsx` finds no `>Solve<`, `'Solve'`,
  `Facing shove`, `Call vs shove`, `Gặp open all-in`, `tất tay`, `8–9 người` or `pf-approx`.

#### QA sweep (qa/scripts + bench)
Edit only the `.cjs`, `.mts`, `.ts` scripts and `bench/app.bench.mjs`. Do not edit `*-results.json` or
`bench/results/**` (they are recorded outputs). After the edits, `grep -rnE` for every old string in
`qa/scripts/*.{cjs,mts,ts}` and `bench/app.bench.mjs` must return only comments and `rec()` description text.

| Old | New | Where (hits) |
|---|---|---|
| `getByRole('button', { name: 'Solve', exact: true })` | `{ name: 'Giải', exact: true }` (keep `exact: true`; "Giải 27bb" and "Giải stack này" must not match) | smoke.cjs:303, 351; bench/app.bench.mjs:149, 157, 427; b3-fixer-ui (7), b3-tester (8), b3-verify-extra (6), b4-tester (3), b5-tester (4), b5-tester-probe-error (2), b5-verify-final (1), fix2-tester (2), p3-tester (2), p3a-tester-explore (1), p3a-tester-probe-stale (2), p3b-tester-explore (2), ux1-tester-explore (4) |
| `textContent === 'Solve'`, `/Solve\|Đang/`, `/^(Solve\|Đang giải…)$/` | `'Giải'`, `/Giải\|Đang/`, `/^(Giải\|Đang giải…)$/` | smoke.cjs:304, 352; b3-fixer-ui:24; b3-tester:24, 28, 132, 167, 258, 271; b3-verify-extra:70; b4-tester:186, 262; b5-verify-final:31 |
| `/Solve/` in b4-tester:276 (error text must not name a missing button) | `/"Giải"/` | b4-tester:276 |
| `'Push/Fold 8–9 người'` | `'Push/Fold'` (all callers use `nav button` + `hasText`, so the shorter name only matches the nav) | smoke.cjs:300, 504, 626, 631; bench/app.bench.mjs:91; 29 more hits in 19 scripts (b2-tester, b2-verify, b3-fixer-ui, b3-tester, b3-verify-extra, b4-tester, b4-verify-final, b5-verify-final, b58-tester, b58-tester-explore, fix1-tester, fix1-tester-explore, fix2-tester, fix2-tester-explore, p3b-tester-explore, tournament-settings, ux1-tester, ux1-tester-explore, verify-round1-extra) |
| `name: 'Preflop 15–60bb (xấp xỉ)'` | `{ name: 'Preflop 15–60bb', exact: true }` (`exact` is required: "Xem Preflop 15–60bb" also exists) | smoke.cjs:526; bench/app.bench.mjs:191 (+ comment 183); fix1-tester, fix1-tester-explore, fix2-tester, fix2-tester-explore, p3-tester, p3a-tester-explore, p3a-tester-lib, p3b-tester, p3b-tester-explore, p3b-tester-queue, p3b-tester-shift (16 hits) |
| `.pfs-results .pf-approx` badge checks | check `details.pfs-why summary` has text "Vì sao xấp xỉ?" and `.pf-approx` count is 0 | smoke.cjs:541; p3-tester:53 |
| `{ name: /Facing shove/ }`, `getByText('Facing shove (call / fold)')` | `/Gặp shove/`, `'Gặp shove (call / fold)'` | smoke.cjs:462; b5-tester:78, 172, 240; b5-verify-bf-locked:23; b5-verify-final:82, 126; fix2-tester-explore:254; fix2-tester-probe:29, 40; fx-B5-ui:43, 66; ux1-tester-explore:341 |
| `getByLabel('Shove khi được fold tới')` / `getByLabel('Call vs shove')` (Nash chart radios) | `'Open shove (được fold tới)'` / `'Gặp shove (call / fold)'` | smoke.cjs:395, 433; b4-tester:81, 89, 96, 100, 232, 243; b4-verify-final:54, 59, 61, 75 |
| Nash chart title regexes `call khi X all-in` | `call vs X shove` | smoke.cjs:397, 400; b4-tester:99, 238, 241 |
| `name: 'Gặp open all-in'` (preflop radio) and `vs X all-in` title regexes | `'Gặp shove'` and `vs X shove` | smoke.cjs:567; p3-tester:99, 100; p3a-tester-explore:93, 105, 106; p3a-tester-stacks:54, 69; fix1-tester:254, 256; fix1-tester-explore:317, 320 |
| p3-tester:103 `/Equity vs range all-in của BTN/`, p3-tester:108 `/không open all-in ở 25bb/` | `range shove của BTN`, `không open shove ở 25bb` | p3-tester:103, 108 |
| `name: 'Import' / 'Export' / 'Clear'` (Ranges) | `{ name: 'Text → lưới', exact: true }` / `'Lưới → text'` / `'Xoá lưới'` | smoke.cjs:169, 171, 173, 176, 180, 186, 189, 194, 200; fix1-tester-explore:167, 168; fix2-tester:92; fix2-tester-explore:106–119 (5); ux1-tester-explore:503, 504, 507 |
| HU intro regex `\(SB all-in hoặc fold` | `\(SB shove hoặc fold` | fix2-tester:99 |
| Session report `/bỏ \(fold\) → tất tay \(shove\)/` | `/fold → shove/` | ta-tester:78 |
| Promotion banner "…có cả call vs shove." | "…có cả tình huống gặp shove." | ta-tester-explore:87 |
| Drill node checkbox `getByLabel(/call vs shove/i)` | `getByLabel(/Gặp shove/)` | ux1-tester-explore:297 (+ message 314) |
| b58-tester:76 `/xấp xỉ/.test(plan)` | `/mô hình push\/fold/.test(plan)` | b58-tester:76 |

Not changed: b1-verify:182 (site presets keep "(xấp xỉ)"), b2-tester:250 (ICM merged status), p3b-tester:62
(tooltip), every "Giải {S}bb" selector (smoke.cjs:572, bench/app.bench.mjs:215, p3-tester:115), the `Người shove`
aria-label selectors and all bench metric ids / `bench/budgets.json`.

#### Acceptance criteria
1. Every string in the "Exact string changes" table reads as specified on the preview build; no other user-visible
   string changes.
2. No logic change: the diff under `src/` only edits string literals, JSX text, comments, the unused `WHY` const,
   the `.pf-approx` CSS rule and the `ACTION_WORDS` map; `git diff --stat src/lib` lists only drill.ts, drillLevel.ts,
   preflopStudy.ts, study.ts and workerError.ts. Every existing unit test passes, either unchanged or with only its
   string expectation updated as listed.
3. The nav shows "Trainer · Study · Ranges · Equity · Push/Fold · ICM", and at 390 px the strip still keeps the active
   tab in view (B-70 behaviour unchanged).
4. No button with the text "Solve" exists in any view. Each solve button reads "Giải" (busy: "Đang giải…"). In
   Preflop 15–60bb, after "Huỷ", exactly one button has the exact name "Giải" (the "Stack khác" button reads "Giải
   stack này" or "Giải {S}bb").
5. Worker-error messages end in `Bấm "Giải".` in Push/Fold (multi + HU) and Study. Drill and Nash-chart messages keep
   their own button names ("Thử lại", "Tính chart", "Tải lại chart").
6. The spot names in Study push/fold, Nash chart, Drill config, Drill history / session-report group tables and
   Preflop 15–60bb are exactly the glossary terms: "Open shove (được fold tới)", "Gặp shove (call / fold)" (Preflop:
   "Gặp shove"), "Gặp open raise", "Open (RFI)". "Facing", "Call vs shove", "Gặp open all-in" and "tất tay" occur
   nowhere in the rendered app.
7. The worst-mistakes table in the session report shows e.g. "fold → shove" and "hết giờ: fold → call".
8. Each view in the "xấp xỉ" table renders the word "xấp xỉ" exactly once outside the exempt notes. Check with
   Playwright: the `innerText` of `main` on the default state of each view.
9. Nash chart titles read "BB call vs SB shove…", and preflop facing-shove titles read "BB vs BTN shove — 25bb —
   chipEV".
10. `npx tsc -p .`, `npm test`, `npm run build` and `qa/scripts/smoke.cjs` pass. `bench/app.bench.mjs` runs to
    completion, and no budget changes or regresses beyond noise.

#### UI notes
- Keep the quoted-button form `Bấm "Giải"` from workerError.ts for the new stale line (#4).
- "Giải stack này" is wider than "Giải": check that the "Stack khác" row still wraps cleanly at 390 px (it wraps
  today; no CSS change expected).
- The Ranges buttons keep their order; "Text → lưới" uses the arrow character U+2192, as the rest of the UI does.

#### Poker / maths notes
None. No solver, EV, range or ICM code changes. Naming the preflop vsJam node "Gặp shove" is correct: at 15–60bb the
node is the opener's all-in open, which the push/fold views also call a shove. "All-in" stays as the preflop action
name because there it also covers 3-bet and 4-bet jams.

#### Test plan
1. `npm test`: updated expectations plus `tests/fix3.test.ts`.
2. `smoke.cjs` against `vite preview` (CI also runs it).
3. The tester runs the swept scripts most affected: b3-tester, b4-tester, b5-tester, p3-tester, p3a-tester-explore,
   p3b-tester, fix1-tester, fix2-tester and ta-tester, plus a 390 px pass over every view for AC 3, 4 and 8.
4. The performance engineer runs `bench/app.bench.mjs` once (selectors only, so there should be no metric change).
5. QA round: the tester and the ux-critic. The poker-critic only checks the glossary rows.

#### Out of scope
- Renaming the Trainer / Study / Ranges / Equity / ICM tabs, and the jargon pass (B-66: "Effective stack",
  "exploitability", "RFI"…).
- Copy in the ICM tab and the settings drawer, except that both must still render.
- Layout, CSS (except removing `.pf-approx`), behaviour, schema.
- Recorded QA outputs (`qa/scripts/*-results.json`, `bench/results/**`) and old QA reports.
- B-81 (Ranges one-click import of tournament ranges); the Ranges button rename here is copy only.

#### Estimate
| Part | Changed lines |
|---|---|
| Source (14 files, 42 rows above) | ≈ 70 |
| Unit-test expectations + `tests/fix3.test.ts` | ≈ 55 |
| QA sweep (≈ 200 hits in ≈ 40 scripts, mostly mechanical) + bench | ≈ 210 |
| **Total** | **≈ 335** (one PR; S/M effort, about half a developer cycle) |

#### Files
src/App.tsx; src/components/{MultiPushFold, SolverTab, NashChart, StudyTab, PreflopStudy, DrillTable, SessionReport,
RangesTab}.tsx; src/components/preflop.css; src/lib/{drill, drillLevel, preflopStudy, study, workerError}.ts; tests
listed above; qa/scripts as listed; bench/app.bench.mjs.

#### Order after FIX-3
1. **B-59 + B-22 "drill realism + speed"**, with:
   - B-24: retention + modulepreload, in one migration with the `drill_decisions_stage_check` change;
   - B-25: worker cache policy + cooperative cancel, which also fixes B-58 R-5;
   - B-32: the level policy object.
   It can run in parallel with B-79 (toolchain majors).
2. **Phase 3 batch 2: B-44.** B-80 (React 19) can run in parallel.
3. **Phase 3 batch 3: B-45.**
4. **T-7**, then **T-9**.
5. **UX-2** (B-73 + B-72), B-66, B-75 and B-81 by score between these.

_Earlier "Next" specs (FIX-2, FIX-1, "Bàn của tôi", UX-1, B-43, …) are in git history._

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-44 | P3-2: 4-bet to size + 5-bet jam branches, Study nodes vs 3-bet / vs 4-bet / vs 5-bet jam, ICM + PKO terminal payoffs (pot lottery through ICM, PREFLOP.md §2.4), chipEV ↔ ICM comparison | feature | user plan Phase 3 batch 2 (+ dogfood U-15 "no ICM / bounty at 15–60bb", U-4 "BB vs BTN 25bb 3-bet 0%" = known P3-1a P-5) | high | 3 |
| B-45 | P3-3: Trainer drills for every preflop node (Fold / Call / Raise / 3-bet / 4-bet / All-in) | feature | user plan Phase 3 batch 3 (+ dogfood U-15: the grinder's #2 request) | high | 3 |
| B-46 | Preflop: SB limp-or-raise tree (BB vs limp check / iso / jam; SB vs iso fold / call / jam), honours `open.sb` | feature | PM P3-1 (ROADMAP "SB complete") | med | 3 |
| B-47 | Preflop: multiway (cold call + squeeze, BB overcall) beyond the one-responder model | feature | PM P3-1 (+ dogfood U-4 "SB vs BTN 40bb all-in 16%" = known P3-1a P-2, BB-only flats) | med | 3 |
| B-48 | Preflop: per-seat stacks (final table) in the preflop solver | feature | PM P3-1 | med | 3 |
| B-49 | Preflop: calibrate the equity-realization factors against our own postflop solver, then replace them by postflop sub-solves | feature | PM P3-1 | med | 4 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills; spot builder (pick position, stacks, action, then drill) | feature | user + docs/TRAINER.md (+ dogfood U-15) | med | 3 |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-22 | Drill: first ICM bubble/ITM spot p90 ~9–10 s (> 8 s budget); parallel ICM payoffs across workers (perf F-1 opt 3) or runtime spot pool in IndexedDB. Dogfood U-9 (production, 1,000 runners, bubble, ICM, call + shove, 5–20bb): with quick answers the pre-solve does not keep up, and every 3rd–4th hand waits 1.8–4.8 s (3.8 s, 0.01, 0.01, 1.8 s, 0.01, 0.01, 2.8 s). `app.drill.next.icm` assumes 3 s on each feedback, so also bench a 1 s answer cadence (Cấp 4, timebank) | perf | QA B-6 perf + dogfood U-9 | med (raised: user-visible) | 2 |
| B-24 | drill_decisions retention (keep newest ~5k/user) + compact `spot` (perf F-4); modulepreload for the drill chunk (F-5) | perf | QA B-6 perf | low | — |
| B-25 | Worker: shared-cache admission policy instead of caller `cache` flag; merge drill/study worker branches; cooperative cancel instead of terminating the worker, which also fixes B-58 reviewer R-5 (rotation cache lost on Chia lại / Huỷ) | chore | simplify B-6 + QA B-58 R-5 | low | — |
| B-26 | Trainer: sync the difficulty level + adaptive window to Supabase (v1 keeps it in localStorage per user/device) | feature | PM T-A | low | — |
| B-27 | Session report: filters (stage/stack/position/grade) and export/share a hand (TRAINER.md §5) | feature | PM T-A | low | 6 |
| B-29 | Session report: per-node weakness map ("too loose / too tight" per hand class) and a leak summary splitting EV lost into played −EV vs folded +EV hands | feature | QA T-A poker-critic ideas | med | 6 |
| B-30 | "Drill lại" spaced repetition: re-queue a replayed spot still answered wrong a few hands later, retire it after two correct answers (with T-8) | feature | QA T-A poker-critic ideas | med | 6 |
| B-31 | Trainer: separate adaptive level per node type (open vs call; ICM bubble calls are much harder than opens) | feature | QA T-A poker-critic ideas | low | 2 |
| B-32 | Drill code structure (deferred from the T-A simplify): running aggregates for the session report and session panel instead of recomputing over every record per answer; a per-level policy object (node types, dealing, gate, copy) replacing the level special cases, which also drops stale queued call spots after a demotion to Cấp 1; a replay queue instead of the replay run's cursor + `left` set; debounced localStorage writes (level state, local history) | chore | simplify T-A | low | 2 |
| B-33 | Drill RNG: mixed status stability-aware (QA T-B P-1 option c): the solver reports a class's frequency at an intermediate CFR+ checkpoint (e.g. the average over the last half of the iterations) next to the final one, and a class is mixed only when both are in 10–90% and agree within 0.10; needs a snapshot in `solveMultiPushFold`, a new result field through the worker, study reports and caches. Until then RNG grading is EV only and "Đúng tần suất" is informational | feature | QA T-B poker-critic P-1 / fixer | med | 2 |
| B-34 | Drill: frequency-answer mode ("bao nhiêu % shove?" on borderline hands, scored by the distance to the solver frequency, same convergence caveat), paired with the B-6 range-paint mode | feature | QA T-B poker-critic ideas | low | 6 |
| B-35 | Study: stability-tagged charts (solver frequency ± the last-half vs full average), so students see which cells are noise (with B-33) | feature | QA T-B poker-critic ideas | low | 2 |
| B-36 | Drill speed analytics: decision-time distribution per node type and per grade ("slow but correct" vs "fast and wrong"), flag wrong answers in < 1 s (autopilot leaks), per-hand time column in the session report | feature | QA T-B poker-critic ideas | low | 6 |
| B-37 | Drill: progressive timebank (15 → 10 → 8 → 5 s as the speed stats improve) instead of Cấp 4's fixed 10 s | feature | QA T-B poker-critic ideas | low | 2 |
| B-38 | Drill Cấp 4: bias dealing toward bubble / ITM call nodes (ICM pressure at speed; with B-31) | feature | QA T-B poker-critic ideas | low | 2 |
| B-41 | Drill: persist the Tự chọn RNG / speed toggles and timebank seconds (localStorage per user, like the level state; in memory only since T-B) | feature | QA T-B tester note / fixer | low | 2 |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-59 | Drill realism: a "mid" drill stage (ICM with the realistic field, labelled "gần chipEV"; needs the `drill_decisions_stage_check` schema change), non-hero seats from `drawFieldStacks` around the stage average with no 20bb cap (only the drilled confrontation ≤ 20bb, `pushFoldNodeOk` from B-58), levels moving mid → bubble → ITM / FT bubble → FT + PKO / satellite, drop "Đầu giải 1.000/1.000 · 5–15bb" as a default level; consider the degenerate-node skip for the random drill. PC done (dogfood PC §B-59). **Next after the B-58 package** | feature | dogfood U-8, D-8 | 4.5 (3×3÷2) | 2 |
| B-68 | ICM: Future Game Simulation (FGS) option next to Malmuth–Harville (ROADMAP "FGS later") | feature | dogfood U-15 | 1 (2×2÷4) | 2 |
| B-72 | A11y II: roving tabindex + arrow keys on 13×13 grids (169 tab stops today), Ranges cells as buttons with keyboard paint, sub-mode toggles as tablists / `aria-pressed`, `aria-live` on Study / ICM status lines | a11y | dogfood D-11 rest | 4.5 (3×3÷2) | — |
| B-73 | Design system (docs/DESIGN-TOKENS.md Part 2): `HandGrid` replacing the 4 grid implementations, `ActionLegend` on every grid (Push/Fold and the drill mini grid have none), single-hue Nash ramp (colour-blind safe), Preflop label contrast, grid + detail side by side ≥ 1100px, larger phone labels, type / space / radius scales, 40px touch targets, drawer field groups (hide "Tốc độ"), active tab ≠ primary button. Retire the `--raise` / `--call` aliases | ux | dogfood D-1 rest, D-5 rest, D-9 rest, D-10, critic "design system" | 2 (4×2÷4) | — |
| B-75 | Brand identity (ROADMAP "Brand identity"): name, logo, display font with Vietnamese diacritics, signature colour that is not an action colour, Vietnamese grade names / badge shapes; user approves name and logo | feature | dogfood D-13 + ROADMAP | 1.5 (3×2÷4) | — |
| B-76 | Push/Fold + Study: one-click "Bàn PKO mẫu" (realistic mixed-stack table drawn like the drill: log-normal around the average, bounties from `drawBounties`) — writes to the saved settings, needs a UX decision (confirm / undo) | feature | dogfood PC §B-61 rec. 1 | 3 (3×2÷2) | 2 |
| B-77 | PKO "cover map" in drill / Study feedback: who covers whom, each seat's bounty in bb | feature | dogfood PC idea 2 | 3 (3×2÷2) | 2 |
| B-78 | Drill "AA fold" challenge pack: ~20 curated satellite / FT-bubble spots where premiums fold, mixed with "call AA vs a tiny stack" counter-examples (needs T-9 saved drills) | feature | dogfood PC idea 4 | 2 (2×2÷2) | 6 |
| B-79 | Toolchain majors: vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 (clears 6 dev-only `npm audit` findings incl. 2 critical tinypool via vitest; prod audit 0); bench / build:preflop must stop calling `node_modules/vite-node/vite-node.mjs` | chore | PM FIX-1 triage (stale Dependabot major branches) | 4.5 (3×3÷2) | — |
| B-80 | React 18→19 (+ @types/react, @types/react-dom), @vercel/analytics 2, @vercel/speed-insights 2; full smoke + tester re-run (after B-79) | chore | PM FIX-1 triage (stale Dependabot major branches) | 2 (2×2÷2) | — |
| B-81a | Ranges import: a running import that finishes while the Ranges tab is closed, after the tournament settings changed, lands on an empty grid with the old settings (its name still states the table/stack). Needs the settings readable outside React | bug | B-81 review-final | low | — |
| B-81b | Ranges import: make "Study → Preflop 15–60bb" in the approximation note a real link (needs tab routing, e.g. a hash/route per tab) | feature | B-81 poker-critic P-7 | low | — |
| B-81c | qa/scripts/verify-round1-extra.cjs fails 3 checks on main too (equity: editing hand / board clears result; trainer: F after other tabs): stale script or real regression — check | chore | B-81 tester + fixer | low | — |
| B-82 | Ranges loses the painted range on any tab switch (`App.tsx` unmounts `RangesTab`, state is component-local): keep the work in progress in a module store (signed-out users have no other way to keep it; more visible since B-67 starts the editor empty) | bug | QA FIX-2 T-3 (shipped in PR #36, `rangesWork` module store) | 3 (2×3÷2) | — |
| B-83 | Satellite drill: fast answers still hit a solve (`app.drill.satellite.next` 20–25 ms at 3 s reading time, but 1 s → 2/24 hands at 0.4–1 s, 0.3 s → 8/24 at 0.5–2.5 s): scenario spots are uncached and often give fewer than `handsPerSolve('icm')` = 3 reports, so keep two solves in flight (pre-solve depth 2) when the last solve returned fewer than 3 hands; with B-25 / cooperative cancel | perf | QA FIX-2 perf F-2 (B-58 perf F-7) | 2 (2×2÷2) | — |
| B-84 | Tech debt: drop the unused `drill_results` table and `drill_stats` view (the cash RFI trainer's, unused since B-67) from `supabase/schema.sql`, after a verified DB backup; keep the schema idempotent (`drop view if exists` / `drop table if exists`) | chore | FIX-2 /simplify | low | — |
| B-86 | Equity loses its inputs (ranges, board, result) on any tab switch, same root cause as B-82 (`App.tsx` unmounts the tab, state is component-local): move them into a module store like `rangesWork` | bug | /simplify B-82 (fix in progress: weekly improve-loop 2026-12-21, `equityWork` module store) | low | — |

### Deferred from the P3-1a QA round (fixer, 2026-12-04; reports in qa/reports/P3-1a/)
- **B-43 (1b grid):**
  - Perf F-7: canonical sub-game keys. With a BB ante or no ante, opener k's sub-game depends only on the seats behind
    it, so 9-max LJ ≡ 6-max UTG (tested, PREFLOP.md §5.3). Key on `[behind = n − 1 − k, HU flag, ante, S, open, model…]`
    and remap seats when serving. This saves re-solves on a table-size change and cuts the grid by ×0.58 (not for
    classic antes).
  - Perf F-8: the §8 format (all infosets, base64) is 9.0 MB raw, over the 4 MB budget, and 8- / 9-max files exceed
    12 KB gz. Decide: (1) mask unreached classes to a canonical action before quantizing; (2) F-7 dedup; (3) reach-sparse
    rows or binary assets; or restate the budget as total gz (≈ 1.9 MB gz unmasked, no dedup).
  - Perf F-9: recompute EVs on load lazily per requested opener (a whole 9-max file costs ≈ 30–40 ms, over the 20 ms of
    §8; one opener ≤ 6 ms), in the worker. Build-time estimate ≈ 27 min single-thread before the P3-1a alternating-update
    speedup, which needs 1.3–2.5× fewer iterations (re-measure).
  - Poker-critic idea 4: a fast sanity dashboard script (RFI per position, BB defence per opener, reshove share at 20 / 25
    / 40 / 60bb) to check the grid against the §5.4 bands before files are generated.
- **B-44 (4-bet to size, ICM):**
  - Poker-critic P-5: small 3-bets are rare at 20–30bb (BTN vs CO 0.8%, BB vs BTN 0.1% at 25bb). Consider IP 3-bets of
    2.5× at ≤ 40bb (modern MTT ≈ 2.2–2.7×) once 4-bets to size exist. Measured with IP 2.5×: 1.9 / 1.8 / 2.6%, so the
    sizing is not the main cause (the flat rule and the post-3-bet truncation are). Until then the UI could say "3-bet
    nhỏ hiếm ở 20–30bb trong mô hình này; phần lớn là all-in". Knife-edge worth a comment: at 25bb with a 1bb BB ante the
    BB's small 3-bet exists only by equality (8 ≤ 24/3); a 1.25bb ante removes it.
  - Poker-critic P-3 remainder: at 40bb the BB still jams 14.4% over a BTN open (small 3-bet 0.7%), and the BTN 4-bet-jams
    16% of its range over an 8bb 3-bet. This comes from the fold / call / jam truncation after a 3-bet (labelled in the
    UI). Re-check it with 4-bet to size.
  - Perf F-4: Huỷ terminates the worker and drops every cache (push/fold, Study, preflop). Use cooperative cancellation
    (a SharedArrayBuffer flag checked in onProgress; needs COOP / COEP) or keep the caches in a long-lived second worker.
    Once that exists, also abort a superseded solve that is < 50% done (F-5; today it finishes and lands in the cache).
- **B-46 (SB limp):** poker-critic P-6: the SB is raise-or-fold, so the BB-vs-SB node is the least representative one.
  Add to the SB notice "BB vs SB cũng dựa trên SB chỉ raise".
- **B-47 (multiway):**
  - Poker-critic P-2: BB-only flats make the IP jams / 3-bets of the responders before the BB too wide (deviation
    recorded in PREFLOP.md §1.3).
  - Poker-critic idea 5: IP flats with a realization penalty per player left to act (e.g. −0.05 per seat behind) as a
    cheap step before real multiway trees.
  - Poker-critic P-6: with the P-1 fix, UTG at 40–60bb is 19–19.5%, about 1–3 points wider than the references, because
    there are no IP flats or squeezes. It is labelled; no change.
- **B-49 (calibration):**
  - Poker-critic idea 3: `gamma` and the SPR ramp are in `REALIZATION` (P3-1a P-1), ready to fit per role and hand bucket
    against our postflop solver.
  - Poker-critic idea 1: show the break-even share next to the equity on facing nodes ("Cần 18.2% pot share để call; tay
    này nhận ≈ 14% sau hiện thực hoá").
  - Poker-critic idea 2: a "realization off" teaching toggle (gamma = ip = oop = 1).
  - With no ante the BB defence vs BTN at 25bb is 44.8% (a little tight, right direction).
  - EVs of actions a class never takes depend on barely trained later nodes. Up to ≈ 1bb apart between two
    0.002-equilibria, e.g. J2s UTG raise, while fold is clearly best in both. Consider showing "—" for an action whose
    EV rests on unreached nodes.

### Deferred from the P3-1b QA round (fixer, 2026-12-10; reports in qa/reports/P3-1b/)
- **B-49 (calibration):**
  - Poker-critic P-1 (suited connectors): at every stack the BTN folds 87s–54s while it opens K2o / Q7o / J8o (8-max BB
    ante, open 2: 87s–54s 0–2% at 20–60bb; K2o 99%, Q7o 99%, J8o 84–98% at 40–60bb). At 40–60bb the reshove share is
    in or below the references, so the cause there is the realization model: suited gets one flat +4% and there is no
    connectedness / playability term. Add a per-class playability term and fit it against our postflop solver. Add a
    dashboard band with it: BTN 40bb (8-max BB ante, open 2) opens ≥ 4 of {98s, 87s, 76s, 65s, 54s} at ≥ 50%; the grid
    must then be regenerated. The "Vì sao xấp xỉ?" copy already names the cause (fixed in the QA round).
  - Poker-critic P-2 (open size): BB defence vs the BTN drops 21 points from a 2bb to a 2.5bb open (25bb BB ante 65.7 →
    44.8; 40bb 70.2 → 48.9; vs UTG 25bb 38.8 → 20.6) where the references show ≈ 8–12 points. A block of BB hands sits
    on the 18.2% → 23.1% pot-share threshold after γ = 2.3 stretching and OOP ×0.88. Calibrate the slope of the BB's
    realization near a 20% share (γ per role, the OOP factor of SRP calls). Magnitude band for the dashboard (warns
    today): BB defence vs BTN 2.5bb ≥ vs 2bb − 14 points at 25 / 40bb with a BB ante.
  - Poker-critic P-3 residue: the shown EVs below 2% own reach now use best-response continuations (PREFLOP_DISPLAY_EPS).
    Rows above 2% can still read up to ≈ 0.1bb below their best-continuation EV (counts in qa/reports/P3-1b/fixer.md).
    The clean fix is in the solver: discount the early uniform iterates in the average (weights t² or delayed
    averaging).
  - Poker-critic P-9 / idea 3: deep-stack open-jam nodes below 2% (SB 40bb 1.2%, BTN 25bb 0.8%) are indifference noise
    between raise and jam; consider folding them into "tình huống hiếm" with an explanation.
- **Perf F-5 (repo growth):** policy written in PREFLOP.md §8.9 (one data commit per PR, built last; revisit at
  ~25 MB packed history or a > 5 MB raw generation, then move the data out of git).
- **Perf F-6 (bench tooling):** `host.cpu.control` (integer ALU loop) does not see allocation / GC / memory-bandwidth
  noise (equity.2way −31%, icm.report +60%, drill.report +127% on unchanged code). Add an allocation-heavy second control,
  raise app `RUNS` 3 → 5 (or min-of-medians over two passes), and flag a regression only beyond the controls' delta
  + 10%. → FIX-2 QA perf round (with B-58 F-8).
- **Perf F-8 (headroom):** `preflop.grid.file.max.gzip` and `preflop.grid.total.raw` sit at 92–93% of budget; the next
  model changes (B-44 / B-47 / B-49) may cross them. Fallbacks in PREFLOP.md §8.2 (1/100 rows for late nodes, split
  `ring`); a binary payload would be −23% gz (771 vs 1,005 KB) but loses CDN JSON compression — last resort.
- **Tester T-5:** `qa/scripts/tb-tester.cjs` "timeout shows as hết giờ in the worst list" is flaky (random drill spots);
  assert on a deterministic spot. → **in FIX-2** (with B-65(c)).
- **Poker-critic P-6 polish:** the footer's "/ lượt tới BTN" would read better as "khi fold tới BTN" (1a copy, shared
  by the on-demand footer and tests). → shipped in FIX-1.

### Deferred from the B-58 QA round (fixer, 2026-12-10; reports in qa/reports/B-58/)
Triage 2026-12-11 (FIX-2): R-5 → B-25; F-3 → FIX-2 (developer); F-7 and F-8 → FIX-2 QA perf round (bench only).
- **Reviewer R-5 (rotation cache loss on abort):** with Xoay button, "Chia lại" / "Áp dụng & chia lại" / "Huỷ" during
  the prefetch terminates the worker (`stopRun` → `ctl.abort()`), and every table solve already cached (LRU 24) is lost,
  so the next rotation re-solves each button position (seconds each with ICM 8–9-max). Options: in table mode let the
  in-flight prefetch finish and drop its result (same game set, useful for the cache), or a cooperative "cancel" message
  the solver checks between iterations instead of terminating the worker.
- **Perf F-3 (lazy drillTable import):** DrillRun imports `lib/drillTable` statically, so every random-drill user
  downloads its 1.3 KB gz chunk. Load it in `prepareTable` with `memoImport(() => import('../lib/drillTable'))`, like
  the satellite chunk. Bytes only (DrillRun is prefetched on mount).
- **Perf F-7 (satellite next-hand bench):** satellite spots return fewer than 3 drillable reports in ~40% of solves, so
  the next hand needs a new solve more often (cold solve median 2.5 s, p90 3.7 s). Add `app.drill.satellite.next`
  (budget 500 ms, like `app.drill.next.icm`) in the next perf round.
- **Perf F-8 (bench method):** `host.cpu.control` (single-thread loop) reads normal under multi-agent contention that
  slows unchanged code up to 2×. Until the control measures contention (a 4-thread worker loop, or the load average
  recorded with each run), confirm drill / app deltas with an interleaved origin/main A/B. (Related: P3-1b perf F-6.)

### Dogfood 2026-12-10: finding → backlog map (PM, 2026-12-10)
Every finding is mapped. Report IDs: player U-1…U-16, ux-critic D-1…D-13.

**Player findings**
- U-1 → B-58 (drill on the settings' table) and B-56 (UI note + drawer copy, UX-1).
- U-2 → B-61 (PC).
- U-3 → B-60 (PC).
- U-4 → split by cause; see "U-4 cross-check" below.
- U-5 → B-51.
- U-6 → B-50 (a, b), B-53 (c, d) and B-70 (e).
- U-7 → B-70.
- U-8 → B-59 (PC), plus the bounty part in B-61 and the FT bounties in B-58.
- U-9 (slow bubble deals) → B-22 (existing perf item, updated).
- U-10 (ICM field groups) → B-64. The hand-off called this "U-9"; in the report it is U-10.
- U-11 (Equity errors in English) → B-9 (existing, now UX-1). The hand-off called this "U-10"; in the report it is
  U-11.
- U-12 → B-65.
- U-13 → B-52 (landing, UX-1) and B-66 (beginner mode).
- U-14 → B-67.
- U-15 → existing items: B-45 (15–60bb drills), B-44 (preflop ICM / PKO), T-9 (spot builder), B-58 ("play my FT"),
  B-46 (SB limp), T-8 / Phase 6 (leak tracking), Phase 7 (HH import), Phase 4 (postflop). New: B-68 (FGS).
- U-16 → B-69.

**UX-critic findings**
- D-1 → B-55 (tokens and non-preflop grids, UX-1) and B-73 (rest, Nash ramp).
- D-2 → B-52.
- D-3 → B-70.
- D-4 → B-50.
- D-5 → B-54 (UX-1) and B-73 (Preflop labels); the disabled buttons go to B-52 / B-74.
- D-6 → B-51.
- D-7 → B-71 (copy), B-66 (jargon) and B-67 (legacy cash).
- D-8 → B-56 (UI) and B-59 (mid stage).
- D-9 → B-57 (UX-1) and B-73 (field groups).
- D-10 → B-73.
- D-11 → B-54 (UX-1) and B-72.
- D-12 → B-74.
- D-13 → B-75.

**U-4 cross-check against the P3-1a labelled limits**
The labelled limits are: BB-only flats, no squeeze, chipEV, the realization model, and the fold / call / jam truncation
after a 3-bet.
- **"SB vs BTN 40bb all-in 16%":** explained by BB-only flats. The SB cannot flat, so it continues by jamming
  (P3-1a P-2, PREFLOP.md §1.3). This is labelled, so it goes to B-47 with no new item.
- **"BB vs BTN 25bb: T7s jams 98%, 3-bet 0.0%":** explained by P3-1a P-5 (small 3-bets are rare at 20–30bb in this
  model) plus the truncation after a 3-bet. This is labelled and goes to B-44, with no new item.
- **"BTN RFI 25bb folds 98s–54s, T7s, T9o but opens K2o, K3o, Q8o, Q5s, J9o; 22 jams 100%":** the labelled limits do
  **not** explain this hand-class ordering. It is a genuine open question and goes to **B-62** for the poker-critic.
  - Likely suspects: the realization model gives no playability credit to suited connectors (B-49), and reshove-heavy
    defence favours blocker / high-card hands at 25bb.
  - Ranges are not changed until the report.
- **Default nodes:** a UX issue, B-63 (after B-43, because it touches `PreflopStudy.tsx`).

**Needs poker-critic input before any change**
- B-60 (satellite scenarios and the bb equivalent).
- B-61 (PKO default: model or default?).
- B-62 (BTN 25bb ordering).
- B-59 (mid-stage model).
- Light checks, which can run alongside the implementation: B-58 (nodes of a fixed table), B-64 (display rule), and
  B-65 part (a).

Done: the poker-critic preflight is in `qa/reports/dogfood-2026-12-10/poker-critic.md` (verdicts for B-58…B-65(a) and the
new P-1, fixed in B-43).

**Queue (updated 2026-12-10 after B-43 and UX-1 shipped; PC preflight done)**
1. Package "Bàn của tôi": B-58 + B-60 + B-61 + B-65(a) (spec under "## Next").
2. B-59 (mid stage, realistic field, level progression; schema change).
3. B-63, then B-70.

Updated 2026-12-11: FIX-3 shipped (PR #35); next is B-59 + B-22 (see "Order after FIX-3").

## Done
| ID | Title | PR/commit |
|---|---|---|
| — | QA round 1 fixes, exact equity matrix, QA + improvement agents | merge 33ad6cd |
| B-1 | Tournament settings model + settings panel | PR #12 |
| B-2 | ICM engine + bubble factors + ICM calculator tab | PR #14 |
| B-3 | Multiway push/fold solver (≤ 20bb): shove + call-off from every seat, antes, chipEV / ICM / PKO | PR #17 |
| B-4 | Nash chart view: max stack to shove / call per hand per position | PR #19 |
| B-5 | Study view: spot picker, shove/call grid, EV per hand, chipEV ↔ ICM and bounty comparisons | PR #21 |
| B-6 + T-1 | Tournament drills (shove/call/fold by stage, EV-loss grades, history) | PR #22 |
| T-2 + T-4 | Difficulty levels 1–2 with adaptive gates, session report + "Drill lại" (package T-A; spec in git history) | PR #24 |
| T-5 + T-3 | RNG mode + timebank, drill levels 3–4 (package T-B; spec in git history) | PR #26 |
| B-42 | P3-1a: tournament preflop solver + Study "Preflop 15–60bb" (chipEV, logit realization model; spec in git history + docs/PREFLOP.md) | feat/P3-1-preflop-solver |
| UX-1 (B-50..B-57, B-9) | Dogfood quick wins: mobile overflow, drill landing/focus/marking, touch, contrast + focus ring, action-colour tokens, stage note, sticky drawer footer, Vietnamese errors | PR #29 |
| B-43 | P3-1b: shipped preflop grid (189 files, content-hash dir), lazy loader, instant stack switching, P-1 off-path EV fix | PR #30 |
| B-62 | BTN 25bb RFI ordering: PC report (not a solver bug; one-responder reshove pressure + no playability term); labelled in "Vì sao xấp xỉ?" in B-43. Root-cause fix tracked in B-44 / B-47 / B-49 | PR #30 |
| B-28 | `drill_decisions_session_idx` index | T-A code-review (schema.sql) |
| B-40 | `bundle.display.js` budget: verified on main (0.35 KB raw / 0.3 KB gz in bench/budgets.json; measured 0.29 / 0.25 KB 2026-12-10) | closed in FIX-1 triage (already on main) |
| B-39 | Bench noise note (hover.max / tableField near budget on a slow host): closed, no code change; re-open only if both fail with a normal `host.cpu.control` (perf F-6 tooling note stays) | closed in FIX-1 triage (not a bug) |
| FIX-1 (B-7, B-8, B-11, B-19, B-63, B-70, B-74a) | Range round-trip + strict frequencies, dead-worker restart, shipped Nash charts win, Preflop Study defaults, header/nav redesign, empty states | PR #31 |
| FIX-2 (B-16, B-17, B-20, B-21, B-23, B-10, B-64, B-65, B-67, B-69, B-74) | Cash content removed (B-67), all-seated rule (ICM/drill), effective-stack titles, merged ICM field row, worst-list threshold, paste-box errors, `<0.01%`, shared GridPlaceholder, tests typechecked in CI | PR #33 |
| FIX-3 (B-71) | Copy pass: one Vietnamese name per spot ("Open shove", "Gặp shove", "Gặp open shove"), "Solve" → "Giải", tab "Push/Fold", one "xấp xỉ" disclosure per view (Preflop on the first screen), session report "fold → shove" | PR #35 |
| B-85 | Stale QA scripts fixed (no real app bugs found): p3a-tester-stacks / -explore / -probe-stale (P3-1b snapping grid slider, "Stack khác", title badge; superseded-solve latency now info-only), fix1-tester-explore (99:1.00 → 99 accepted, third round trip must be identical), b5-tester (PKO needs per-seat stacks, B-61), ta-tester-explore (only `.scroll-x` / `header nav` may overflow), fix2-tester-explore ("min-cash" is a tournament term; payout fixture sums to 100%), b3-fixer-ui (B-61 bounty copy), ux1-tester-explore (skip `.nc-placeholder` grids) | PR fix/b85-qa-scripts |
| B-81 | Ranges: "Nạp range giải đấu" — one-click import from Preflop 15–60bb (shipped grid first, live solve otherwise; effective-stack default, honest names such as "3-bet/shove", SB-limp / ICM / model notes) and from the Nash chart (push / call at 1–20bb, edge hands listed); confirm before replacing a painted range. Spec docs/specs/B-81.md | PR feat/b81-range-import |
| B-66 | Beginner mode: 27-term Vietnamese glossary (poker-checked, tied to the scoring constants by tests), click/tap/keyboard <Term> popovers, one short intro per tab, header "?" → "Thuật ngữ" dialog with search; default ON on a fresh device, OFF for existing users; prefs per device + account (Supabase user metadata, validated, no schema change); drill timebank pauses while the glossary is open. Spec docs/specs/B-66.md | PR feat/b66-beginner |
| B-58 + B-60 + B-61 + B-65a | "Bàn của tôi" drill on the settings table (rotating button, plan preview), satellite scenarios incl. safe-vs-medium fold-AA spots and "% một ghế", PKO defaults (bountyMean, ratio warnings, PKO off for uniform stacks), call verdict copy | feat/B-58-my-table |
| B-66a | Perf: @supabase/supabase-js is a lazy chunk (getSupabase accessor; loaded at startup only for a stored session / auth callback URL, else on sign-in or data use); production-env index.js 123.1 → 64.8 KB gz (spec docs/specs/B-66a.md) | feat/b66a-lazy-supabase |
| B-66b | Bench: dummy-Supabase-env build records bundle.index.js.prod.* and bundle.supabaseClient.js.prod.* with budgets | feat/b66a-lazy-supabase |
- Note (FIX-2): qa/scripts/b2-verify.cjs fails at `fill("NaN")` on a number input in the ICM tab (Playwright refuses it) on main too — fix the script. → in FIX-2 (QA-1; cause: `.panel.first()` no longer holds the "(N entry" text).
