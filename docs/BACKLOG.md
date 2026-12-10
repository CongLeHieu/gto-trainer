# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### B-43 — P3-1b: shipped preflop grid, lazy loader, instant stack switching (Phase 3 batch 1b)
Full design: docs/PREFLOP.md §8 (decisions 8.1–8.7). Branch `feat/P3-1b-preflop-grid`. This is one developer cycle:
≈ 1,250 changed lines of code and tests, plus generated data (excluded from the count). No split needed.

**User story.** As a tournament player studying 15–60bb preflop, I open the Preflop view with my usual settings (8-max,
BB ante, open 2bb) and see the chart immediately, without waiting for a solve. I can flip between 15 / 20 / 25 / 30 /
40 / 50 / 60bb instantly. When I pick a stack or setting that is not precomputed, the app tells me and solves it on
demand.

**Decisions (summary of §8).**
- **Grid.** The standard game only (chipEV, default realization, BB-only flats).
  - Tables 9 / 8 / 7 / 6 / HU × ante {BB 1bb, classic 0.125, none} × open {2, 2.2, 2.5} × stack {15, 20, 25, 30, 40,
    50, 60}.
  - Canonical keys (perf F-7): with BB ante / no ante, an n ≥ 3 opener is keyed by the seats behind it, solved as the
    9-max opener and remapped.
  - **45 unique sub-games per (open, stack), 945 in total** (vs 1,701 without dedup), in **189 files**. Per (open,
    stack) there are 9: `ring` × 2 antes, `hu` × 3, classic `6max` / `7max` / `8max` / `9max`.
- **Format.** Versioned JSON in `public/preflop/<gridId>/pf-{ante}-{table}-o{open}-s{stack}.json`, served by the CDN
  (immutable cache, path is content-derived).
  - Strategies quantized to 1/200 with largest-remainder rounding (one byte per action − 1).
  - Action-major, reach-sparse: later-node rows only for classes whose quantized parent action is > 0.
  - Base64 per opener. No EVs.
  - Header: format, gridId, solver fingerprint, realization constants, flats, build target, quant, and per opener the
    iterations, exploitability and decoded exploitability.
- **Build.** `npm run build:preflop` (`scripts/build-preflop.ts` via vite-node, LPT-sharded over 4 child processes).
  - Target 0.001 bb, cap 4,000.
  - The decoded profile must be ≤ 0.002 bb (the on-demand target); otherwise the sub-game is re-solved at a tighter
    target.
  - Output is deterministic and byte-identical. Est. 3–5 min with 4 jobs. The output is committed.
  - CI (`npm test`) fails when the recomputed fingerprint / gridId ≠ `src/lib/preflopGridId.ts`.
- **Loader (worker).** Lookup order: worker LRU (canonical key) → shipped file (lazy fetch, `lru(32)` file cache,
  prefetch of the other 6 stacks of the family) → on-demand solve.
  - EVs are recomputed **per opener** (two evaluation passes; unreached rows filled with best responses; ≤ 30 ms).
  - A fetch failure or stale header falls back to a solve with a visible note.
- **Stack UX.** On grid settings the slider snaps to the 7 grid stacks (instant, 0 ms debounce). "Stack khác" input +
  **"Giải {S}bb"** button for any other 15–60 stack. Off-grid settings keep the 1a slider + auto-solve and get a notice.
- **Honest label.** Badge "Dữ liệu tính sẵn" vs "Giải trực tiếp"; status "Đang tải dữ liệu tính sẵn…" vs "Đang giải…".
  The grid footer shows the decoded exploitability.

**Acceptance criteria** (all testable; the test or smoke ID is in brackets).
1. `preflopGridRef(game, k)`:
   - returns a file ref exactly for the grid settings (n ∈ {2, 6, 7, 8, 9}; ante bb 1 / classic 0.125 / none; open ∈
     {2, 2.2, 2.5}; stack ∈ grid; no realization override; flats 'bb'; allowRaise true);
   - returns null for anything else (e.g. BB ante 1.25, classic 0.1, open 2.3, 27bb, `flats: 'all'`). [unit]
2. Canonical remap: for BB ante and none, the 6-max and 8-max results served from a `ring` file equal a direct
   (non-canonical) n-max solve: frequencies within 0.005, EVs within 0.05bb (unit, sampled). Classic and HU are never
   canonicalized. [unit]
3. The worker LRU uses the canonical key: after solving or loading 9-max LJ, a 6-max UTG request (same ante / open /
   stack) is a cache hit. [unit on the key function + worker test or bench probe]
4. Format:
   - every committed file parses against the schema, carries `format 1` and `gridId === PREFLOP_GRID_ID`, and has
     exactly one opener entry per k of its solved game;
   - every opener has `exploitability ≤ 0.001`, `decodedExploitability ≤ 0.002` and `iterations < 4000`;
   - decoding each opener consumes its `data` exactly (no leftover or missing bytes), and every row sums to 1 exactly
     (units = 200);
   - `public/preflop/` holds exactly one directory with the 189 expected names. [unit, all files, no solving]
5. Staleness: the test recomputes `preflopFingerprint` + `gridIdOf` and they equal `PREFLOP_GRID_ID`. A doctored
   header (wrong gridId / format / data length) makes the loader reject the file, and the worker path solves with
   `gridNote: 'stale'`. [unit]
6. Determinism: building the three HU files of one (open, stack) in-process twice gives identical strings, equal byte
   for byte to the committed files. [unit]
7. Shipped ≡ fresh solve, on ≥ 4 sampled keys:
   - 6-max BB ante 25bb open 2 UTG (via ring);
   - 9-max none 15bb open 2 UTG (ring b = 8);
   - 8-max classic 60bb open 2.2 BTN;
   - HU none 40bb open 2.5.

   For each, the fresh solve runs at the build target with the build cap, and:
   - |freq_decoded − freq_fresh| ≤ 0.005 on every stored row;
   - |ΔEV| ≤ 0.05bb at the Study nodes (open / vsRaise / vsJam) for actions with fresh freq ≥ 0.05;
   - decoded exploitability ≤ 0.002. [unit, ≤ ~8 s total]
8. Reach-sparse best-response fill:
   - no unstored row changes the EV of any action with own reach > 0 (compare against a fill with pure fold: EVs of
     reached actions identical to 1e-9);
   - a filled row is pure (one action = 1);
   - an untaken action's EV is ≥ its EV under the fold fill. [unit]
9. Solver refactor (`preflopSubgame` shared by `solvePreflopOpener` and `evaluatePreflopProfile`):
   - `tests/p3-fix.test.ts` golden comparison and every existing P3 test pass unchanged;
   - `evaluatePreflopProfile` on an unrounded solved profile reproduces the solver's EVs to 1e-9 and its exploitability
     to 1e-12. [unit]
