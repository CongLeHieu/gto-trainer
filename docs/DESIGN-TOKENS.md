# Design tokens

Owner: product-manager (spec) and developer (implementation). Source: the ux-critic dogfood report
(`qa/reports/dogfood-2026-12-10/ux-critic.md`, D-1, D-5, D-11).

Look since 2027: **"men lam Bát Tràng"**, chosen by the owner with the name **Inlay**. White porcelain ground, one cobalt
blue, lotus petals as the only ornament (logo, rim of the oval table). The UI is light only. It replaces the dark
lacquer look (UX-1 / B-75), whose values are in the git history.

- Surfaces: `--bg` #EDF1F3, `--panel` #FBFCFC, `--cell` #E6EBF1, `--tint` #DCE5F5 (chosen control, hero seat, intro).
- Text needs ≥ 4.5:1 on every surface (AA), non-text UI ≥ 3:1. `tests/ux1-edge.test.ts` computes both from the CSS.

## Part 1: colours (binding)

### One blue
`--brand` #23408E (= `--accent`, `--link`, `--good`) marks the brand, links, the chosen control, the main button
(`--on-accent` text) and a right move. `--bad-text` #9C3B1B (fills and borders `--bad` #B5482A) is a wrong move and an error,
`--warn` #7A5200 the grade between them. Nothing else in the chrome has a colour. No gradients, shadows or textures on panels
and buttons.

### Action colours: one meaning each, in hand grids, mix bars and their legends only

| Token | Value | Meaning | The same as text |
|---|---|---|---|
| `--act-fold` | `#CFD7E1` | fold | `--muted` |
| `--act-call` | `#009E73` | call and check | `--act-call-ink` #00664A |
| `--act-raise` | `#E69F00` | open raise / 3-bet; smaller bets are mixed with white | `--act-raise-ink` #7A5200 |
| `--act-allin` | `#CC79A7` | shove / all-in | `--act-allin-ink` #8C3568 |

- Call, raise and all-in are the Okabe–Ito colours (colour-blind safe); `PF_COLORS` in `display.ts` holds the same values (tested).
- Text on a fill is `--on-fill` #0f1419, without a pill: ≥ 4.5:1 on every fill.
- **Buttons of a decision carry no action colour and look alike**: a coloured Shove button pointed at an answer before the
  player had thought. The order and the words tell them apart.
- `--range` #5C80D6 fills a hand that is in a range when the grid says nothing about actions (Range, Equity, Sau flop).
- Diff grids: blue = more / better, brown = less / worse (`UP` / `DOWN`), readable under dark text at full strength.

### Type
Body: Be Vietnam Pro 400 / 600 (self-hosted). It has no tabular figures: `Inlay Figures` (`scripts/figures-font.py`) puts its
digits, + and − on one width and comes first in the font stack. Brand name: Phudu 700, caps only, so never for text with "bb" in it.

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
- **Nash ramp:** `CHART_BINS`, one cobalt ramp that gets darker at every step. Text is dark (`ink`) up to the
  fourth bin, then white. Both rules are tested (`tests/ux2.test.ts`).
- **Grades:** `GradeBadge`: Chuẩn, Ổn, Hơi lệch, Sai, Sai nặng (Best … Blunder; the ids in the database are unchanged).
  The badge is the brand chip breaking a little more with every grade, so it reads without colour.
- **Type:** `--fs-xs` 12, `--fs-sm` 13, `--fs-md` 15, `--fs-lg` 18, `--fs-xl` 22, `--fs-2xl` 28. The brand wordmark and
  the playing cards keep their own sizes.
- **Space:** `--sp-1` … `--sp-6` = 4 / 8 / 12 / 16 / 24 / 32. New rules use them; old paddings move when touched.
- **Radius:** `--r-cell` 3, `--r-control` 8, `--r-panel` 12, `--r-pill`.
- **Touch:** `--tap` 40px for every control under `(pointer: coarse)`, except links inside text, term buttons and grid cells.
- **Drill settings on a phone:** wrapped in `Setup` (`Setup.tsx`): one line while a hand is shown, open when something in there needs the player.
- **Oval table** (`SeatOval.tsx`, `oval.ts`, `seatOval.css`; every screen where hands are dealt): the player sits at the
  bottom with the cards on the rim, the others follow clockwise. Each seat: position, dealer button, two card backs while it still holds
  cards (none = folded), the chips left BEHIND; the chips in front are the blinds and bets and are not counted twice. A player who is all-in
  shows "All-in" instead of a stack. The middle shows every chip on the table; once the hand is over it says "Pot đã chia" and the
  seats show the stacks after it. With a board on the table a bet is written at the seat, no chips are drawn. Cards turned up by a player who
  folded are dimmed and marked ("mở bài để học"). Layout by container width, not
  by screen; two or three seats use a flatter plate (`ov-few`). Seats keep the action order in the DOM. `KO` = bounty at a seat.
- **Order around a table:** plate, prompt, buttons, log. Nothing sticks over the plate; on a phone the table scrolls to the top on
  the player's turn (`useTableInSight`).
- **Verdict:** after an answer the grade in large type and one line take the place of the buttons, then "Tiếp", then the numbers.
  `.ov-do` keeps the same room for both, so the page does not move between hands. Hands of several decisions (bot, run with streets) grade
  in the review after the hand instead.
- **Start page of a new visitor** (`Welcome.tsx`, hands in `lib/welcome.ts`): five chosen push/fold hands, no settings, no sign-in; then the drill,
  the bot or "Hôm nay". Shown until played or skipped (`gto.welcome`), never to a browser that has a history or to a signed-in player.
- **Petal bar** (`PetalBar.tsx`): progress of a short set. Blue = right, brown with a crack = wrong, outline = to come.
- **Plate of petals** (`PetalRing.tsx`, top of "Hôm nay"): one petal per hand of the exercise. Blue = good, brown = a little off, brown with a
  crack = wrong, light wash = not graded. One sentence and one button beside it; the plan and the numbers come below.
- **Settings of a running drill** fold into one line at every width (`Setup.tsx`), so the hand is on the first screen.
- **Tra cứu:** the answer comes first. What is rarely changed folds into one line that says what it is set to (`More.tsx`, "Cách tính: …");
  what the answer leaves out (ICM near the money, bounties) is said outside the fold with a way to count it. Solver reports come after the grid.
- **Empty tools** offer something to look at at once: Soi hand scores three sample hands (`lib/sampleHands.ts`), never saved to the plan;
  Bảng push/fold solves by itself on the first visit.
- **Wide tables:** `.scroll-x` fades at the right edge until scrolled to its end (browsers without scroll timelines: no fade).
- **Not done:** the shared parts `SegmentedControl`, `StatTable`, `SeatTile`, `Drawer`, `StatusLine` are not extracted.

## Brand images and emails (B-75)

- `public/og.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`: rendered by `node scripts/brand-images.cjs` from
  the favicon and the tokens. Run it again after a brand change.
- `supabase/templates/*.html`: login emails. Supabase does not read them from the repo: they are pasted into the dashboard
  (Authentication → Emails). The subject is in the first line of each file.
