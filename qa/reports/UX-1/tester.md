# UX-1 tester report (fix/ux-dogfood-1, worktree /home/user/wt-ux-1)

Date: 2026-12-10. Build under test: `npm run build` of HEAD `63420f3`, served by `npx vite preview --port 4175`.
Spec: docs/BACKLOG.md "Parallel package UX-1" + docs/DESIGN-TOKENS.md Part 1. Read-only on `src/`; no commits.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass (exit 0) |
| `npm test` (before my tests) | pass: 46 files, 746 tests |
| `npm test` (with new `tests/ux1-edge.test.ts`) | 815 pass, **3 fail** (T-3, a real lib edge case) |
| `npm run build` | pass |
| `qa/scripts/smoke.cjs` | pass 143/143 |
| `qa/scripts/ux1-tester.cjs` | pass 70/70 |
| `qa/scripts/b6-tester.cjs` | pass 79/79 (overwrote `qa/reports/B-6/tester-mobile.png`; restored with `git checkout`) |
| `qa/scripts/ta-tester.cjs` | pass 41/41 |
| `qa/scripts/tb-tester.cjs` | pass 56/56 |
| `qa/scripts/p3-tester.cjs` | pass 31/31 |
| `qa/scripts/ta-tester-explore.cjs` | pass 47/47 |
| `qa/scripts/tb-tester-explore.cjs` | pass 43/43 |
| New exploration `qa/scripts/ux1-tester-explore.cjs` (390 touch / 768 / 1440, keyboard, colours, stage note, contrast, regressions) | 110/117. All 7 failures are T-1, T-2 and T-4 below |
| Dogfood U-5 (Space toggles the checkbox) | fixed (ux1-tester, plus timeout probe) |
| U-6a / D-4 (report page-wide scroll) | fixed at 390 / 768 / 1440 |
| U-6b / D-4 (ICM $EV off-screen) | fixed: the $EV (% pool) column ends at 352px at 390px; hint shown for every event type |
| U-6c (stage line above the fold) | fixed at 390 for start / Tiếp / Drill lại. **Still happens at 561–~800px after Drill lại** (T-4) |
| U-6d (key hints on touch) | fixed (hidden on touch, shown at 768 / 1440) |
| U-11 (English Equity errors) | fixed: 12 Equity cases at each width are all Vietnamese. Lib edge case in T-3 |
| U-13 / D-2 (wall of text, start below the fold) | fixed: 1 visible paragraph; start button fully in view at 768 / 1440, top at 518px at 390 |
| D-1 (action colours) | fixed on every grid: drill mini grid (open + call), `.dr-seat.dr-shove`, Study open / call / both villain grids, `.st-tie` hatch, Push/Fold multi + HU, Ranges, the old RFI grid |
| D-5 (contrast) | tokens pass. Exception: the disabled "✓ tốt nhất" button (T-5) |
| D-6 (chosen not shown) | fixed (aria-pressed, outline in the grade colour, badge, Tiếp primary; a timeout marks the scored action) |
| D-8 (two stage settings) | fixed (nearest / override notes, summary suffix, keyboard-reachable reset link) |
| D-9 (drawer Save hidden, small ✕) | Lưu now visible and ✕ is 40×40. **Footer does not meet the drawer edge, and it hides focused fields** (T-1, T-2) |
| Keyboard-only drill (Tab → start, S/C/F, Space ×6, Tab → Báo cáo phiên, Drill lại, answer) | pass; a visible 2px ring at every step |
| Page errors / console errors (all runs) | none |

## Findings (by priority)

### T-1 (minor): the sticky drawer footer stops 24px short of the drawer edge, and fields scroll visibly underneath it
- **Where:** `src/styles.css:179` (`.drawer-footer { position: sticky; bottom: 0; … margin: 8px 0 -24px }`) together with
  `src/styles.css:65` (`.drawer { … padding: 16px 20px 24px }`).
  - A sticky element's constraint box is the scrollport inset by the scroll container's padding, so `bottom: 0` sticks
    24px above the drawer's bottom edge.
  - The negative margin only changes layout at the very end of the content. It does not move the sticky position.