10. Loader behaviour:
    - a grid answer has `source: 'grid'`, with `iterations` from the header and the decoded exploitability;
    - a fetch failure (mocked 404 / network error) falls back to a solve with `gridNote: 'fetch'`, and the failed fetch
      is not cached (the next request fetches again);
    - prefetch requests the other 6 stacks of the family and is skipped when `saveData` is set. [unit with a mocked
      fetch]
11. UI on grid settings:
    - the stack slider only takes the 7 grid stacks;
    - switching stack after the first view shows the new chart without a progress status;
    - the badge `.pf-source` reads "Dữ liệu tính sẵn" and the footer reads "Dữ liệu tính sẵn · exploitability … (sau
      làm tròn) · giải trước N vòng lặp";
    - "Giải {S}bb" is disabled for grid stacks / invalid input, and for 27 it solves on demand with progress + Huỷ,
      badge "Giải trực tiếp", and stack label "27 bb (giải trực tiếp)". [smoke]
12. UI off grid (e.g. open 2.3): 1a slider (15–60 step 1, debounced auto-solve), badge "Giải trực tiếp", the "không có
    dữ liệu tính sẵn" notice listing the grid. [smoke or component test]
13. Fallback notices show the §8.5 copy for `gridNote` fetch / stale. [unit on the text helper]
14. Sanity dashboard: `npm run build:preflop -- --check` prints the §8.6 tables and trend checks for all files without
    solving, in ≤ 30 s, and exits non-zero on a §5.4 band failure (BB ante 1bb, open 2, 8-max-equivalent, 25 / 40bb).
    [run in the PR, output pasted]
15. Universal invariants over **all** shipped files (test, decoding `open` / `vsRaise` rows only, no EVs):
    - AA and KK RFI (raise + jam) ≥ 99% from every position;
    - 72o UTG RFI ≤ 1%;
    - RFI non-decreasing UTG → BTN (1 pt tolerance);
    - the §5.4 bands hold for BB ante 1bb open 2 at 25 / 40bb (8-max-equivalent openers). [unit]
16. Budgets (§8.7):
    - largest file ≤ 12 KB gz; total ≤ 1,500 KB gz and ≤ 4,000 KB raw;
    - `preflop.grid.decode.ring.b8` ≤ 30 ms;
    - `app.study.preflop.first` ≤ 500 ms (TBT ≤ 50);
    - `app.study.preflop.switchStack` ≤ 150 ms;
    - `app.study.preflop.offGrid` ≤ 4,000 ms;
    - main-thread `bundle.PreflopStudy.js` growth ≤ 1 KB gz;
    - build ≤ 20 min with 4 jobs (measured value in the PR).
17. Deployment:
    - `vercel.json` sets `Cache-Control: public, max-age=31536000, immutable` on `/preflop/(.*)`;
    - after deploy, one production file answers 200 with `content-encoding` br or gzip and the immutable header
      (post-deploy smoke check).

**UI notes.**
- Badge `.pf-source` uses the `.pf-approx` styling in a neutral colour (not green: it is not "better", only faster).
- The "Stack khác" input + button sit on the same row as the quick buttons and wrap below them on mobile (≤ 400 px).
- The busy status for grid loads has no Huỷ, because Huỷ restarts the worker and drops every cache (F-4).
- No layout shift when the badge text changes: reserve its width with `min-width` or the same font size.
- Vietnamese copy exactly as in §8.5.

**Poker / maths notes and assumptions.**
- Canonical equivalence holds only in chipEV. Batch 2 (ICM) breaks it and will need its own grid, keyed with the
  stage / payouts. Classic antes are never merged.
- Quantization: 0.5% steps. The build guarantees the decoded profile is ≤ 0.002 bb exploitable (the on-demand target),
  so the grid is never less accurate than a live solve, even though its displayed frequencies are rounded.
- Best-response fill of unreached rows: an action a class never takes now shows "this action + best continuation". The
  noise of untrained later nodes no longer appears there. On-demand solves still show the 1a average-strategy
  continuation; that difference is accepted and noted in a code comment, and only affects untaken actions.
- HU classic uses 0.125 per player like the other tables (the push/fold HU 0.1 chart is unrelated).
- The fingerprint uses fixed-iteration probe solves rounded to 1e-6 (robust to last-bit float noise on Node 22; CI and
  the builder both use Node 22).

**Test plan.**
- New `tests/p3-grid.test.ts`: ACs 1, 2, 4–10, 13, 15. Mocked `fetch` reads from `public/preflop/<gridId>/` via `fs`.
- Existing tests: `p3-fix` / `p3-preflop` / `p3-edge` / `p3-simplify` / `p3-preflop-study` unchanged and green.
- `bench/core.bench.ts`: `preflop.grid.decode.ring.b8`.
- `bench/app.bench.mjs`:
  - `app.study.preflop.first` now measures the grid path;
  - new `app.study.preflop.switchStack` and `app.study.preflop.offGrid`;
  - size cases `preflop.grid.file.max.gzip` / `total.gzip` / `total.raw` read from `dist/preflop/`.
- `bench/budgets.json`: values from §8.7 with a `_doc` reason.
- `qa/scripts/smoke.cjs` (keep in sync):
  - after the switch to "Preflop 15–60bb (xấp xỉ)", expect `.pf-source` "Dữ liệu tính sẵn" and a 169-cell grid within
    10 s (was 60 s);
  - the "15" quick button → title 15bb **without** a `.pf-status` "Đang giải" appearing, badge still "Dữ liệu tính
    sẵn";
  - "Stack khác" 27 + "Giải 27bb" → title 27bb, badge "Giải trực tiếp" (60 s timeout);
  - every existing preflop check unchanged.
- `qa/scripts/post-deploy` smoke: add the AC 17 header check on one file.
- QA round: tester (all of the above + mobile), poker-critic (§8.6 validation report → `qa/reports/P3-1b/poker-critic.md`),
  performance-engineer (§8.7 + build time, verifies the size estimate and the fallback if needed), reviewer.

**Estimated size.**

| Area | Lines |
|---|---|
| `preflop.ts` refactor + `evaluatePreflopProfile` | ~150 |
| `preflopGrid.ts` | ~220 |
| `preflopGridBuild.ts` | ~150 |
| `build-preflop.ts` + dashboard | ~220 |
| worker / loader | ~80 |
| `PreflopStudy.tsx` / `preflopStudy.ts` / css | ~130 |
| tests | ~300 |
| bench / smoke / config | ~100 |
| **Total** | **≈ 1,350** |

**Out of scope.**
- ICM / PKO grids and the chipEV ↔ ICM comparison (B-44); vs-3-bet / vs-4-bet Study nodes (B-44).
- Other ante amounts or open sizes in the grid (on-demand only), per-seat stacks (B-48), interpolation between grid
  stacks.
- Service-worker / offline caching of the grid.
- Cooperative cancellation (perf F-4 / F-5).
- Grid-backed Trainer drills (B-45).
- Changing the realization model or the §5.4 bands; poker-critic findings feed B-47 / B-49.
- The B-19-style precedence question does not arise: there is no local store for preflop.

