# UX-1 fixer report (fix/ux-dogfood-1, worktree /home/user/wt-ux-1)

**Inputs:** qa/reports/UX-1/reviewer.md (R-1..R-9) and tester.md (T-1..T-6 plus observations). I deduplicated R-1 with T-1 and T-2, since they describe the same drawer footer.

**Mergeability rules followed:**
- No edits to src/lib/preflop*.ts, PreflopStudy.tsx, preflop.css, display.ts / PF_COLORS, or the preflop section of smoke.cjs.
- I ran `git merge-tree` of the working tree against origin/feat/P3-1b-preflop-grid: no conflicts.

Nothing is committed.

## Findings

| ID | Status | Files changed | Test / check |
|---|---|---|---|
| R-1 / T-1 / T-2 (drawer footer) | fixed | src/styles.css: `.drawer-footer { bottom: -24px }` and `.drawer { scroll-padding-bottom: 96px }` | ux1-tester-drawer-probe: strip below the footer is 0px at 390 and 1280, and no focused control is overlapped (was up to 94%) |
| R-2 (Space scrolls the page) | fixed | src/components/DrillTab.tsx | Fixer probe: Space before an answer leaves `scrollY` at 0 (reviewer saw 0→277). A repeated Space is preventDefault-ed. Space on the Cấu hình `<summary>` still toggles it |
| R-3 (focus / scroll on remount) | fixed | src/components/DrillRun.tsx | Fixer probe: answer, then Equity, then Trainer: focus stays on the nav button "Trainer". The next hand still takes focus |
| R-4 (budgets.json conflict) | fixed | bench/budgets.json, docs/BACKLOG.md (merge note) | `git merge-tree` against P3-1b: no conflict. bench budgets JSON parses (keys `_doc`, `budgets`, `_doc_ux1`) |
| R-5 (`aria-label` on a plain div) | fixed | DrillRun.tsx: `role="group"` on `.dr-spot` | Fixer probe |
| R-6 (link ignores PKO) | fixed | DrillTab.tsx | Fixer probe: GG PKO at early, start, settings changed to Bubble, then "Theo thiết lập giải" gives "Cấu hình: Bubble, 8-max, 5–15bb, ICM, PKO" |
| R-7 (error texts) | fixed | src/lib/cards.ts, src/lib/equity.ts, src/components/EquityTab.tsx | tests/ux1-errors.test.ts: new and updated cases. Fixer probe: P1 `AsAh`, empty P2, P3 `KhAs` gives "P1 và P3 cùng có As" |
| R-8 (≤560px `.icm-table` rule too broad; hint always shown) | fixed | src/styles.css, src/components/IcmTab.tsx | ux1-tester-icm-hint-probe: the hint shows at 390 for all 7 event types, and each one really overflows. Fixer probe: hint hidden on desktop |
| R-9 (live region lacks equities) | fixed | EquityTab.tsx | Fixer probe: the region reads "Equity: P1 44.9% · P2 55.1%" |
| T-3 (`parseCard` TypeError) | fixed | src/lib/cards.ts: `s.length !== 2` guard | tests/ux1-edge.test.ts: the 3 failing tests now pass. Extra cases added in tests/ux1-errors.test.ts |
| T-4 (replay hand above the viewport at 561–800px) | fixed | DrillRun.tsx | ux1-tester-replay-scroll-probe: spot top is 8px at 600×960 (was −249) and 8px at 768×1024 (was −38) |
| T-5 ("✓ tốt nhất" button at 0.5 opacity) | fixed | styles.css: `.dr-spot .dr-actions button:has(.dr-best) { opacity: 1 }` | ux1-tester-best-badge-probe: opacity 1, Shove 6.05:1 (was 2.6), Fold 11.98:1 |
| T-6 (`dr-fold` means two things) | fixed | DrillRun.tsx: button class renamed to `dr-act-fold` | Selectors updated in qa/scripts/smoke.cjs (drill section, line 59), ux1-tester.cjs, ux1-tester-explore.cjs and ux1-tester-replay-scroll-probe.cjs |
| Observation: focus after "Theo thiết lập giải" | fixed | DrillTab.tsx | Fixer probe: focus lands on SELECT "Giai đoạn" |
| Other observations (long first summary, RFI Raise colour, `--good` = `--accent`) | deferred | none | Not bugs; outside this package |

