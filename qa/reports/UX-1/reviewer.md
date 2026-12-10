# UX-1 reviewer report (fix/ux-dogfood-1)

**Scope:** `git diff origin/main...HEAD -- src`, plus the smoke, bench and test files it touches. Spec: docs/BACKLOG.md "Parallel package UX-1" and docs/DESIGN-TOKENS.md.

**How I checked:**
- I built into the scratchpad (`vite build --outDir <scratchpad>`) and served it on port 4177.
- A Playwright probe (scratchpad only, not committed) covered:
  - Space before an answer;
  - switching tabs with an answered hand;
  - Space after "Drill lại";
  - tabbing through the drawer at 1280×600.
- I merged the branch with origin/feat/P3-1b-preflop-grid using `git merge-tree`, then ran `tsc` and vitest on the merged tree.

**Overall:** no critical findings.
- **Focus (B-51):** the core flow works and the U-5 regression is fixed. After start, focus is on `.dr-spot`; after F it is on "Tiếp (Space)". After "Drill lại" + Space, the hand is not re-dealt.
- **`drillStageNote`:** the logic is correct.
- **ICM column merge:** no `qa/scripts` or `tests` selector breaks. The `td.numc` order is kept, and the group-row `colSpan` 3→2 matches the removed column.
- **Mergeability with P3-1b:** good. The merged tree typechecks and all 785 tests pass. The only conflict is R-4.

---

## R-1 (major): the sticky drawer footer hides the focused field while tabbing
- **Where:** `src/styles.css:179` (`.drawer-footer`), `src/styles.css:65` (`.drawer`, the scroll container).
- **What's wrong:** the browser scrolls a focused field into view against the edge of the scroll container. It does not account for the sticky footer, which is about 85px tall. Fields at the bottom of the visible area end up under the footer. This fails WCAG 2.2 2.4.11 (Focus Not Obscured, AA), and B-54 AC4 asks for every focused control to have a visible ring.
- **Scenario:** at 1280×600, open "Thiết lập giải" and press Tab repeatedly. The probe recorded five focused controls overlapping the footer (footer top at y=515):
  - the `SELECT` Regular/Turbo/Hyper (bottom 573);
  - several `INPUT`s with bottom 600, which are hidden completely.

  At 390×844 the same happens further down the form.
- **Fix:** `.drawer { scroll-padding-bottom: 96px; }` (footer height plus a margin). As a fallback, add `scroll-margin-bottom` on `.drawer :is(input, select, textarea, button)`. Add a check to ux1-tester: after each Tab, the focused rect bottom must be ≤ the footer top.
- **Status:** CONFIRMED.

## R-2 (major): Space before answering scrolls the page
- **Where:** `src/components/DrillTab.tsx:241` (key handler) together with `src/components/DrillRun.tsx:328-334` (focus moves to `.dr-spot`).
- **What's wrong:** B-51 now puts focus on `.dr-spot` (tabIndex −1) or `body` when a hand is shown. The handler only calls `preventDefault()` for Space / Enter when `s.answer` is set. Before an answer, Space falls through to the browser default, which scrolls the document by most of a viewport.
- The `e.repeat` early return runs before any `preventDefault`. So holding Space after an answer also scrolls on the repeat events.
- Before UX-1 this Space re-dealt the hand (the bug B-51.3 fixed). The re-deal is gone, but Space still does something visible, and the spec says "Space before answering does nothing".
- **Scenario:** 1280×600, click "Bắt đầu drill", wait for the hand, press Space. `scrollY` goes from 0 to 277 and the cards / action buttons move partly off screen. It is easy to trigger by pressing Space one extra time out of habit, right after "Tiếp".
- **Fix:** in `onKey`, before the answer branch:
  ```ts
  if (e.key === ' ' && s.cur && !t?.closest?.(CONTROL)) e.preventDefault();
  ```
  Do this before the `e.repeat` return, or move the repeat check after it. Add a check to ux1-tester: `scrollY` is unchanged after Space before an answer.
- **Status:** CONFIRMED.

## R-3 (minor): focus and scroll are taken on remount (tab switch) with an answered hand
- **Where:** `src/components/DrillRun.tsx:341-346` (`useEffect(..., [answer])`) and `:328-339` (`useLayoutEffect(..., [p])`).
- **What's wrong:**
  - Both effects run on mount as well as on change. `<ErrorBoundary key={tab}>` remounts DrillTab on every tab switch, while `store` (cur / answer) survives.
  - Returning to Trainer with an answered hand therefore moves focus from the nav button to "Tiếp".
  - On ≤560px, the layout effect also calls `scrollIntoView` on mount. On iOS a tapped button does not take focus, so the spot is focused as well.
  - The spec scopes this to "after an answer" and "after each newly shown hand", not a remount.