**Risks.**
- The `ring` files may land at 10–11 KB gz against the 12 KB budget (perf measured 10.8 KB masked at 25bb). The §8.2
  fallbacks are ordered and cheap.
- Quantization may push some sub-games' decoded exploitability above 0.002. The builder then re-solves tighter, so the
  build gets slower (bounded at target 0.00025, else it fails loudly).
- Fingerprint false alarms after a Node / V8 upgrade (Math.pow last-bit changes). Rounding to 1e-6 mitigates this; the
  fix is a regeneration.
- Repo growth ≈ 3 MB per regeneration (only on solver / model changes).
- The solver refactor could change outputs. This is guarded by the bit-identical golden test (AC 9).

### Parallel package UX-1 (fix/ux-dogfood-1) — SHIPPED (see Done)

**Scope.** UX-1 contains B-50, B-51, B-52, B-53, B-54, B-55, B-56, B-57 and B-9: quick wins from the 2026-12-10 dogfood
(`qa/reports/dogfood-2026-12-10/`).
- **Kind of change:** UI, CSS and copy, plus error-message strings in `src/lib`.
- **Not touched:** poker maths and the DB schema.
- **Size:** about 800 changed lines, one developer cycle. It runs in parallel with B-43 on feat/P3-1b-preflop-grid.

**Merge rules with B-43 (hard constraints).**
- **Files UX-1 must not edit:**
  - `src/lib/preflop*.ts`, `src/components/PreflopStudy.tsx`, `src/components/preflop.css`;
  - `PF_COLORS` in `src/components/display.ts` (leave `display.ts` unchanged);
  - the preflop section of `qa/scripts/smoke.cjs`.
- **Selectors UX-1 must not change.**
  - No new or changed rule may match the Preflop Study grid. Its cells are `button.cell.pf-cell` with `span.pf-hand`
    and `.pf-bars > span` inside.
  - So the base rules `.grid`, `.cell`, `.cell span` and `.cell.hl` stay as they are. New label styling goes through a
    new class `.cell-label`.
  - The one allowed addition is `.cell:focus-visible { outline-offset: 0 }`. It keeps every grid cell's ring exactly as
    today under the new global focus rule.
- **`bench/budgets.json`.**
  - Do not edit the one-line `_doc` (B-43 edits it too).
  - Put the UX-1 reason in a new top-level key `"_doc_ux1"`, placed after the `"budgets"` object (not next to `_doc`,
    or the lines conflict; QA UX-1 R-4). `bench/check.mjs` reads only `.budgets`.
  - Change only the `bundle.index.css.*` (and, if needed, `bundle.DrillRun.js.*`) lines.
- **Expected doc conflict.** This section sits right under "## Next", which B-43 rewrites, so `docs/BACKLOG.md` will
  conflict on merge. Resolve by keeping both: the B-43 spec, then this section. No other file is expected to conflict.
- **Visual side effects on the Preflop view.** The global `:focus-visible` ring and `--border-input` reach its
  buttons, selects and sliders. This is intended, and there is no file overlap. Tell the B-43 developer.

**User stories.**
- As a new player on a phone, I open the Trainer and see a big "Bắt đầu drill" right away. I am not given three screens
  of settings and grading theory first.
- After I answer, the screen shows what I chose and what was best. Space or tapping "Tiếp" always deals the next hand
  and never flips a checkbox.
- The session report and the ICM $EV fit on my 390px phone without sideways scrolling of the whole page.
- Shove looks the same on every grid in the app. Red means "you were wrong" and nothing else.

#### Acceptance criteria

**B-50 Mobile overflow (D-4, U-6a/b).**
1. At 390×844 (`isMobile`, `hasTouch`), `document.documentElement.scrollWidth ≤ 390` on every tab. This includes the
   Trainer with the session report open and ≥ 3 mistakes listed, and the ICM tab with default settings.
   - Fix: `@media (max-width: 860px) { .two-col { grid-template-columns: minmax(0, 1fr); } }`.
2. Session report "N lỗi nặng nhất" at ≤ 560px is a stacked card list, one block per mistake.
   - Line 1: "# · hand · position · situation · stack · stage".
   - Line 2: "chose → best · grade chip · EV lost".
   - All 9 fields stay present as text, and the table has no horizontal scroll (`scrollWidth ≤ clientWidth`).
   - CSS only (`display: block` / flex rows, `thead` visually hidden). Desktop is unchanged.
3. ICM tab at 390×844 with default settings (GG PKO 8-max, so the bounty column shows, table scrolled to 0):
   - The "$EV (% pool)" header cell and the hero row's `td.eqc` are fully inside the viewport (`getBoundingClientRect().right ≤ 390`).
   - How:
     - merge the "Ghế" and "Bạn" columns into one cell: the radio next to the seat number, aria-label still
       "Ghế N là bạn";
     - at ≤ 560px, narrower number inputs (≈ 4.5em) and 4px cell padding;
     - if it still does not fit, hide "% chip" at ≤ 560px.
   - Keep the order of the `td.numc` cells, because `qa/scripts/b2-*.cjs` index them: % chip, $EV %, $EV buy-in,
     cash now, to head. Fix the field-group rows (`tr.muted`) `colSpan` for the merged column.
   - Below 560px, a muted hint "Kéo ngang để xem thêm cột →" sits under the table.

**B-51 Drill focus and answer marking (U-5, D-6).**
1. After an answer (click, S / C / F key, or timeout), focus moves to "Tiếp" with `focus({ preventScroll: true })`.
   - Exceptions: focus stays put when it is in a text-entry field (`TEXT_ENTRY`) or the settings dialog is open.
2. U-5 regression:
   - open Cấu hình mid-drill and click "Chế độ tốc độ" (focus on the checkbox);
   - answer with F, then press Space;
   - exactly one new hand is dealt and the checkbox state is unchanged.
3. Click "Bắt đầu drill" and wait for the hand. Space then does not re-deal: same cards, no "Đang giải" status, and
   the session count is unchanged. S / F still answer.
   - How: when a hand is shown and focus is on the start / "Chia lại" button, on `body`, or inside the previous
     `.dr-spot`, focus the `.dr-spot` container.
   - The container gets `tabIndex={-1}` and `aria-label="Tình huống"`, with no visible ring.
   - A deliberate Tab back to "Chia lại" + Space still re-deals (native activation).
4. After an answer:
   - The chosen action button has `aria-pressed="true"`, class `dr-chosen`, full opacity (still disabled), and a 2px
     outline in the grade colour: `--good` (Best / Correct), `--warn` (Inaccuracy), `--bad` (Mistake / Blunder).
   - The other action button has `aria-pressed="false"`.
   - The best action's button contains the text badge "✓ tốt nhất". It is on the same button when chosen = best.
   - A timeout marks the action it was scored as.