- **Repro:** at 1280×800, 390×844 or 1440×900, open "⚙ GGPoker · 8-max …" (Thiết lập giải). Leave the drawer scrolled to the top.
- **Expected (B-57 AC 1):** the footer "meets the drawer edge".
- **Actual:**
  - Footer bottom is 776px against a drawer bottom of 800px (24px gap). The gap is the same at 390 (820 / 844), at 768 and at 1440.
  - At the top of the drawer, the next fields show through in that strip: the "Top 15% ITM (kiểu GG)" select at 1280 and the
    payout-preview line at 390.
  - At the bottom of the drawer, an empty 24px band stays below the footer.
- **Fix (verified by injecting it in the browser):** `.drawer-footer { bottom: -24px }`. The gap was then 0px at the top
  and 0.08px at the bottom.
- **Probe:** `qa/scripts/ux1-tester-drawer-probe.cjs`.

### T-2 (minor, a11y): when you Tab through the drawer, the focused field is up to 94% hidden behind the sticky footer
- **Where:** `src/styles.css:65` / `:179`. Nothing reserves scroll space for the sticky footer.
- **Repro:**
  1. At 1280×800, open Thiết lập giải.
  2. Focus ✕ and press Tab repeatedly.
- **Expected:** a focused control stays visible above the footer.
  - WCAG 2.4.11 (AA) only fails when the control is entirely hidden. 2.4.12 (AAA) asks for no overlap at all.
  - The B-54 AC also asks that every focused control in the drawer has a visible ring.
- **Actual:**
  - "Open size (bb)" is 91% covered (31 of 34px). The SB "Limp hoặc raise / Chỉ raise" select is 94% covered.
  - "Số người chơi" (33%) and "Trả thưởng" (28%) are partly covered.
  - The ring is there, but you can hardly see it. Reproduced at 390, 768 and 1440.
- **Fix (verified):** `.drawer { scroll-padding-bottom: 96px }` (about the footer height, 12+36+12 plus the 1px border, with margin). With it plus the T-1
  fix, the most of any focused control that was covered dropped to 0%.

### T-3 (minor, lib; the UI cannot reach it): `parseCard` throws an English `TypeError` for a 0- or 1-character input
- **Where:** `src/lib/cards.ts:12`. `s[1].toLowerCase()` on `undefined` (and `s[0]` on `''`, line 11).
- **Repro:** `parseCard('A')`, `parseCard('Z')` or `parseCard('')` gives `TypeError: Cannot read properties of undefined (reading 'toLowerCase')`.
- **Expected (B-9 AC 1):** every error from `parseCard` is Vietnamese and keeps the token: `Lá bài không hợp lệ: A`.
- **Actual:** an English TypeError.
- **Can a user hit it?** No:
  - `parseCards` checks for an even length first.
  - `parseCard` has no other caller in `src/`.
  - A fuzz of 3000 random tokens through `parseRange` and `parseCards` found no English or non-`Error` message.
  - So this is a latent lib bug only.
- **Tests:** three failing tests in `tests/ux1-edge.test.ts` ("parseCard("A" | "" | "Z") throws a Vietnamese error"). They are left failing on purpose.
- **Fix:** `if (s.length !== 2 || r < 0 || su < 0)` with guarded indexing, for example `(s[1] ?? '')`.

### T-4 (minor): after "Drill lại" at 561–~800px, the replayed hand's stage line and seats are above the viewport
- **Where:** `src/components/DrillRun.tsx:336`. Programmatic scrolling only runs at `(max-width: 560px)`, but the layout is
  one column up to 860px (`.two-col`).
- **Repro:**
  1. At 600×960 or 768×1024 (touch or not), start a drill and make 3 mistakes.
  2. Open Báo cáo phiên and scroll to "Drill lại N lỗi này", then tap it.
- **Expected:** the dogfood intent of U-6c: the "Drill lại lỗi 1/N" banner, the stage line and the seats are visible with the buttons.
- **Actual:**
  - At 600×960: banner top −249px, stage line −214px, seats −169px. Only the cards and the buttons are in view.
  - At 768×1024: stage line −38px, seats −11px.
  - At 820×1180 it fits.
