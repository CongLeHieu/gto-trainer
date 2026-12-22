# B-66 tester report (beginner mode)

Worktree `/home/user/wt-feat-b66-beginner`, branch `feat/b66-beginner` @ 80de3bc (diff vs origin/main 1e3ba74). Build served with
`npx vite preview --port 4173`; the server was stopped at the end. No branch switch, no commit, no `src/` change.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass (also with the new test file) |
| `npm test` | pass: 70 files, 1263 tests (before my file). New `tests/b66-tester.test.ts`: 19/19 pass |
| `npm run build` | pass (Glossary chunk 9.09 KB / 4.53 KB gz; index 189.47 KB / 63.93 KB gz) |
| `qa/scripts/smoke.cjs` | pass 143/143 (intro + "Thuật ngữ" checks included) |
| `qa/scripts/b66-tester.cjs` | pass 66/66 |
| `qa/scripts/fix3-tester.cjs <url>` | pass 37/37 |
| `qa/scripts/b81-tester.cjs` | ALL PASS |
| `qa/scripts/b3-tester.cjs` | pass 74/74 |
| `qa/scripts/fix2-tester-explore.cjs` | pass 29/29 |
| `qa/scripts/ux1-tester-explore.cjs` | pass 112/112 |
| Drill scripts that read DrillStatsLine / DrillFeedback: `ux1-tester.cjs` | **fail 69/70** (T-5: stale script selector, not a product bug) |
| `b5-tester.cjs` 63/63, `b6-tester.cjs` 76/76, `ta-tester.cjs` 41/41, `b58-tester-explore.cjs` 38/38, `b5-verify-final.cjs` 19/19 | pass |
| New exploration `qa/scripts/b66-tester-explore.cjs` | 92 pass, 4 fail (T-1, T-3, T-6 and the search wish T-7) |
| Every marked term (20 visible texts, 27 sites incl. drill ICM / Study ICM / chipEV↔ICM / HU / multi solved) opens the right title + definition | pass 20/20 texts |
| First visit ON / returning device OFF, plus edge seeds (only `sb-*` key → ON; junk `gto.beginner` alone → ON; junk + history → OFF; a stored copy wins over later `gto.*` keys) | pass |
| Esc / outside click / one popover at a time / resize / page scroll / tab switch close the popover | pass |
| Keyboard: Tab to a term, Enter / Space open, focus in popover, Tab through its two buttons | pass |
| Keyboard: Tab out of the popover | **fail** (T-1) |
| Screen reader: term = button named by visible text, `aria-expanded`, `aria-controls` → existing id; popover `dialog` named by term; dialog "Thuật ngữ" with named checkbox / searchbox / h2 / h3; header button name + `aria-haspopup=dialog` | pass |
| Touch 390×844: every term on every tab opens inside the viewport with 12 px margins, no overflow; tap outside closes; dialog full width | pass |
| 320×568 and 844×390 landscape: longest popover (grades) fits | pass |
| Popover in a horizontally scrolled table | **fail** (T-6) |
| Drill shortcuts F/S/C/Space/Enter from popover or dialog (before and after an answer, also typing in search and Space on the checkbox) | pass, no answer / no next hand |
| Intros: dismiss all 6 → hidden after reload; "Hiện lại các giới thiệu" enabled → all 6 back, then disabled | pass (focus note T-4) |
| Glossary search with / without accents, case, `đ`, extra spaces | pass |
| Glossary search punctuation variants | fail (T-7, wish) |
| Header at 960 and 390 with a long email ("?" 32×32, no overlap, no overflow) | pass (`qa/reports/B-66/tester-header-960.png`, `-390.png`) |
| Glossary chunk blocked: popover retry works | pass; shell behaviour T-3 |
| Console / page errors (all scripts, both modes) | none |
| Timebank while dialog / popover open (known gap) | confirmed (T-2) |
| AC 4 with a real magic-link account | not run (no account available); covered by unit tests incl. new `startSync` tests |

## Findings