5. "Tiếp (Space)" is the `primary` button after the answer. Shove / Call are action-coloured (B-55), not `primary`,
   and carry the class `dr-play`.
6. The existing keyboard behaviour holds: b6-tester "Space on focused Tiếp advances once", ta-tester AC9 (Space deals
   with the report open), "Space before answering does nothing", "second F after answer ignored".

**B-52 Drill landing (D-2, U-13 part).**
1. Fresh profile at 1440×900 and 1280×800: the "Bắt đầu drill" button is fully above the fold without scrolling. At
   390×844 its top is < 844.
2. Layout of the drill panel:
   - the h2;
   - **one** sentence of intro;
   - a row with "Bắt đầu drill" (class `primary dr-start`, min-height 48px; it stays the first
     `.drill .row button.primary`, which the b6 / ta / tb testers use) plus Độ khó and Tự động;
   - then the Cấu hình `<details>`.
3. Cấu hình is **closed by default**, before the first session and after it. Its summary line ("Cấu hình: Đầu giải
   (early), 8-max, 5–15bb, chipEV…") is the collapsed state. Config errors stay visible outside the details, as today.
4. A closed `<details className="dr-grading"><summary>Cách chấm điểm</summary>` goes under the start row. It holds:
   - the "Bậc chấm …" paragraph (moved out of Cấu hình);
   - the "Accuracy tính theo EV …" paragraph (moved out of the session panel).

   The RNG / timebank note (ModesRow) and the level paragraph stay inside Cấu hình.
5. Session panel at 0 decisions:
   - It shows "Accuracy: —" and "EV mất: —" (no "100.0/100", no "0.0bb/100 quyết định"). From the first decision it
     shows numbers as today.
   - `Quyết định: 0` stays, because smoke parses `Quyết định: (\d+)`.
   - The disabled "Báo cáo phiên" / "Phiên mới" buttons get `title="Cần ít nhất 1 quyết định"`.

**B-53 Touch (U-6c/d).**
1. Under `(hover: none) and (pointer: coarse)`, the key hints "(S)", "(C)", "(F)", "(Space)" and "(R)" are hidden. This
   covers the tournament drill and the old RFI trainer.
   - Wrap each hint in `<span className="kbd">`, keeping the exact text: `Fold <span className="kbd">(F)</span>`.
   - On desktop the hints show, and the accessible names stay identical ("Fold (F)", "Tiếp (Space)", "Shove (S)",
     "Call (C)", "Raise (R)"); smoke selects by these names.
2. Under `(pointer: coarse)`, the drill's Shove / Call, Fold and Tiếp buttons are ≥ 44px tall and ≥ 88px wide.
3. At viewport width ≤ 560px, check after each newly shown hand (start, Tiếp / Space, Drill lại):
   - the `.dr-spot` stage summary line is inside the viewport;
   - the action buttons are fully visible at 390×844.

   Use `scrollIntoView({ block: 'start' })` when the spot's top is above 0 or below a third of the viewport. Desktop
   gets no programmatic scrolling.

**B-54 Contrast, focus ring, landmarks (D-5 part, D-11 part).**
1. Red text uses `--bad-text` #ff6b6b (≥ 5.1:1 on panel and cell, docs/DESIGN-TOKENS.md):
   - `.error`, `button.danger`, `.dr-timeout`;
   - the Mistake / Blunder chips;
   - negative EV cells.

   `--bad` #e5484d is for fills only (timer low, feedback border).
2. Hand labels:
   - RangeGrid labels get the class `.cell-label`.
   - `.cell-label` and the Study `.st-hand` / `.st-freq` sit on the dark pill from DESIGN-TOKENS.md.
   - At 390px the minimum font size is 9px (`.cell-label`, `.st-hand`) and 8px (`.st-freq`).
   - Nash chart cells are unchanged (B-73).
3. `input`, `select` and `textarea` borders use `--border-input` #607084 (≥ 3:1 on panel and bg).
4. Global ring: `:where(button, a, input, select, textarea, summary, [tabindex]):focus-visible { outline: 2px solid var(--focus); outline-offset: 2px }`.
   - Zero specificity, so the existing cell rules win. Add `.cell:focus-visible { outline-offset: 0 }`.
   - `.dr-spot:focus` and `.dr-report h3:focus` have no outline.
   - Tab through the header, the drill and the drawer: every focused control has a computed `outline-width ≥ 2px`.
5. Landmarks and labels:
   - `<nav aria-label="Mục chính">`, and the active tab has `aria-current="page"`.
   - A skip link "Bỏ qua tới nội dung" is the first focusable element, visible on focus, and targets
     `<main id="main" tabIndex={-1}>`.
   - The email input has a visually hidden `<label>` "Email", so `getByLabel('Email')` resolves.
   - The Equity result area has `aria-live="polite"`.

**B-55 Action colours (D-1 part).**
1. `:root` defines the Part 1 tokens of docs/DESIGN-TOKENS.md. A unit test parses `src/styles.css` and asserts that
   `--act-fold/-call/-raise/-allin` equal `PF_COLORS` (case-insensitive).
2. Shove / all-in uses `--act-allin`:
   - drill mini grid (open node);
   - Push/Fold multi and HU push grids;
   - Study open-shove grid;
   - Study villain grid when the villain shoves;
   - `.dr-seat.dr-shove` border and label: 4.62:1 on cell.

   Call uses `--act-call`:
   - drill mini grid (call node);
   - Push/Fold call grids;
   - Study call node;
   - Study villain grid when the villain calls.

   Open raise uses `--act-raise`: the RangeGrid default, used by the Ranges tab and the old RFI trainer.

   Fold uses `--act-fold`: Study fold cells and the `.st-tie` hatch.
3. Grades and states use the feedback tokens only:
   - Best / Correct and `.ok`: `--good`;
   - Inaccuracy and `.warn`: `--warn`;
   - Mistake / Blunder and `.error`: `--bad-text`.

   `--accent` stays for primary buttons, the active tab and the hero seat. `button.link` uses `--link`.
4. Drill buttons:
   - Shove = `--act-allin` background with `--on-fill` text;
   - Call = `--act-call` background with `--on-fill` text;
   - Fold = the neutral default button.
5. Lint test (vitest): `var(--raise)` and `var(--call)` do not occur in `src/components/*.tsx` or in `src/styles.css`
   outside their alias definitions.
   - `PreflopStudy.tsx` and `preflop.css` are excluded.
   - The aliases stay defined (DESIGN-TOKENS.md, "Deprecated aliases").
   - The Nash chart ramp is unchanged (B-73).

**B-56 Drill stage follows the settings (D-8, U-1 UI part).**
1. Add a pure helper in `src/lib/drill.ts`, `drillStageNote(settingsStage: Stage, drillStage: DrillStage)`. It returns:
   - `null` when the drill stage is the settings stage (early / bubble / itm / finalTable);
   - `{ kind: 'nearest' }` when the settings stage has no drill stage (mid → early, nearBubble → bubble,
     ftBubble → finalTable) and the drill uses that mapping;
   - `{ kind: 'override' }` when the user picked another stage.

   Unit tests cover all 7 settings stages × {mapped, other}.
2. The note shows next to the Giai đoạn select and as a suffix of the collapsed summary:
   - override: "(khác thiết lập giải: Giữa giải (mid))" plus a link button "Theo thiết lập giải", which sets
     `draft.stage = drillStageOf(settings.stage)`;
   - nearest: muted "Thiết lập giải: Giữa giải (mid) — drill chưa có giai đoạn này, dùng gần nhất: Đầu giải (early)".
3. An untouched draft still follows the settings, as today. After a user edit, a later settings stage change shows the
   override note; it does not silently change the drill.
4. The drawer sentence "Mọi công cụ (ICM, solver, study, drill) sẽ dùng thiết lập này" becomes accurate. Suggested
   text: "ICM, solver và study dùng toàn bộ thiết lập này; drill dùng định dạng, payout, ante và giai đoạn, còn stack /
   bounty từng ghế chưa dùng trong drill".

**B-57 Settings drawer footer (D-9 part).**
1. Lưu / Huỷ / Mặc định sit in `.drawer-footer`:
   - `position: sticky; bottom: 0`;
   - panel background, top border, padding 12px 0, and a negative bottom margin so it meets the drawer edge.

   At 1280×800 and 390×844, with the drawer scrolled to the top, "Lưu" is fully inside the viewport and not covered.
2. The ✕ button is ≥ 40×40px and keeps `aria-label="Đóng"`. The focus trap and Esc still work
   (`qa/scripts/tournament-settings.cjs` stays green).

**B-9 Vietnamese parse and equity errors (U-11).**
1. Every `Error` thrown by `cards.ts` (parseCard / parseCards), `hands.ts` (parseRange / parseFreq) and `equity.ts` is
   Vietnamese and keeps the offending token. Suggested:
   - "Không đọc được: foo";
   - "Lá bài không hợp lệ: Ax";
   - "Lá bài bị trùng";
   - "Tần suất không hợp lệ trong AA:abc (cần 0..1 hoặc 0%..100%)";
   - "Không biết tay: …";
   - "Hạng bài không hợp lệ trong …";
   - "Viết lá cao trước: …";
   - "Range không hợp lệ: …";
   - "Mỗi người chơi cần bài hoặc một range không rỗng";
   - "Không chia được bài: range trùng với board / lá chết".
2. Regression test `tests/ux1-errors.test.ts` covers each message. Update the existing regexes deliberately:
   - `tests/round1-fixes.test.ts` `/frequency/` → `/tần suất/i`;
   - `tests/edge.test.ts` `/Duplicate/` → `/trùng/`.
3. Equity and the Ranges import show only Vietnamese errors. Smoke's 6 "invalid input shows error" checks stay green.

#### UI notes
- Landing order: h2 → intro sentence → [Bắt đầu drill | Độ khó | Tự động] → ▸ Cấu hình: … → ▸ Cách chấm điểm.
  The spot appears below that.
- Answered state: [Shove ✓ tốt nhất] [Fold (outlined red, pressed)] [**Tiếp (Space)**]. The grade line is unchanged.
- Keep the copy in Vietnamese. Keep the poker nouns (shove, fold, call) as they are. The wider copy pass is B-71.
- Every colour comes from a token. No new hex literal goes into components.

#### Poker / maths notes
- No maths changes.
- B-56 shows the existing `drillStageOf` mapping honestly; it does not add a "mid" drill stage (that is B-59, which
  needs a schema check-constraint change and poker-critic input).
- The drawer copy change (B-56 AC 4) only stops over-promising. B-58 implements per-seat stacks in the drill.

#### Test plan
- **vitest:**
  - `tests/ux1.test.ts`:
    - `drillStageNote`, 7 × 2 cases;
    - CSS token ↔ `PF_COLORS` sync;
    - the `var(--raise)` / `var(--call)` lint.
  - `tests/ux1-errors.test.ts` (B-9).
  - The two updated regexes.
- **`qa/scripts/smoke.cjs` (CI), deliberate updates in the drill section only:**
  - open `.dr-config summary` before `getByLabel('Số ghế')`;
  - read the play button via `.dr-spot button.dr-play`, not `button.primary`;
  - new checks:
    - Cấu hình closed on load;
    - "Accuracy: —" at 0 decisions;
    - Tiếp focused after F;
    - `aria-pressed="true"` on Fold after F;
    - desktop "Bắt đầu drill" above the fold at 1280×800;
    - nav `aria-current="page"`.

  Every other check stays as it is.
- **New `qa/scripts/ux1-tester.cjs`** (Playwright, preview port 4173). It runs desktop 1280×800 and phone 390×844
  (`isMobile`, `hasTouch`) and checks every AC above:
  - scrollWidth on each tab and with the report open (force ≥ 3 mistakes by answering against the best action);
  - the ICM `$EV (% pool)` bounding box;
  - the U-5 reproduction;
  - the Space-after-start reproduction;
  - hints hidden on touch;
  - button sizes on coarse pointers;
  - the sticky "Lưu";
  - focus-ring outline widths;
  - the skip link;
  - `getByLabel('Email')`;
  - the stage override note and reset;
  - Vietnamese errors in Equity ("foo", and a conflicting board).
- **Re-run and keep green (update setup steps deliberately if the closed Cấu hình blocks them; note each change in the
  QA report):**
  - `b6-tester.cjs`, `ta-tester.cjs`, `tb-tester.cjs` and their `-explore` variants;
  - `b6-tester-probe-*.cjs`;
  - `tournament-settings.cjs`;
  - `b2-tester.cjs` and `b2-verify.cjs` (ICM column indexes).
- **QA round:** tester, reviewer and performance-engineer. A poker-critic is not needed (no maths). Add the ux-critic
  for a re-check of D-1 / D-2 / D-4 / D-5 / D-6 at 1280 and 390.

#### Budgets
- **Total:** all emitted JS + CSS grows by ≤ 2 KB gz (sum over `dist/assets`, measured against `origin/main`).
- **`bundle.index.css`:** today 8.98 KB raw / 2.71 KB gz against a 9.5 / 2.9 budget.
  - Expected growth +1.5 KB raw / +0.5 KB gz (tokens, focus ring, mobile cards, sticky footer, `.kbd`), so it will
    exceed the budget.
  - Re-base it to 1.15× the measured size, with the written reason in `"_doc_ux1"`: an a11y / mobile baseline that
    must apply app-wide, so it cannot be lazy.
  - Hard cap: +0.8 KB gz.
- **`bundle.DrillTab.js`:** stays within its unchanged 37.1 / 14.4 KB (growth ≤ 0.5 KB gz). The T-B process rule
  holds: do not raise it.
- **`bundle.DrillRun.js`:** stays within its 12.8 / 5.7 KB.
- **All other bundles:** within their current budgets.
- **No timing budget may regress:** `app.drill.next`, `app.drill.firstSpot`, `app.tab.*.tti`. The focus and scroll
  calls run once per hand.

#### Estimated size

| Area | Lines |
|---|---|
| `styles.css` (tokens, mapping, focus, mobile, footer, kbd) | ~90 |
| DrillTab (landing, grading disclosure, stage note) + DrillStatsLine | ~80 |
| DrillRun (focus, chosen / best marking, scroll, kbd spans) + TrainerTab spans | ~60 |
| IcmTab (merged column, hint), SessionReport (card class), Equity aria-live | ~40 |
| RangeGrid / StudyTab / SolverTab / MultiPushFold / DrillFeedback colours | ~25 |
| App (nav aria, skip link), Auth (label), TournamentSettings(+Drawer) footer / close / copy | ~25 |
| `lib/drill.ts` helper, `cards` / `hands` / `equity` messages | ~40 |
| vitest (ux1, ux1-errors, regex updates) | ~120 |
| `ux1-tester.cjs` + smoke updates + other tester setup fixes | ~280 |
| `bench/budgets.json` | ~5 |
| **Total** | **≈ 765** |

#### Out of scope (deferred, with the reason)
- **Full design system (B-73):** `HandGrid`, `ActionLegend`, the type / space scale, the Nash single-hue ramp,
  side-by-side grid + detail, and Preflop label contrast.
  - It touches every grid, including `PreflopStudy.tsx` / `preflop.css`, which are reserved for B-43.
  - It is an L-size refactor, and it should land with the brand phase (B-75) so the colours are chosen once.
- **Nav / header redesign (B-70):** the scrollable tab strip or bottom bar, the login popover, and the U-7 header jump.
  - It needs a design decision (bottom bar vs strip), changes the App / Auth structure, and moves every tab selector the
    QA scripts use. Too big for a quick-win cycle.
- **Drill from the settings' per-seat stacks and bounties (B-58):** this changes spot generation (`lib/drill.ts`, the
  worker path), replay rebuilding and the history format.
  - It needs poker-critic input on which nodes a fixed final table deals.
  - It is the top candidate after B-43, not a quick win.
