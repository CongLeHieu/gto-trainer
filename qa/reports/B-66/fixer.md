# B-66 fixer report (QA fix round)

Worktree `/home/user/wt-feat-b66-beginner`, branch `feat/b66-beginner`. Inputs: `qa/reports/B-66/{tester,reviewer,poker-critic,perf}.md`.
Deduplicated: R-1 = T-2, R-3 = T-3 (shell part), R-7 = T-6, R-6 = tester observation (label), intro `<aside>` = tester observation.
Not touched: `src/lib/drill*.ts`, worker files, `supabase/schema.sql`, "## Next" in `docs/BACKLOG.md`.

## Findings

| ID | Severity | Status | Files changed | Test / check |
|---|---|---|---|---|
| R-1 = T-2 timebank runs while reading | major | fixed. `useGlossaryOpen()` (dialog or popover open) in `beginner.ts`; DrillTab gets one extra pause source `clockPause('glossary', …)` next to the settings-dialog pause (+4 lines, no refactor) | `src/components/beginner.ts`, `src/components/DrillTab.tsx` | unit: `tests/b66-tester.test.ts` "glossary-open store"; browser: `b66-tester.cjs` R-1 (dialog and popover: no timeout while open for 6.5 s, the clock runs again after closing). This replaces `b66-reviewer-timebank.cjs` |
| R-2 unsynced change undone at next load | major | fixed. A user change is stored `pending` in the device copy until the account confirms it, and at sign-in the device's own `on` wins over the account. The debounced write is flushed on `pagehide`, on `visibilitychange` hidden, and before sign-out (supabase-js runs auth calls in order). A failed write stays pending | `src/lib/beginner.ts`, `src/lib/beginnerAccount.ts` (new), `src/components/beginner.ts`, `src/components/beginnerSync.ts`, `src/components/Auth.tsx` | `tests/b66.test.ts` (mergePrefs pending, ok/flush) and `tests/b66-tester.test.ts` (the reviewer's two scenarios through the real `startSync` now assert the device wins; written changes confirmed; equal copy confirmed without a write). Replaces `b66-reviewer-sync.test.ts` |
| R-3 = T-3 loading/failed shell ignores the close rules | minor-major | fixed. The popover frame (placement with flip/clamp, focus, Esc, outside pointerdown, Tab out, scroll/resize) now lives in `Term.tsx` (index bundle). The Glossary chunk only supplies `PopoverBody`, so the loading and failed states share all of it, and focus stays in the frame when the content changes | `src/components/Term.tsx`, `src/components/TermPopover.tsx`, `src/components/Glossary.tsx` | `b66-tester.cjs` R-3 (chunk blocked: focus inside, Tab reaches retry, Esc closes and focus returns, outside click closes, stays inside the viewport near the bottom). Replaces `b66-reviewer-shell.cjs` |
| R-4 header "?" fails silently | minor | fixed. The button shows `…` with `aria-busy` while loading. A failed load shows `!` with `aria-label` "Thuật ngữ: không tải được, bấm để thử lại", and a click retries. A late load does not open the dialog if focus moved to another control | `src/components/TabIntro.tsx`, `src/components/beginner.ts` | `b66-tester.cjs` R-4 (failed state, then retry opens the dialog) |
| R-5 device default written as a choice | minor | fixed. `chosen` is set only by the checkbox or "Tắt chế độ người mới". The account copy is `{seen}` unless `on` was chosen (`accountPrefs`), and an account `on` counts as chosen | `src/lib/beginner.ts`, `src/lib/beginnerAccount.ts`, `src/components/beginner.ts` | `tests/b66-tester.test.ts` "a device default `on` is never written…"; `tests/b66.test.ts` chosen/pending round trip |
| R-6 `<button>` inside `<label>` | minor | fixed (variant). The label is plain text again: `<label for="hu-stack">Stack hiệu dụng: X bb</label>`, so the slider's name is clean and the smoke label checks still match. The term is marked on "stack hiệu dụng" in the sentence just above it ("…hợp lý khi stack hiệu dụng ≤ 15bb"), not as a second button next to the label. A second "Stack hiệu dụng" button beside the label would repeat the same words, and a "(?)" button would have a poor accessible name. Spec §6 updated | `src/components/SolverTab.tsx` | static test now covers `<label` (`tests/b66.test.ts`) |
| R-7 = T-6 popover detaches on inner scroll | minor | fixed. A capturing, passive `scroll` listener on `document` closes it | `src/components/Term.tsx` | `b66-tester.cjs` T-6/R-7 (scroll event of an inner element closes it) |
| R-8 App re-render on USER_UPDATED | minor | deferred. Keying on user id means changing `useUser` and every `user` prop consumer, which is invasive for one render per debounced change. Nothing is keyed on `[user]`. Noted here | — | — |
| R-9 sync test re-implements startSync | minor | fixed. The hand-built test was replaced by real `startSync` tests (mocked db), including cancel at sign-out (the change stays pending and wins later) and flush. The loading state is covered in the browser (R-3 checks); unit tests have no DOM | `tests/b66.test.ts`, `tests/b66-tester.test.ts` | as listed |
| T-1 Tab out leaves popover open, Esc dead | major | fixed. Tab past "Đóng" (or past the root when there are no buttons) closes the popover and moves focus to the trigger first, so the browser's Tab continues after the trigger. Shift+Tab from the first control or the root returns to the trigger. Focus lost to nowhere (null `relatedTarget`, not caused by a pointer or by the window losing focus) closes it and returns focus to the trigger. Esc is also handled on `document`, so it works with focus anywhere. Space on the root no longer scrolls the page | `src/components/Term.tsx` | `b66-tester.cjs` T-1 (4 checks) |
| T-4 focus dropped after "Hiện lại" | minor | fixed. Focus moves to the beginner checkbox and a `role="status"` line says "Đã bật lại các giới thiệu." | `src/components/Glossary.tsx` | `b66-tester.cjs` T-4 |
| T-5 ux1-tester selector | minor (script) | fixed: `.dr-session button:not(.term)` | `qa/scripts/ux1-tester.cjs` | ux1-tester 70/70 |
| T-7 search ignores punctuation | minor (wish) | fixed. Dashes, slashes, `_ , ; : ( )` count as spaces on both the query and the text | `src/lib/glossary.ts` | `tests/b66.test.ts` T-7; `b66-tester.cjs` T-7 |
| Obs. intro `<aside>` inside `<main>` | info | fixed: `<div class="intro" role="note" aria-label="Giới thiệu nhanh">` | `src/components/TabIntro.tsx`, `qa/scripts/{smoke,b66-tester,b66-tester-explore}.cjs` (selector) | smoke / b66-tester |
| P-1 push-fold "≤ 20bb" | major | fixed (critic wording) | `src/lib/glossary.ts` | test: def quotes `OPEN_SHOVE_MAX_BB` (imported) |
| P-2 Study intro | major | fixed | `src/components/TabIntro.tsx` | intro length test (≤ 220) |
| P-3 grades mixed rule | minor | fixed | `src/lib/glossary.ts` | test: quotes `MIXED_FREQ * 100`% and `GRADE_LIMITS.inaccuracy` (imported) |
| P-4 … P-12, P-15 | minor | fixed (critic wording, length rules hold) | `src/lib/glossary.ts` | existing length / sentence / FIX-3 / risk-premium tests |
| P-13, P-14 intros | minor / polish | fixed | `src/components/TabIntro.tsx` | intro tests |
| P placements "EV mất", "Tay khó" | — | added (`ev-loss`, `hard-hand`) | `src/components/DrillStatsLine.tsx` | §6 static test extended |
| Perf R1–R4 | low | applied: `accountSync` in `src/lib/beginnerAccount.ts` (sign-in chunk only); popover look in `glossary.css`; `closeGlossary` and the opener moved into `Glossary.tsx` (store field `from`); intro key derived in `App.tsx` | as listed | build sizes below |
| Perf F-2/F-3 `_doc_b66` | low | updated with the Vercel numbers and the fix-round sizes; `bundle.Glossary.css` re-based to 0.8 / 0.43 (holds the moved popover CSS) | `bench/budgets.json` | — |
| Perf F-1 | medium (pre-existing) | deferred to backlog: B-66a (lazy supabase-js), B-66b (bench with dummy Supabase env) | `docs/BACKLOG.md` (Open) | — |
| Perf F-4..F-6 | info | no action | — | — |

