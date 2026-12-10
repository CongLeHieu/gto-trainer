# UX-1 simplify pass

Scope: `git diff origin/main...HEAD -- src` on `fix/ux-dogfood-1`. These are quality-only changes, left uncommitted in the working tree.
Protected files were not touched: `src/lib/preflop*.ts`, `PreflopStudy.tsx`, `preflop.css`, `display.ts` / `PF_COLORS`, and the preflop section of `smoke.cjs`.

## Applied

| # | Item | Change | Files |
|---|------|--------|-------|
| 1 | DrillRun scroll | The two breakpoints (≤ 560 px with "below a third", ≤ 860 px or replay with "top above") are replaced by one `el.scrollIntoView({ block: 'nearest' })`. It runs only when the hand starts above the viewport, or when it ends below the viewport in the one-column layout. Deviations from the spec are listed under Skipped / adjusted. | `src/components/DrillRun.tsx` |
| 2 | Focus helper | Added `mayTakeFocus(active)` to `keys.ts`. It returns false inside a text-entry field (`TEXT_ENTRY`) or inside `[aria-modal="true"]`. Both SpotView focus effects use it. The `.dr-start` special case is gone: the start button is not a text field, so the helper already lets focus leave it, and `startNow` does not need to move focus. | `keys.ts`, `DrillRun.tsx` |
| 3 | Module-level `handled` | Now a `WeakSet<object>` of the hands and answers already handled. A remount with the same hand or answer still does nothing (QA R-3). | `DrillRun.tsx` |
| 4 | Shortcut target | `CONTROL` now includes `summary`. A new `isNative(target)` helper is used by both the DrillTab and TrainerTab key handlers. In TrainerTab, Space / Enter on a `<summary>` now keeps its native toggle, the same as in the drill. | `keys.ts`, `DrillTab.tsx`, `TrainerTab.tsx` |
| 5 | actionColor | One `actionColor(r)` is exported from `RangeGrid.tsx`, a small non-preflop module that both StudyTab and DrillFeedback already import. It replaces StudyTab's local copy and DrillFeedback's inline ternary. `display.ts` is untouched. The inverted Villain colour in StudyTab and the literal colours in Solver / MultiPushFold stay as they are. | `RangeGrid.tsx`, `StudyTab.tsx`, `DrillFeedback.tsx` |
| 6 | Action buttons | `ACTION_LABEL` table (`shove` / `call` / `fold` mapped to label and key), and `chosen` is computed once. The `dr-act-fold` class is KEPT because `ux1-tester.cjs` and `ux1-tester-replay-scroll-probe.cjs` select `.dr-spot button.dr-act-fold`. | `DrillRun.tsx` |
| 7 | drillStageNote | Now returns `'nearest' \| 'override' \| null`; `tests/ux1.test.ts` and `tests/ux1-edge.test.ts` are updated (same invariants). The note is shown once: the summary suffix is wrapped in `.dr-config-note` and hidden while `<details>` is open (`.dr-config[open] .dr-config-note { display: none }`), where the inline note next to "Giai đoạn" takes over. The text is unchanged, so the textContent checks in the testers still pass. | `src/lib/drill.ts`, `DrillTab.tsx`, `styles.css`, tests |
| 8 | `<details>` closing | Removed the `detailsRef` prop and `RefObject`. `startNow` bumps a `useReducer` counter that is used as the `key` of `ConfigPanel`, so the remounted `<details>` starts closed. An effect on `st.active` was not used: `next()` also replaces `active` on a 'resume' restart, which would close a config the user had opened mid-run. | `DrillTab.tsx` |
| 9 | CSS | New `.on-fill-label` pill class, used by the Ranges `.cell-label` and Study `.st-hand` / `.st-freq`. The `.cell .cell-label` rule keeps only `text-shadow` and font size. `.sr-only` became `.sr-only:not(:focus)`; the skip link is `skip-link sr-only` and `.skip-link` now only holds the visible-on-focus style (the `left:-9999px` and `:focus` rules are gone). Removed the redundant `outline: 2px solid #fff` from `.nc-cell:focus-visible` and `.st-cell:focus-visible`; both keep `z-index: 1`. The rendered ring is identical (global `:where()` rule plus `.cell:focus-visible { outline-offset: 0 }`). The `--raise` / `--call` aliases are kept. | `styles.css`, `App.tsx`, `RangeGrid.tsx`, `StudyTab.tsx` |
| 10 | Small cleanups | DrillStatsLine writes each label once, with dashes when `n = 0`, and its rendered text is unchanged. `needOne` is computed once in SessionPanel. In `hands.ts`, the shared frequency error comes from one `badFrequency(raw)` constant; the text is byte-identical and the tests that pin it pass. | `DrillStatsLine.tsx`, `DrillTab.tsx`, `src/lib/hands.ts` |