### T-1 (major, keyboard) Tab past "Đóng" leaves the popover open and sends focus to the end of the document; Esc then does nothing
Repro (1280×800, fresh device): Tab ×10 to the intro term "EV mất" → Enter (popover opens, focus on its root) → Tab ("Xem trong Thuật ngữ") → Tab ("Đóng") → Tab.
- Expected (spec §3 "Tab out of the popover … closes"): popover closes; focus continues near the trigger.
- Actual: `document.activeElement` = `BODY` (in a real browser focus leaves the page to the browser chrome), the popover stays open. Esc no longer closes it (the key listener is on the popover root, focus is not in it). The next Tab goes to the skip link at the top of the page, so the reader's place is lost; the stale popover stays until a pointerdown / scroll / click on the trigger.
- Shift+Tab from the popover root does close it, but focus jumps to the last control in `<main>` ("Chơi tay đầu tiên"), not back to the trigger.
- Cause: `src/components/TermPopover.tsx:31` — `onFocusOut` only closes when `relatedTarget` is non-null; tabbing out of the last focusable element of `<body>` (the popover is portalled at the end of body) gives `relatedTarget === null`. Also the portal position means Tab order after the popover is "end of page", not "after the trigger".
- Suggested: close on `focusout` with a null `relatedTarget` too (or handle Tab on the last / Shift+Tab on the first element and send focus to the trigger / next element after it).
- Evidence: `qa/scripts/b66-tester-explore.cjs` section 2 output: `{"tag":"BODY",…}`, then `{"escClosed":false,"next":{"tag":"A","text":"Bỏ qua tới nội dung"},"popOpen":1}`.

### T-2 (major, known gap — confirmed and measured) Drill timebank keeps running while "Thuật ngữ" or a term popover is open
Repro: Trainer → Độ khó "Tự chọn" → Cấu hình → "Chế độ tốc độ" on, Timebank 5 giây → Bắt đầu drill → open "?" (or click the intro term "EV mất") → wait 6.5 s → Esc.
- Results (same script, 4 runs): nothing open → timeout at 5 s (decision 1, "hết giờ"); **dialog open → timeout recorded (decision 1, "Inaccuracy T4o: hết giờ, tính fold …")**; **popover open → timeout recorded (decision 1, "Mistake Q4o: hết giờ …")**; settings drawer open → paused (decisions 0, timer fill still `scaleX(0.972)`).
- Expected: reading a definition should not cost a hand (the settings drawer already pauses through `clockPause('dialog', …)`, `src/components/DrillTab.tsx:244`).
- Suspected place: the pause only listens to `useSettingsDialogOpen()` (`DrillTab.tsx:239`); the glossary dialog / popover stores (`src/components/beginner.ts` `dialog`, `src/components/Term.tsx` `current`) are not wired in. The spec says DrillTab is not to be touched, so this needs a decision (follow-up item, or a small wire-up in DrillTab).

### T-3 (minor) Loading / retry popover shell ignores Esc and outside clicks; "?" fails silently
Repro: block `Glossary-*.js` (or delay it 4 s) → click "EV mất". The shell ("Đang tải…" / "Không tải được — thử lại" + "Đóng") opens, focus stays on the trigger. Esc → still open; click elsewhere → still open; click "?" → nothing visible happens (dialog not opened, no message) and the shell stays.
- With a slow (4 s) chunk, the "?" dialog opens later on its own when the chunk arrives (fine), but the user gets no "Đang tải…" for the dialog meanwhile.
- Cause: `src/components/Term.tsx:56-64` (shell has no Esc / pointerdown / focus handling — those live only in the lazy `TermPopover.tsx`); `openGlossary` swallows the failure (`src/components/beginner.ts:96`).
- Impact is low: the chunk is idle-prefetched, so the shell is only seen on slow or failed networks. No console error in either case (pass).

