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
| `--act-call` | `#009E73` | call | Was `--call` (blue #3e8ed0) on the push/fold and Study grids. |
| `--act-raise` | `#E69F00` | open raise / 3-bet (to a size) | Ranges tab and old RFI trainer (RangeGrid default). |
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
- Keep `--raise: #e5484d` and `--call: #3e8ed0` defined until B-73. Code on other branches (feat/P3-1b-preflop-grid)
  may still use them.
- UX-1 removes every use in the files it touches.

## Part 2: design-system target (B-73, not binding yet)

- **Surface:** `bg`, `surface-1` (panel), `surface-2` (cell / button), `surface-inset` (input), `overlay`.
- **Text:** `text`, `text-muted`, `text-on-fill`, `link`.
- **Border:** `border-subtle`, `border-input`, `focus-ring`.
- **Action:** `act-fold`, `act-call`, `act-raise`, `act-allin`, `act-mixed-hatch`.
- **Feedback:** `good`, `warn`, `bad` plus AA `-text` variants, `info`, `approx`. `approx` is the yellow "xấp xỉ"
  badge; #e0b040 is hard-coded 8 times today.
- **Data scales:**
  - A single-hue sequential ramp for the Nash chart and stack bins. Today it is a rainbow, and adjacent bins fail for
    deuteranopia.
  - One diverging scale for the diff grids (`display.ts` UP / DOWN).
- **Type:** a 6-step scale (12 / 13 / 15 / 18 / 22 / 28) and 2 weights. Today there are 10 sizes.
- **Space:** 4px base (4 / 8 / 12 / 16 / 24 / 32).
- **Radius:** 3 (cell), 6 (control), 10 (panel), pill.
- **Target:** `--tap: 40px` under `(pointer: coarse)` for every control.
- **Components:**
  - `HandGrid` replaces the 4 grid implementations: `.grid`, `.st-grid`, `.pf-grid`, `.nc-grid`.
  - Shared parts: `ActionLegend`, `ApproxBadge` + `AssumptionsDisclosure`, `SegmentedControl`, `Field`, `StatTable`,
    `GradeChip`, `SeatTile`, `PlayingCard`, `Drawer` (sticky footer), `EmptyState`, `StatusLine`, `Disclosure`.