- **Note:** this is outside the letter of B-53 AC 3 ("≤ 560px", "desktop gets no programmatic scrolling"), so it is a gap in the spec rather than in the implementation.
- **Suggestion (PM call):** apply the "top < 0" half of the rule up to 860px, or always for a replay. The "below a third" half can stay phone-only.
- **Probe:** `qa/scripts/ux1-tester-replay-scroll-probe.cjs`.

### T-5 (minor, contrast): the "✓ tốt nhất" badge is hard to read when you picked the other action
- **Where:**
  - `src/styles.css:26` (`button:disabled { opacity: .5 }`) applies to the best-action button.
  - `.dr-spot button.dr-chosen` (`:171`) restores opacity only on the chosen button.
- **Repro:**
  1. At 1280×800, start a drill.
  2. Answer Fold on a hand where Shove is best, or the other way round.
- **Expected:** D-6 wants the best action marked so the user learns from it. The badge is the key information, so it should
  meet text contrast. WCAG exempts disabled controls, but this badge is feedback, not a control label.
- **Actual (pixels measured from an element screenshot):**
  - "Shove ✓ tốt nhất": 2.6:1.
  - "Fold ✓ tốt nhất": 4.2:1.
  - Both have computed opacity 0.5.
- **Suggestion:** `.dr-spot .dr-actions button:has(.dr-best) { opacity: 1 }`, or give the badge its own full-opacity pill.
- **Probe:** `qa/scripts/ux1-tester-best-badge-probe.cjs`.

### T-6 (nit): the class name `dr-fold` now means two things
- **Where:** `src/components/DrillRun.tsx:384`. The new Fold action button gets class `dr-fold`, which is also the
  folded-seat class `.dr-seat.dr-fold` (`src/styles.css:138`).
- **Effect:**
  - There is no visual bug today, because the seat rule is qualified by `.dr-seat`.
  - But a selector like `.dr-spot .dr-fold` now matches 6 elements (5 seats plus the button). I hit this in a probe (Playwright strict-mode violation).
  - The QA scripts use `button.dr-fold`, so they are fine.
- **Suggestion:** rename the button class to `dr-fold-btn`, or `dr-act-fold` to match `dr-play`.

### Observations (not bugs)
- **Fresh profile:**
  - Default settings are "Giữa giải (mid)", so every new user's collapsed summary reads "Cấu hình: Đầu giải (early) (gần
    nhất với thiết lập giải: Giữa giải (mid)), 8-max, 5–15bb, chipEV".
  - This is correct per B-56, but it is a long first impression at 390px (2 lines).
- **Focus after "Theo thiết lập giải":** the link removes itself, so focus falls to `<body>`. Keyboard users then lose their place in Cấu hình.
  Consider focusing the Giai đoạn select afterwards.
- **Colours:**
  - The old RFI trainer's Raise button is still the green `--accent` primary. B-55 AC 4 covers only the drill buttons.
  - `--good` has the same hex as `--accent` (by design in DESIGN-TOKENS.md), so a "Best" chip and the "Tiếp" primary button share a colour.
- **ICM hint:** the "Kéo ngang…" hint shows at 390px for every event type. The table really does scroll in all 7 types
  (338–493px of content in a 324px box), so the hint is accurate.
- **Timeout:** the scored action is marked (aria-pressed, `dr-chosen`, `--warn` outline for Inaccuracy). Focus goes to Tiếp
  from the spot and from a checkbox, and stays in "Stack nhỏ nhất" (text entry), as the spec says
  (`qa/scripts/ux1-tester-timeout-probe.cjs`).
- **Contrast (computed from computed styles):** all pass.

  | Element | Ratio |
  |---|---|
  | select / input border vs panel | 3.25 |
  | muted intro | 5.58 |
  | start / Tiếp on accent | 6.75 |
  | Shove on `--act-allin` | 6.05 |
  | Blunder chip on cell | 5.10 |
  | `.error` and `button.danger` on panel | 5.92 |
  | link | 6.29 |
  | chosen outline vs panel | 4.20 |
  | `.cell-label` pill over raise | 9.19 |
  | `.cell-label` pill over all-in | 10.17 |
  | worst Study `.st-hand` / `.st-freq` | 10.17 |