### T-4 (minor, a11y) Focus is dropped to `<body>` after "Hiện lại các giới thiệu"
Repro: dismiss any intro → "?" → click "Hiện lại các giới thiệu". The button disables itself (seen is now empty) and focus falls to `BODY` (outside the modal dialog's content). Esc still closes the dialog (checked). A screen-reader user gets no confirmation that the intros were restored.
- File: `src/components/Glossary.tsx:44`. Suggest moving focus to the checkbox or announcing "Đã bật lại các giới thiệu".

### T-5 (minor, QA script drift) `qa/scripts/ux1-tester.cjs` B-52 check now fails
Repro: `node qa/scripts/ux1-tester.cjs http://localhost:4173/` → `FAIL B-52: disabled Báo cáo phiên / Phiên mới explain why -- [["Accuracy",false,""],["Báo cáo phiên",true,…],["Phiên mới",true,…]]`.
- The selector `.dr-session button` (`qa/scripts/ux1-tester.cjs:72`) now also matches the Accuracy term button. The product behaviour it checks (both buttons disabled with the title) is still correct. Fix the script, e.g. `.dr-session button:not(.term)`. Not in CI (smoke.cjs passes).

### T-6 (minor) Popover detaches from its trigger when a table scrolls sideways
Repro (390×844 touch): Push/Fold → Nhiều người → Giải → tap the header term "P(được fold tới)" → swipe the results table (`.scroll-x`) sideways.
- Actual: the popover stays open at the same place while the trigger moves (measured: trigger left 259 → 230 px, popover left 58 → 58). Only window scroll closes it (`addEventListener('scroll', …)` without capture, `src/components/TermPopover.tsx:37`).
- Expected (spec §3 "closes on … page scroll"): spirit is that it should not float away from the trigger. Suggest a capturing scroll listener (`addEventListener('scroll', onMove, true)`).
- Same applies to the ICM seats table "% pool" header if it scrolls horizontally on narrow screens.

### T-7 (minor, wish) Glossary search does not ignore punctuation
In the dialog: "malmuth harville" → 0 results, "push fold" → 0, "risk-premium" → 0 (while "Malmuth–Harville", "push/fold", "risk premium" hit). The spec only requires diacritics / case insensitivity, so this is a wish, not a spec failure. `src/lib/glossary.ts:89` (`fold` could map `[-–/]` to spaces on both sides). No test added for it (it would fail CI).

### Observations (no defect claimed)
- `Stack hiệu dụng` term is a `<button>` inside `<label for="hu-stack">` (`src/components/SolverTab.tsx:72`, as the spec asks). The slider keeps the name "Stack hiệu dụng: 10 bb", but clicking the label text now opens the popover instead of focusing the slider, and a button inside a label is non-conforming HTML (a label should contain only its labelled control). Consider putting the term outside the `<label>`.
- The intro `<aside aria-label="Giới thiệu nhanh">` is a complementary landmark nested in `<main>` (axe "landmark-complementary-is-top-level" best-practice). Harmless; `<section aria-label>` or a plain `div` would avoid it.
- Space with focus on the popover root scrolls the page behind it (only Esc is handled), which then closes the popover via the scroll rule. Harmless, no drill action happens.
- A term clicked while the page is still scrolling (Playwright's scroll-into-view-then-click) closes immediately because of the scroll rule. I could not reproduce it with human timing on any tab right after a tab switch (`qa/scripts/b66-tester-probe-early.cjs`: popover still open after 3 s on ICM / Study / Push/Fold).
- Device default: a returning user whose only app data is a Supabase session (`sb-*`) or who only used tabs that write nothing gets beginner mode ON. That matches the spec rule ("no `gto.*` key").
- The bb-equiv term in drill feedback sits in the `aria-live="polite"` feedback region; the popover is portalled, so opening it does not change live content (good).

## New tests added
`tests/b66-tester.test.ts` (19 tests, all pass, typecheck clean):
- `startSync` with a mocked `src/lib/db` client: no account copy → device prefs saved and written once after the 1 s debounce, only the `gto_beginner` key sent; junk metadata ignored and overwritten; partial account copy (seen only) → device `on`, union `seen`, written back; equal copy in another tab order → no write; later push written, `cancel` (sign-out) drops a pending write; `updateUser` throwing synchronously is swallowed and retried by the next push.
- `readPrefs` boundaries: the 4 × 120-char JSON length limit (exactly at / one over), `__proto__` keys in stored JSON, all six tabs in reverse order (canonical serialization, ≤ 120 bytes).
- Glossary: every `GlossaryId` in the type union has exactly one entry; each entry is found by its own term (plain, diacritics-stripped, upper case) and by every alias; whitespace-only query returns all; `Đ` ≡ `d`.
- Tab intros (`TabIntro.tsx` source): one per tab, ≤ 220 characters each (measured 213 / 218 / 141 / 119 / 153 / 164), no "xấp xỉ", no "GTO".

## Scripts written (qa/scripts)
- `b66-tester-explore.cjs` — the full exploration above (`node qa/scripts/b66-tester-explore.cjs [baseUrl]`).
- `b66-tester-probe.cjs` (controls / terms per tab), `b66-tester-probe-icm.cjs` (drill ICM terms, Study chipEV↔ICM Risk premium), `b66-tester-probe-scroll.cjs` (scroll-then-click), `b66-tester-probe-early.cjs` (popover during tab load), `b66-tester-probe-shell.cjs` (T-3), `b66-tester-probe-next.cjs` (Space / Enter after an answer with popover / dialog open).

Housekeeping: `b3-tester.cjs` and `b6-tester.cjs` rewrote `qa/reports/B-3/tester-mobile-390.png` and `qa/reports/B-6/tester-mobile.png`; both reverted with `git checkout`. The modified `bench/app.bench.mjs` / `bench/budgets.json` and the `b66-reviewer-*` files in the worktree are other agents' work and were not touched.