Test update: in `tests/ux1-edge.test.ts`, the pill test now checks `.on-fill-label { … background: rgba(15, 20, 25, .72) }` and that RangeGrid renders `className="cell-label on-fill-label"`. That is the same guarantee at the pill's new location, and the contrast checks are unchanged. The `.cell` selector guard is unchanged and passes, because `.cell .cell-label` is still a rule.

## Skipped / adjusted

- **1, scroll target and condition.** The spec's version, `scrollIntoView` on the action row whenever that row is not fully in view, failed 3 of 70 checks in `ux1-tester.cjs`:
  - "B-53: desktop: no programmatic scroll on a new hand": at 1280×800 the row starts below the fold.
  - "B-53: Tiếp / Drill lại: stage line and action buttons in the viewport": scrolling only the row leaves the stage line above the viewport.

  The single `nearest` call therefore targets the hand container `.dr-spot`, from the stage line to the buttons, with `scroll-margin-top: 8px`. It runs when the hand's top is above the viewport (any width; this covers the replay case without `p.replay`), or when its bottom is below the viewport in the one-column layout (≤ 860 px, the `.two-col` breakpoint). There is now one width check instead of two.

  Behaviour notes:
  - Tablets 561–860 px now also scroll at start when the buttons are below the fold, in the spirit of the request.
  - On desktop, a non-replay hand whose top is above the viewport now scrolls into view.
- **9, `.dr-worst thead`.** Left as is. Its visually-hidden rules live inside the `@media (max-width: 560px)` block, so `.sr-only` cannot be applied as a class there.
- **9, `.pf-cell:focus-visible`.** It is in the protected `preflop.css`, so it was not touched.
- **5, other `var(--act-*)` literals.** Solver, MultiPushFold and the Villain grid were left as literals. They are fixed per-grid colours, not "action of node r".

## Checks

- `npx tsc -p .`: pass.
- `npm test`: 47 files, 819 tests pass.
- `npm run build`: pass.
- Browser runs against `npx vite preview --port 4178`, base URL `http://localhost:4178/`:

  | Script | Result |
  |---|---|
  | smoke.cjs | 143/143 |
  | ux1-tester.cjs | 70/70 |
  | ux1-tester-explore.cjs | 116/116 |
  | ux1-tester-replay-scroll-probe.cjs | 600×960 summaryTop 43 / btnBottom 427; 768×1024 43 / 334; 820×1180 118 / 408 (stage line and buttons in view at every width) |
  | ux1-tester-best-badge / drawer / icm-hint / timeout probes | run clean (timeout: focus goes to Tiếp, except from the number input where it stays; 0 page errors) |
  | b6-tester.cjs | 78/78 |
  | ta-tester.cjs | 41/41 |
  | tb-tester.cjs | 56/56 |
  | p3-tester.cjs | 31/31 |
  | ta-tester-explore.cjs | 48/48 |
  | tb-tester-explore.cjs | 43/43 |

- Screenshot overwritten by the runs (`qa/reports/B-6/tester-mobile.png`) was restored with `git checkout`.
- Bundle budgets: compared `dist/assets` with `bench/budgets.json` using the `app.bench.mjs` naming. 86 bundle budgets checked, 0 failed:
  - DrillTab 32.56 / 12.68 KB (budget 37.1 / 14.4)
  - DrillRun 11.84 / 5.27 KB (12.8 / 5.7)
  - DrillFeedback 4.63 / 2.22 KB (4.85 / 2.35)
  - StudyTab 24.39 / 8.58 KB (28.8 / 10.8)
  - index.js 183.13 / 61.37 KB (200 / 65)
  - index.css 11.28 / 3.31 KB (13 / 3.8)