- **Regressions in other tabs:** none found.
  - Ranges: import / export round trip works, and "AKx" gives "Không đọc được: AKx".
  - ICM: you can switch hero through the merged seat cell, and the field-group rows add up to the header colspan.
  - Old RFI trainer: R and Space work, "Raise (R)" on desktop and "Raise" on touch.
  - Header: every Tab stop has a ring.
  - Push/Fold multi / HU and Study solve without errors.

## New tests and scripts

`tests/ux1-edge.test.ts` has 72 tests: 69 pass and 3 fail (T-3). It covers:
- **B-9 `parseCard` / `parseCards`:**
  - 0- and 1-character input (T-3);
  - odd length keeps the token;
  - the bad card is named in a list;
  - suit symbols;
  - a case-insensitive duplicate ("As,AS");
  - separators only.
- **B-9 `parseRange`:** 12 malformed inputs with their exact messages (`AA:`, `AA:-0.1`, `AA:101%`, `AA:50%%`, `AA:0.5:1`,
  `kAs`, `KA`, `AKs-KQs`, `AKs-AQo`, `AKx`, `A`, `22+-`). Also:
  - the user's casing is kept;
  - the first bad token wins;
  - empty input is not an error;
  - a seeded 3000-token fuzz finds no English or TypeError message.
- **B-9 `calcEquity`:**
  - hole card on the board;
  - the same card held by two players;
  - a range emptied by card removal;
  - an all-zero range;
  - a full 5-card board deals and the equities sum to 1.
- **B-54 / B-55 contrast computed from the `:root` values in `src/styles.css`:**
  - `--bad-text` ≥ 5.1 on panel and cell;
  - `--good` / `--warn` ≥ 4.5;
  - `--link` ≥ 4.5;
  - `--border-input` ≥ 3 on panel and bg;
  - `--focus` and the `--bad` outline ≥ 3;
  - `--on-fill` on every action fill ≥ 4.5;
  - `--act-allin` on cell ≥ 4.5;
  - pill label over every fill (with the .85 fill opacity) ≥ 9.
- **CSS guards for the B-43 merge rules:**
  - the `.cell` selectors are exactly the base rules plus `.cell:focus-visible` and `.cell .cell-label`;
  - no `.pf-cell` / `.pf-hand` / `.pf-bars` in `styles.css`;
  - `.kbd` is hidden only under `(hover: none) and (pointer: coarse)`;
  - coarse-pointer button sizes;
  - no outline on `.dr-spot:focus` and `.dr-report h3:focus`.
- **UI rule "no hex literal in components":** none in `src/components/*.tsx` (PreflopStudy excluded).
- **B-56:** `drillStageNote` invariants over all 7 × 4 (settings stage, drill stage) pairs.
- **B-52:** `StatsLine` at 0 decisions shows dashes, no "100.0/100" and no "bb/100". The smoke regex still parses
  `Quyết định: 0`, and no ICM line appears.

Scripts, all in `qa/scripts/` with base URL as argv[2]. None of them write under `qa/reports`:
- `ux1-tester-explore.cjs`: the full exploration (per-width sweep, keyboard-only, colours, stage note, contrast, regressions).
- `ux1-tester-drawer-probe.cjs`: T-1 / T-2.
- `ux1-tester-replay-scroll-probe.cjs`: T-4.
- `ux1-tester-best-badge-probe.cjs`: T-5 (pixel contrast).
- `ux1-tester-timeout-probe.cjs`: timeout marking and focus.
- `ux1-tester-icm-hint-probe.cjs`: the ICM hint for each event type.

## Housekeeping
- The preview on port 4175 has been stopped.
- `qa/reports/B-6/tester-mobile.png` (overwritten by b6-tester) was restored with `git checkout`.
- Nothing was committed. No `src/` file was changed.