- **Satellite drill scenarios (B-60):** content. The poker-critic must first define the "safe stack" spots and the
  meaning of the bb equivalent under satellite ICM.
- **PKO default bounty (B-61):** this may be a model issue (the bounty-to-chip conversion at mid stage), not a default.
  The poker-critic must assess it before any change; changing a default by fiat could hide a real bug.
- **Beginner mode and glossary (B-66):** an L-size feature that needs a content plan. UX-1 only removes the wall of
  text from the landing (B-52).
- **Copy pass (B-71):** it renames buttons that QA scripts select by name ("Solve" → "Tính Nash"). Do it as its own
  package, with a smoke sweep.
- **Roving-tabindex grids and keyboard Ranges painting (B-72):** they touch all grid components, including Preflop.
- **Also deferred:** the mid drill stage (B-59), drill-copy contradictions (B-65, which need lib changes plus a
  poker-critic look), empty states (B-74) and the legacy cash mode (B-67, a product decision).

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-43 | P3-1b: shipped preflop grid (tables × antes × open 2/2.2/2.5 × 15–60bb) via scripts/build-preflop.mjs, lazy JSON loader, instant stack switching, poker-critic validation report (PREFLOP.md §8) | feature | PM P3-1 split | high | 3 |
| B-44 | P3-2: 4-bet to size + 5-bet jam branches, Study nodes vs 3-bet / vs 4-bet / vs 5-bet jam, ICM + PKO terminal payoffs (pot lottery through ICM, PREFLOP.md §2.4), chipEV ↔ ICM comparison | feature | user plan Phase 3 batch 2 (+ dogfood U-15 "no ICM / bounty at 15–60bb", U-4 "BB vs BTN 25bb 3-bet 0%" = known P3-1a P-5) | high | 3 |
| B-45 | P3-3: Trainer drills for every preflop node (Fold / Call / Raise / 3-bet / 4-bet / All-in) | feature | user plan Phase 3 batch 3 (+ dogfood U-15: the grinder's #2 request) | high | 3 |
| B-46 | Preflop: SB limp-or-raise tree (BB vs limp check / iso / jam; SB vs iso fold / call / jam), honours `open.sb` | feature | PM P3-1 (ROADMAP "SB complete") | med | 3 |
| B-47 | Preflop: multiway (cold call + squeeze, BB overcall) beyond the one-responder model | feature | PM P3-1 (+ dogfood U-4 "SB vs BTN 40bb all-in 16%" = known P3-1a P-2, BB-only flats) | med | 3 |
| B-48 | Preflop: per-seat stacks (final table) in the preflop solver | feature | PM P3-1 | med | 3 |
| B-49 | Preflop: calibrate the equity-realization factors against our own postflop solver, then replace them by postflop sub-solves | feature | PM P3-1 | med | 4 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills; spot builder (pick position, stacks, action, then drill) | feature | user + docs/TRAINER.md (+ dogfood U-15) | med | 3 |
| B-16 | Custom payouts: clearing the paste box shows no error and Save keeps the old table (T-10, B-1 verify) | bug | QA B-1 | low | — |
| B-17 | Payout preview rounds tiny paid share to 0.00% (show <0.01%) (T-11) | polish | QA B-1 | low | — |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-19 | Nash chart: a locally stored computed chart overrides a later-shipped chart for the same setup (skip shipped setups in loadStoredCharts; rewrite storage tests) | bug | code-review B-4 | low | — |
| B-20 | Study: satellite where all remaining players have seats → ICM break-even/diff meaningless; warn 'ICM không áp dụng' and make reportDiff respect the EV-neutral band; settings should warn seats ≥ players left | bug | QA B-5 verify T-1 | low | — |
| B-21 | Study: call-node title shows hero stack instead of effective stack with per-seat stacks | polish | QA B-5 verify | low | — |
| B-22 | Drill: first ICM bubble/ITM spot p90 ~9–10 s (> 8 s budget); parallel ICM payoffs across workers (perf F-1 opt 3) or runtime spot pool in IndexedDB. Dogfood U-9 (production, 1,000 runners, bubble, ICM, call + shove, 5–20bb): with quick answers the pre-solve does not keep up, and every 3rd–4th hand waits 1.8–4.8 s (3.8 s, 0.01, 0.01, 1.8 s, 0.01, 0.01, 2.8 s). `app.drill.next.icm` assumes 3 s on each feedback, so also bench a 1 s answer cadence (Cấp 4, timebank) | perf | QA B-6 perf + dogfood U-9 | med (raised: user-visible) | 2 |
| B-23 | Drill: satellite stage where everyone left has a seat teaches nothing — block/warn (with B-20) | bug | code-review B-6 | low | 2 |
| B-24 | drill_decisions retention (keep newest ~5k/user) + compact `spot` (perf F-4); modulepreload for the drill chunk (F-5) | perf | QA B-6 perf | low | — |
| B-25 | Worker: shared-cache admission policy instead of caller `cache` flag; merge drill/study worker branches | chore | simplify B-6 | low | — |
| B-26 | Trainer: sync the difficulty level + adaptive window to Supabase (v1 keeps it in localStorage per user/device) | feature | PM T-A | low | — |
| B-27 | Session report: filters (stage/stack/position/grade) and export/share a hand (TRAINER.md §5) | feature | PM T-A | low | 6 |
| B-28 | DB: `create index if not exists drill_decisions_session_idx on public.drill_decisions(user_id, session_id, created_at)` — a past-session report now walks every row of the user (no DDL allowed in T-A; the client caches the last 5 loaded sessions) | perf | QA T-A perf F-6 | low | 2 | (done in T-A code-review: drill_decisions_session_idx)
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
| B-39 | Bench: `app.nashChart.hover.max` and `icm.tableField.N9.left5000` sit at 95–99.6% of budget on a slow host with unchanged code; re-run when they fail together with a slow `host.cpu.control` before acting, and consider widening with a written reason | perf note | QA T-B perf F-7 | low | — |
| B-40 | Bench: `bundle.display.js` (0.21 KB shared chunk: rgba helper + dateText) has no budget; add 0.3 / 0.3 KB or let `manualChunks` merge it into `index` (one request fewer) | perf | QA T-B perf F-8 | low | — |
| B-41 | Drill: persist the Tự chọn RNG / speed toggles and timebank seconds (localStorage per user, like the level state; in memory only since T-B) | feature | QA T-B tester note / fixer | low | 2 |
| B-7 | rangeToString exports freq < 0.005 as 0.00 (lost on re-import) | bug | QA r1 O-1 | low | — |
| B-8 | parseFreq accepts 0x1 / 0b1 / 1e0 | bug | QA r1 O-2 | low | — |
| B-9 | Range-parse and equity errors are in English (dogfood 2026-12-10 U-11: "Could not deal…", "Cannot parse token: foo" in the Equity tab) → **UX-1** | polish | QA r1 O-3 + dogfood U-11 | 6 (2×3÷1) | — |
| B-10 | Typecheck tests/ (tsconfig includes only src) | chore | QA r1 | low | — |
| B-11 | Requests to a dead worker never settle (restart worker on failure) | bug | code-review r1 | low | — |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-50 | Mobile overflow at 390px: session-report "lỗi nặng nhất" table widens the whole page to ~540px (`.two-col` `1fr` → `minmax(0,1fr)`, stacked mistake cards); ICM $EV columns hidden off-screen with no hint → **UX-1** | bug | dogfood U-6a/b, D-4 | 12 (4×3÷1) | — |
| B-51 | Drill focus + answer marking: Space toggles a focused checkbox (U-5) or re-deals via the focused "Chia lại"; after answering, the chosen action is not shown (Shove stays primary-green after a Fold); focus "Tiếp", `aria-pressed` + grade outline, "✓ tốt nhất" badge → **UX-1** | bug | dogfood U-5, D-6 | 12 (4×3÷1) | — |
| B-52 | Drill landing: "Bắt đầu drill" below the fold (about 3 screens down on a phone); Cấu hình collapsed by default, grading text in a "Cách chấm điểm" disclosure, one-line intro; empty session shows "Accuracy 100.0" → "—" → **UX-1** | ux | dogfood D-2, U-13 part | 12 (4×3÷1) | — |
| B-53 | Touch: keyboard hints "(S) (F) (Space)" shown on phones; drill buttons 36px tall; situation line scrolled above the fold when a hand is dealt → **UX-1** | ux | dogfood U-6c/d, D-5 targets part | 9 (3×3÷1) | — |
| B-54 | AA contrast (red text 4.20 / chips 3.62, labels on fills 1.9–2.9, input borders 1.32) + global `:focus-visible` ring + nav `aria-label` / `aria-current`, skip link, email label, Equity `aria-live` → **UX-1** | a11y | dogfood D-5 part, D-11 part | 9 (3×3÷1) | — |
| B-55 | One action palette (`--act-fold/call/raise/allin` = Okabe–Ito, as `PF_COLORS`) on every non-preflop grid, the drill seats and buttons; feedback colours (`--good/--warn/--bad`) separate from action colours (docs/DESIGN-TOKENS.md) → **UX-1** | ux | dogfood D-1 part | 9 (3×3÷1) | — |
| B-56 | Drill stage silently differs from the settings stage (settings "Giữa giải" → drill "Đầu giải", no note); show a "khác thiết lập giải" / "gần nhất" note and a reset; drawer copy no longer promises per-seat stacks in the drill → **UX-1** | ux | dogfood D-8, U-1 UI part | 9 (3×3÷1) | 2 |
| B-57 | Settings drawer: Lưu / Huỷ / Mặc định only at the bottom of a long scroll → sticky footer; ✕ close 40×40 → **UX-1** | ux | dogfood D-9 part | 9 (3×3÷1) | — |
| B-58 | Drill "Bàn của tôi": deal spots from the settings' per-seat stacks, bounties, hero and button seat (FT / any stage), instead of random 5–15bb stacks and random bounties (21.25×) — the drawer says every tool uses the settings. Replays and history must carry the fixed table. **PC light:** which nodes a fixed table deals (opens of the hero's seat; calls vs each earlier seat; skip non-decisions) | bug (high) | dogfood U-1, U-15, U-8 part | 7.5 (5×3÷2) | 2 |
| B-59 | Drill realism: a "mid" drill stage (players left / avg stack from the settings, needs the `drill_decisions_stage_check` schema change) and levels that move through stages (mid → bubble → FT) instead of "Đầu giải · 1.000/1.000" chipEV at every level, Cấp 4 included. **PC:** model at mid (chipEV vs ICM far from the money), stack ranges per stage | feature | dogfood U-8, D-8 | 3 (3×2÷2) | 2 |
| B-60 | Satellite drills: hero is always shorter than average, so every answer is "shove any two". Add stacks around / above average and a "ghế an toàn" (safe-seat) scenario where big stacks fold AA; explain the ICM → bb conversion ("EV call − fold −34.80bb" with 15bb at risk). **PC required:** define the scenarios and whether the hero-chip bb equivalent is meaningful when chips beyond a seat are worth ~0 | content | dogfood U-3 | 4 (4×2÷2) | 2 |
| B-61 | Default PKO push/fold (GG PKO, mid stage, 10bb, ICM + bounty) gives "UTG shove 100%, BB call 75.9%" with "Bounty ≈ 15bb (150% stack)". **PC required first:** is this a model bug (bounty-to-chip conversion at mid stage, average bounty (field / left)^progressive vs starting stack) or a realistic but unlucky default (10bb at mid stage)? Then fix the model or change the default (e.g. 20bb, or a bounty / stack ratio check with a warning). No change by fiat | content (high, pending PC) | dogfood U-2, U-8 part | 4 (4×2÷2) | 2 |
| B-62 | Preflop 15–60bb review: BTN RFI 25bb (8-max, BB ante, 2bb, chipEV) folds 98s–54s, T7s, T9o but opens Q8o, K3o, K2o, Q5s, J9o and jams 22 100%. This is not covered by the labelled P3-1a limits (BB-only flats → B-47, small 3-bets rare → B-44, chipEV, realization). **PC required:** report whether the cause is the realization model (no playability credit for suited connectors → B-49), the fold / call / jam truncation after a 3-bet, or a bug; compare with the §5.4 bands. No range edits without the report | content | dogfood U-4 | 2 (4×1÷2) | 3 |
| B-63 | Preflop Study default nodes: "Gặp open raise" opens on UTG+1 vs UTG and "Gặp open all-in" on an empty node ("UTG gần như không open all-in ở 25bb"); default to BB vs BTN and BB vs SB jam. Touches `PreflopStudy.tsx` → after B-43 merges (or inside B-43 if it fits) | ux | dogfood U-4 | 9 (3×3÷1) | 3 |
| B-64 | ICM tab: merged outside-table field groups show identical $EV (33.7bb and 81.9bb groups both 1.26 buy-in, above a 40bb seat at 1.01): an artefact of the merged-field approximation displayed as real. Show merged groups as one row (or flag "gộp, xấp xỉ") so values stay monotone; with B-18. **PC light:** confirm the display rule | bug | dogfood U-10 | 4.5 (3×3÷2) | 2 |
| B-65 | Drill copy contradictions: (a) "Equity 46.4%; cần ≈ 46.4% → không đủ" while the solver calls 75% and grades Best (near-tie wording, `drillExplain.ts`; **PC** check); (b) a "tay hỗn hợp" RNG line on a pure hand; (c) a 0.00bb timeout listed among "lỗi nặng nhất" | bug | dogfood U-12 | 6 (2×3÷1) | 2 |
| B-66 | Beginner mode: short intros, tooltips / glossary for jargon (Accuracy, Best/Correct, bb tương đương, % pool, bubble factor, exploitability, node, cover, FGS, Malmuth–Harville) | feature | dogfood U-13, D-7 jargon | 2 (4×2÷4) | 6 |
| B-67 | Cash / legacy content in a tournament app: "Preflop RFI (cash, cũ)" is the second drill mode, Ranges uses 6-max 100bb cash presets, HU push/fold says "không có ante". Move it behind "Chế độ cũ" or remove it (product decision; smoke selects the RFI button) | ux | dogfood U-14, D-7 | 6 (2×3÷1) | — |
| B-68 | ICM: Future Game Simulation (FGS) option next to Malmuth–Harville (ROADMAP "FGS later") | feature | dogfood U-15 | 1 (2×2÷4) | 2 |
| B-69 | Study "Theo thiết lập (ghế 4: BB → SB)": with hero = BB, the open-shove node silently switches the hero to SB with the SB's 28bb in the title next to "stack hiệu dụng 8bb"; say why and show the effective stack (with B-21) | polish | dogfood U-16 | 6 (2×3÷1) | 2 |
| B-70 | Nav / header redesign: the mobile header is 298px (35% of the screen, tabs on 4 rows); the desktop nav wraps; the header jumps ~40px when "Đã lưu trên máy này" appears. Tab strip or bottom bar ≤ 112px, login popover, short settings chip | ux | dogfood D-3, U-6e, U-7 | 6 (4×3÷2) | — |
| B-71 | Copy pass: one term per concept ("Gặp shove", "Gặp open raise"), Vietnamese button verbs ("Tính Nash" for "Solve"), the session report's "bỏ (fold) → tất tay (shove)" aligned with the app, assumptions behind one "xấp xỉ" disclosure, tab names. Smoke sweep needed | ux | dogfood D-7 | 4.5 (3×3÷2) | — |
| B-72 | A11y II: roving tabindex + arrow keys on 13×13 grids (169 tab stops today), Ranges cells as buttons with keyboard paint, sub-mode toggles as tablists / `aria-pressed`, `aria-live` on Study / ICM status lines | a11y | dogfood D-11 rest | 4.5 (3×3÷2) | — |
| B-73 | Design system (docs/DESIGN-TOKENS.md Part 2): `HandGrid` replacing the 4 grid implementations, `ActionLegend` on every grid (Push/Fold and the drill mini grid have none), single-hue Nash ramp (colour-blind safe), Preflop label contrast, grid + detail side by side ≥ 1100px, larger phone labels, type / space / radius scales, 40px touch targets, drawer field groups (hide "Tốc độ"), active tab ≠ primary button. Retire the `--raise` / `--call` aliases | ux | dogfood D-1 rest, D-5 rest, D-9 rest, D-10, critic "design system" | 2 (4×2÷4) | — |
| B-74 | Empty / loading states: placeholder grid before Solve on Push/Fold multi and HU, equity bars, "Bắt đầu drill" CTA in the empty history, explain disabled buttons | ux | dogfood D-12, D-5 part | 6 (2×3÷1) | — |
| B-75 | Brand identity (ROADMAP "Brand identity"): name, logo, display font with Vietnamese diacritics, signature colour that is not an action colour, Vietnamese grade names / badge shapes; user approves name and logo | feature | dogfood D-13 + ROADMAP | 1.5 (3×2÷4) | — |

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
  + 10%.