Counts: 31 rows above, from 4 reports. Fixed: 25. Fixed with a variant: 1 (R-6). Deferred: 2 (R-8; F-1 to the backlog). No action (info): 3 (F-4..F-6). Rejected: 0.

Spec `docs/specs/B-66.md` updated: definitions table (poker-critic), intro copy, merge rule (pending / chosen, flush), close rules and frame location, intro markup, "Hiện lại" focus, header busy/failed state, search punctuation, §6 placements and the `<label>` rule.
Reviewer repro files deleted (`qa/scripts/b66-reviewer-{timebank,shell}.cjs`, `b66-reviewer-sync.test.ts`). Their scenarios are now regression checks in `qa/scripts/b66-tester.cjs` and `tests/b66-tester.test.ts`.

## Bundle sizes (local build, KB raw / gz)

| asset | before (HEAD 5ee224c) | after |
|---|---|---|
| index.js | 189.47 / 63.93 | 191.61 / 64.60 (budget 65: 99.4%) |
| index.css | 12.92 / 3.81 | 12.77 / 3.77 |
| Glossary.js | 9.09 / 4.53 | 9.02 / 4.60 |
| Glossary.css | 0.52 / 0.31 | 0.68 / 0.37 |
| Vercel-style index.js (dummy env) | 425.85 / 125.63 | 428.11 / 126.26 |

index.js grew by 0.67 KB gz. Most of it is the popover frame moving from the lazy chunk into `Term.tsx`, which R-3 requires so the loading and failed states behave the same. The rest is the header busy/failed state, the pending/flush logic and the longer intro copy. Only 0.4 KB gz of headroom is left under the 65 KB budget.

## Final checks

- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: pass, 71 files, 1294 tests
- `npm run build`: pass
- Browser on port 4173 (server stopped afterwards):

| script | result |
|---|---|
| `smoke.cjs` | 143/143 |
| `b66-tester.cjs` (includes the timebank, shell, keyboard, scroll, T-4 and T-7 checks) | 87/87 |
| `fix3-tester.cjs <url>` | 37/37 |
| `b81-tester.cjs` | ALL PASS |
| `b3-tester.cjs` | 74/74 |
| `ux1-tester.cjs` | 70/70 |
| `ux1-tester-explore.cjs` | 113/113 |
| `b5-tester.cjs` | 63/63 |
| `b6-tester.cjs` | 75/75 |

- Screenshots that the scripts rewrote (`qa/reports/B-3/tester-mobile-390.png`, `qa/reports/B-6/tester-mobile.png`) were reverted.
