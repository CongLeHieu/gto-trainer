# Design tokens

Owner: product-manager (spec) and developer (implementation). Source: the ux-critic dogfood report
(`qa/reports/dogfood-2026-12-10/ux-critic.md`, D-1, D-5, D-11).

This file has two parts:
- **Part 1** lists the tokens package UX-1 (B-54 / B-55) adds to `:root` in `src/styles.css`. They are binding.
- **Part 2** is the target set for the design-system item (B-73). It is not binding yet.

Contrast is WCAG 2.x relative luminance. The UI is dark only.
- Surfaces: `--bg` #0f1419, `--panel` #182029, `--cell` #222c37.
- Text needs ≥ 4.5:1 (AA, normal size).
- Non-text UI (input borders, focus ring) needs ≥ 3:1.

## Part 1: UX-1 tokens (binding)

### Action colours: one meaning each, used by every hand grid, legend and drill control

| Token | Value | Meaning | Notes |
|---|---|---|---|
| `--act-fold` | `#2b3642` | fold | Replaces `FOLD_COLOR` in StudyTab and the `#2b3642` in `.st-tie`. |
| `--act-call` | `#009E73` | call, and check (one colour for the passive play, buttons and grids alike; `--brand` fills a range that says nothing about actions) | Was `--call` (blue #3e8ed0) on the push/fold and Study grids. |
| `--act-raise` | `#E69F00` | open raise / 3-bet (to a size) | Ranges tab (RangeGrid default). |
| `--act-allin` | `#CC79A7` | shove / all-in | Was `--raise` (red) on the push/fold, Study and drill grids and the drill seats. |
| `--on-fill` | `#0f1419` | text on a solid action fill | Contrast: on all-in 6.05, on raise 8.22, on call 5.41. |

- The values are the Okabe–Ito colours already in `PF_COLORS` (`src/components/display.ts`, used by the Preflop Study).
- `PF_COLORS` is **not** edited in UX-1. A unit test keeps the CSS tokens equal to it.

### Hand labels on fills
- Grid hand labels (RangeGrid `.cell-label`, Study `.st-hand` / `.st-freq`) sit on a dark pill: `rgba(15,20,25,.72)`,
  radius 3px, padding 0 2px.
- Label text `--text` #e6edf3 on the pill over each fill gives ≥ 9:1: all-in 10.19, raise 9.19, call 10.54.
- The white label on a bare fill failed: 1.9–2.9:1.

### Feedback colours: grades, errors, EV sign (never used for actions)

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--good` | `#3fb68b` | Best / Correct, `.ok`, positive EV | 6.48 on panel, 5.58 on cell |
| `--warn` | `#e0b040` | Inaccuracy, `.warn`, "xấp xỉ" | 8.18 on panel, 7.05 on cell |
| `--bad` | `#e5484d` | fills only (timer low, borders) | not for text (4.20 on panel, 3.62 on cell) |
| `--bad-text` | `#ff6b6b` | Mistake / Blunder chips, `.error`, `.danger`, negative EV, timeout text | 5.92 on panel, 5.10 on cell |

### Chrome

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--accent` | `#3fb68b` (unchanged) | brand: primary buttons, active tab, hero seat | dark text #062016 on it: 6.75 |
| `--link` | `#5aa6e6` | `button.link` (was `--call` #3e8ed0, 4.03 on cell) | 6.29 on panel, 5.41 on cell |
| `--border-input` | `#607084` | input / select / textarea borders | 3.25 on panel, 3.66 on bg |
| `--focus` | `#ffffff` | global `:focus-visible` ring, 2px, offset 2px (grid cells offset 0) | 16.4 on panel |

### Deprecated aliases
- `--raise` and `--call` are gone (B-73).

## Part 2: design system (B-73, binding since UX-2)

- **Navigation (UX-3):** five sections in the header, a bottom bar up to 900px; the views of a section are tabs under the
  header. A view has one name everywhere (`SECTIONS` in `places.ts`); text that points to it says "Tra cứu → Lời giải".
  Model assumptions sit in a closed `<details className="panel">`.
- **Hand grid:** every 13×13 grid is `HandGrid` (`src/components/HandGrid.tsx`); a view only describes its 169 cells.
  - Keyboard: one tab stop; arrows, Home / End (row ends), Ctrl+Home / Ctrl+End; Enter / Space selects or paints; Shift +
    arrows paints along. Moves are `gridMove` in `src/lib/gridNav.ts`.
  - Text is sized in `cqw` (the grid's own width), so it stays as large as the cell allows on phones and in comparisons.
  - From 1100px `.grid-split` puts the legend and the detail (`.grid-side`) beside the grid.
- **Legend:** `ActionLegend` under or beside every grid, in the order of the actions.
- **Nash ramp:** `CHART_BINS`, one lacquer → eggshell ramp that gets lighter at every step. Text is dark (`ink`) from the
  fourth bin. Both rules are tested (`tests/ux2.test.ts`).
- **Grades:** `GradeBadge`: Chuẩn, Ổn, Hơi lệch, Sai, Sai nặng (Best … Blunder; the ids in the database are unchanged).
  The badge is the brand chip breaking a little more with every grade, so it reads without colour.
- **Type:** `--fs-xs` 12, `--fs-sm` 13, `--fs-md` 15, `--fs-lg` 18, `--fs-xl` 22, `--fs-2xl` 28. The brand wordmark and
  the playing cards keep their own sizes.
- **Space:** `--sp-1` … `--sp-6` = 4 / 8 / 12 / 16 / 24 / 32. New rules use them; old paddings move when touched.
- **Radius:** `--r-cell` 3, `--r-control` 6, `--r-panel` 10, `--r-pill`.
- **Touch:** `--tap` 40px for every control under `(pointer: coarse)`, except links inside text, term buttons and grid cells.
- **Drill settings on a phone:** wrapped in `Setup` (`Setup.tsx`): one line while a hand is shown, open when something in there needs the player.
- **Wide tables:** `.scroll-x` fades at the right edge until scrolled to its end (browsers without scroll timelines: no fade).
- **Not done:** one diverging scale for the diff grids is still the green / red pair (`display.ts` UP / DOWN); the shared
  parts `SegmentedControl`, `StatTable`, `SeatTile`, `Drawer`, `StatusLine` are not extracted.

## Brand images and emails (B-75)

- `public/og.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`: rendered by `node scripts/brand-images.cjs` from
  the favicon and the tokens. Run it again after a brand change.
- `supabase/templates/*.html`: login emails. Supabase does not read them from the repo: they are pasted into the dashboard
  (Authentication → Emails). The subject is in the first line of each file.