- **Scenario:** answer a hand, press Enter on the "Equity" tab, then Enter on "Trainer". `activeElement` is `BUTTON.primary "Tiếp (Space)"`, not the nav button. A keyboard or screen-reader user loses their place in the nav. On a phone, switching back to Trainer scrolls the page.
- **Fix:** skip the first run. Keep a `useRef` of the last handled `p` / `answer` in the module store, or compare against a `mounted` ref, and only focus / scroll when the value changed after mount.
- **Status:** focus theft CONFIRMED. The phone scroll on remount is PLAUSIBLE (code reading, not run at 390px).

## R-4 (minor): `bench/budgets.json` conflicts with feat/P3-1b-preflop-grid
- **Where:** `bench/budgets.json:3` (`_doc_ux1`).
- **What's wrong:**
  - The spec says no file other than BACKLOG is expected to conflict. But `_doc_ux1` was inserted right after the `_doc` line, and B-43 rewrites `_doc`. Changes on adjacent lines produce a content conflict: `git merge-tree --write-tree HEAD origin/feat/P3-1b-preflop-grid` reports `CONFLICT (content): Merge conflict in bench/budgets.json`.
  - For comparison, `docs/BACKLOG.md` and `qa/scripts/smoke.cjs` auto-merge.
- **Scenario:** whichever PR merges second fails to merge cleanly. If the conflict is mishandled, `bench/check.mjs` gets invalid JSON.
- **Fix:** move `_doc_ux1` so it is not adjacent to `_doc`, for example as the last top-level key after `"budgets": {...}`. Alternatively, have the second merge keep both lines (B-43's `_doc` plus `_doc_ux1`). Update the BACKLOG merge note either way.
- **Status:** CONFIRMED.

## R-5 (minor): `aria-label` on a `div` with no role
- **Where:** `src/components/DrillRun.tsx:353` (`<div className="dr-spot" tabIndex={-1} aria-label="Tình huống">`).
- **What's wrong:** ARIA 1.2 does not allow naming a generic element. axe reports it as `aria-prohibited-attr`. Screen readers handle it inconsistently: when focus lands on the spot after "Bắt đầu drill", NVDA / VoiceOver may read nothing, or the whole subtree, instead of "Tình huống".
- **Fix:** add `role="group"` (or `role="region"`) and keep `aria-label="Tình huống"`. Selectors and smoke are unaffected.
- **Status:** CONFIRMED (spec rule; not run through a screen reader).

## R-6 (minor): "Theo thiết lập giải" sets only the stage and leaves PKO wrong on bounty events
- **Where:** `src/components/DrillTab.tsx:367`.
- **What's wrong:** `defaultDrillConfig` derives two things from the settings: `stage = drillStageOf(s.stage)` and `pko = hasBounty(eventType) && stage !== 'early'`. The link only patches `stage`.
- **Scenario:**
  1. GG PKO settings at stage Đầu giải. The draft has `pko: false`.
  2. Start a run, which freezes the draft.
  3. Change the settings stage to Bubble. The note "(khác thiết lập giải: Bubble)" appears.
  4. Click "Theo thiết lập giải". The drill is now Bubble without PKO, and the summary has no ", PKO".
  5. An untouched draft would have been Bubble with PKO.

  The link promises "follow the settings" but produces a config the settings would not.
- **Fix:** `set({ stage: drillStageOf(settings.stage), ...(draft.pko || draft.stage !== 'early' ? {} : { pko: hasBounty(settings.eventType) }) })`. A simpler option is to recompute `pko` the way `defaultDrillConfig` does when moving off `early`.
- **Status:** CONFIRMED by code reading (deterministic). Not run in the browser.

## R-7 (minor): two B-9 messages don't name the offending item, and one is misleading
- **Where:** `src/lib/cards.ts:23` ("Lá bài bị trùng") and `src/lib/equity.ts:95` ("Không chia được bài: range trùng với board / lá chết").
- **What's wrong:**
  - Both texts follow the spec's suggested wording, so neither is a spec violation. Every other message carries its token (`raw` / `s`), which I verified against `tests/ux1-errors.test.ts`.
  - The duplicate-card error doesn't say which card. With board "Ah7d7d" or a 6-card paste, the user has to hunt for it.
  - The equity error fires for two exact hands that share a card with no board at all (P1 `AsAh` vs P2 `AsKh`; the test asserts exactly this). It blames "board / lá chết", which is wrong in that case.
- **Fix:**
  - In `parseCards`, find the first repeat and throw `Lá bài bị trùng: As`.
  - In the Equity tab, check for exact-card overlap before calling the worker: "P1 và P2 cùng có As".
  - Alternatively, make the equity text neutral: "trùng lá giữa các người chơi / board / lá chết".
  - Update the test.
- **Status:** CONFIRMED (behaviour visible in the tests).

## R-8 (minor): the ≤560px `.icm-table` padding rule hits every table that uses that class, including the Preflop view
- **Where:** `src/styles.css:182` (`.icm-table th, .icm-table td { padding: 4px; }`) and `:184` (`.icm-scroll-hint`).
- **What's wrong:**
  - `.icm-table` is reused by DrillFeedback, the DrillTab history, MultiPushFold `.pf-table`, the StudyTab `.st-table`s, both SessionReport tables, and `PreflopStudy.tsx:265`. B-50 only asked for the ICM table.
  - The visual effect is mild (8px → 4px horizontal padding). But it is an unannounced change in the Preflop Study, a file B-43 owns.
  - Separately, the "Kéo ngang để xem thêm cột →" hint shows at ≤560px even when the table fits, for example a freezeout without bounty columns.
- **Fix:**
  - Scope the rule to the ICM tab: add a class such as `.icm-seats` on that table and use `.icm-seats th, .icm-seats td`.
  - Optionally show the hint only when `scrollWidth > clientWidth`, via a ref and a resize check.
  - Or note the Preflop side effect in the B-43 hand-off.
- **Status:** CONFIRMED (selector reading).

## R-9 (minor): the Equity live region announces the samples line but not the equities
- **Where:** `src/components/EquityTab.tsx:64` (the `aria-live` div); the per-player `.eq` spans are at `:52`, outside it.
- **What's wrong:** a screen reader announces "100.000 mẫu (sai số ±~0.2%) · win/tie: P1 x/y …" but not the headline equity %, which sits next to each input. The region is not noisy (one update per run, and removals are not announced), but it leaves out the main result.
- **Fix:** add an sr-only "Equity: P1 52.3% · P2 47.7%" line inside the live region. Alternatively, put `aria-live` on a wrapper that includes the result values.
- **Status:** CONFIRMED (DOM reading).

---

## Checked, no finding
1. **Focus management (B-51):**
   - After an answer (click / key / timeout), "Tiếp" gets focus unless focus is in `TEXT_ENTRY` or `[aria-modal]`. While the dialog is open, keys are blocked and the clock is paused, so an answer cannot happen then anyway.
   - The new-hand layout effect only takes focus from `body`, `.dr-start` or the previous spot. A config field, the report and the email input keep focus.
   - The "Drill lại" button unmounts or is disabled while the replay solves, so focus falls back to the spot. Space after "Drill lại" did not re-deal (probe: same cards, same "Drill lại lỗi 1/5", no loading).
   - The settings dialog's focus trap is unchanged. ✕ got the class `drawer-close`; its aria-label is unchanged.
2. **`<details>` config:** it is closed by default (uncontrolled, no `open` prop) and `startNow` closes it imperatively. Config errors stay outside the details. "Áp dụng & chia lại" also closes it, which is spec'd.
3. **CSS and the global `:focus-visible`:**
   - The `:where()` rule has zero specificity. `main:focus`, `.dr-spot:focus` and `.dr-report h3:focus` suppress the ring on the only `tabIndex=-1` elements.
   - `.pf-cell:focus-visible` keeps its white 2px ring. `.cell:focus-visible` gives offset 0, as before.
   - `.cell .cell-label` does not match `span.pf-hand`.
   - The P3-1b branch uses no `var(--raise)` / `var(--call)`, so the lint test stays green after the merge.
4. **ARIA:**
   - `aria-current="page"` on the nav buttons is fine.
   - `aria-pressed` only appears after an answer, on disabled buttons. This is acceptable per the spec, but screen-reader users mostly learn the outcome from the feedback text.
   - See R-5 and R-9.
5. **`drillStageNote`:** correct for all 7 stages × {mapped, other}. The tests cover it. An explicit choice equal to the mapping shows "nearest", which is accurate.
6. **ICM column merge:**
   - Every `.icm-table` `td.numc` / `td.eqc` / `tr.muted` selector in `qa/scripts/b2-*`, `smoke.cjs` and `ux1-tester.cjs` still resolves.
   - `b2-verify.cjs:104` (`td.numc:nth-of-type(1)`) already matched nothing before this branch, so it is not a regression.
   - The accessible name stays "Ghế N là bạn": `aria-label` on the input overrides the wrapping label.
7. **B-9 messages:** every thrower in cards / hands / equity is in Vietnamese. All but the two in R-7 carry the token. No UI code or script depended on the English text.
8. **Mergeability:**
   - The overlapping files are `bench/budgets.json` (conflict, R-4), `docs/BACKLOG.md` (auto-merges) and `qa/scripts/smoke.cjs` (auto-merges; the two branches touch the drill and preflop sections only).
   - On the merged tree, `npx tsc -p .` is clean and `vitest` passes 47 files / 785 tests.
   - `styles.css` is not touched by P3-1b, and `preflop.css` is not touched by UX-1.