- **Perf F-8 (headroom):** `preflop.grid.file.max.gzip` and `preflop.grid.total.raw` sit at 92–93% of budget; the next
  model changes (B-44 / B-47 / B-49) may cross them. Fallbacks in PREFLOP.md §8.2 (1/100 rows for late nodes, split
  `ring`); a binary payload would be −23% gz (771 vs 1,005 KB) but loses CDN JSON compression — last resort.
- **Tester T-5:** `qa/scripts/tb-tester.cjs` "timeout shows as hết giờ in the worst list" is flaky (random drill spots);
  assert on a deterministic spot.
- **Poker-critic P-6 polish:** the footer's "/ lượt tới BTN" would read better as "khi fold tới BTN" (1a copy, shared
  by the on-demand footer and tests).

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

Recommendation: run one poker-critic preflight on B-60 / B-61 / B-62 while UX-1 and B-43 are in development. Its
report goes to `qa/reports/dogfood-2026-12-10/poker-critic.md`.

**Queue after B-43 and UX-1**
1. B-58 (high-severity bug: the drawer promise; 7.5).
2. B-61 / B-60, once the PC report lands.
3. B-63.
4. B-70.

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
| UX-1 (B-50..B-57, B-9) | Dogfood quick wins: mobile overflow, drill landing/focus/marking, touch, contrast + focus ring, action-colour tokens, stage note, sticky drawer footer, Vietnamese errors | fix/ux-dogfood-1 |