## Implementation notes

- **R-2:**
  - In `onKey`, `e.repeat` no longer returns at the top. Before that return, Space is preventDefault-ed whenever a hand is shown (`s.cur`) and focus is not on a control or a `<summary>`.
  - The `<summary>` exclusion keeps native toggling of the Cấu hình and Cách chấm điểm disclosures while a hand is shown.
  - Letter keys and Enter / Space actions still ignore repeats, as before.
- **R-3:**
  - A module-scope `handled = { p, answer }` survives the `ErrorBoundary key={tab}` remount.
  - The layout effect (focus / scroll per hand) and the answer effect (focus "Tiếp") only run when `p` or `answer` differs from the last value they handled.
- **T-4:**
  - Scroll into view when the hand's top is above the viewport and either the width is ≤860px (one-column layout) or it is a replay, at any width.
  - The "starts below a third of the screen" half stays phone-only (≤560px).
- **R-6:** the link now applies `stage` and `pko` from `defaultDrillConfig(settings)`, so it matches what an untouched draft would have.
- **R-7:**
  - `parseCards` names the first repeated card, for example `Lá bài bị trùng: 7d`.
  - The Equity tab checks exact-card overlap before calling the worker, using the real row labels (empty rows are skipped by the lib, so the lib cannot name rows). The message reads "P1 và P2 cùng có As" or "Board và P1 cùng có As".
  - The lib fallback names only what exists: "Không chia được bài: bài / range trùng lá với bài người chơi khác[ / board][ / lá chết]".
- **R-8:**
  - The table has a new class `icm-seats`, and the ≤560px padding and `.num-input` rules use it.
  - The hint gets the class `icm-overflow` from a ResizeObserver check (`scrollWidth > clientWidth`). Only `.icm-scroll-hint.icm-overflow` is shown at ≤560px.
  - The Preflop / report / feedback tables are no longer affected.

**Tests and scripts updated to the new (intended) texts.** None were weakened:
- tests/ux1-edge.test.ts:
  - the `VIET` regex now expects `Lá bài bị trùng: <card>`;
  - the duplicate case expects `Lá bài bị trùng: As`.
- tests/ux1-errors.test.ts:
  - the exact duplicate text;
  - `Ah7d7d` gives `7d`;
  - `parseCard('A')` / `parseCard('')`;
  - the no-board conflict text, plus new board and dead-card variants.
- qa/scripts/ux1-tester.cjs:
  - the hole card on the board gives "Board và P1 cùng có As";
  - a duplicate board card gives "Lá bài bị trùng: As".
- qa/scripts/ux1-tester-explore.cjs:
  - "P1 và P2 cùng có As";
  - "Lá bài bị trùng: Ah".

## Check results

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` | pass: 47 files, 818 tests (including the 3 previously failing T-3 tests) |
| `npm run build` | pass |
| smoke.cjs | 143/143 |
| ux1-tester.cjs | 70/70 |
| ux1-tester-explore.cjs | 118/118 (was 110/117) |
| ux1-tester-drawer-probe / replay-scroll-probe / best-badge-probe / timeout-probe / icm-hint-probe | all exit 0, results as in the table above |
| b6-tester.cjs | 79/79 (qa/reports/B-6/tester-mobile.png restored with `git checkout`) |
| ta-tester.cjs | 41/41 |
| tb-tester.cjs | 60/60 |
| p3-tester.cjs | 31/31 |
| ta-tester-explore.cjs | 47/47 |
| tb-tester-explore.cjs | 43/43 |
| Fixer probe (scratchpad, not committed): R-2, R-3, R-5, R-6, R-7, R-8, R-9 and the focus observation | 14/14 |
| Bundle budgets | 86 bundle budgets checked against `dist/` with the bench naming rule: 0 over. index.css 11.37 / 3.31 KB (budget 13 / 3.8), DrillTab 32.82 / 12.72 (37.1 / 14.4), DrillRun 11.99 / 5.32 (12.8 / 5.7), IcmTab 15.37 / 5.79 (19 / 7.5), index.js 182.95 / 61.26 (200 / 65), worker 7.77 / 3.54 (8 / 4) |
| Page / console errors | none in any run |

All browser runs used `npx vite preview --port 4178` (now stopped). The full `npm run bench` was not run; only the bundle-size budgets were checked.
