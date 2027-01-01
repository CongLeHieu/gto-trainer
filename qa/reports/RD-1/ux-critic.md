# RD-1 ux-critic: look "men lam", step 1

Checked on the production build (localhost:4175), headless Chromium, 320 / 360 / 390 / 960 / 1024 / 1280 px. Seen: all views, glossary,
settings, term popover, sign-in popover and signed-in header (separate build with a fake Supabase URL), session report, Đấu bot
with review, unnamed opponent with answer, Giải tay đôi, Chơi cả giải after a hand, Gặp shove và call, Nash chart (call side), HU and
multiway grids, chipEV vs ICM diff, preflop ICM, flop explorer facing a bet and range view, ICM + bubble factor matrix, Range painting
and import, Equity result, Soi hand result, timed drill, lab page, og image, email templates (source).
Contrast is computed from rendered colours with opacity included (WCAG 2). Layout redesign is out of scope.

Not checked: ICM vs FGS and bounty compare grids, Safari / Firefox, real email clients, custom-drill form filled in.

Result: 0 critical, 4 major, 13 minor. No dark fill, white outline or old name left where a user sees it. All enabled body text
passes 4.5:1 except D-5, D-6 and D-7.

## Major

**D-1 Numbers no longer line up: Be Vietnam Pro has no tabular figures.** All tables, timers, stacks; every width.
`font-variant-numeric: tabular-nums` does nothing in this font: ten "1" = 385 px, ten "7" = 603, ten "4" = 710 (at 100px), the same with
and without the property. At 13px ".111" is 18.7 px and ".444" is 31.4 px, so decimal points in EV, %, stack and bubble factor columns
drift by up to 12 px, and the countdown in the timed drill changes width as it runs.
Fix: a self-hosted figure font with tabular digits, limited by unicode-range, first in the body stack:
`@font-face { font-family: 'Inlay Num'; src: url(...) format('woff2'); unicode-range: U+30-39, U+2B, U+2212, U+2248, U+2264-2265; }`
for weights 400 and 600, then `font-family: 'Inlay Num', 'Be Vietnam Pro', ...`. Choose a font whose digits are tabular by default, or
that keeps its `tnum` feature. Test: width of "1111" = width of "4444" in a `.numc` cell.

**D-2 The review bar says "right move" on a wrong one.** Đấu bot, Giải tay đôi, Chơi cả giải, "Xem lại ván"; all widths.
`.pb-step.pb-hero` has the `--accent` border (playBot.css), and accent is now the same blue as `--good`. A Hơi lệch decision gets the blue
bar that means Chuẩn/Ổn in the drills, where Hơi lệch is brown. Under the old look accent was neutral.
Only mistake / blunder get `pb-bad` (RunTable.tsx:125, PlayTable.tsx:218).
Fix: neutral default `.pb-step.pb-hero { border-left-color: var(--border-input) }`, and take the colour from the grade as `.dr-feedback`
does: best/correct `--good`, inaccuracy `--warn`, mistake/blunder `--bad`. Ungraded stays neutral.

**D-3 Decision buttons have no hover state.** Every drill and table, 1280 (mouse).
`.dr-actions button:is(...)` sets the border to `--text`; `button:hover` sets the same colour. Screenshots before and during hover are
identical. `button.primary:hover` only turns its border navy (1.66:1 against the blue), also hard to see.
Fix (styles.css, button block): `button:hover:not(:disabled) { border-color: var(--text); background: var(--cell); }`,
`button.active:hover:not(:disabled) { background: var(--tint); }`, `button.primary:hover:not(:disabled) { background: #1A3170; border-color: #1A3170; }`.
Keep the nav and `.link` / `.term` backgrounds at none. All decision buttons get the same hover, so nothing points at an answer.

**D-4 Diff grid: "no change" is darker than a small change, and has no legend.** Lời giải, So sánh chipEV / ICM; all widths.
Unchanged cells use the fold fill #CFD7E1; a +1 or -2 cell is a paler blue / pink (alpha .25 on white). The eye reads the pale cells as
empty and the grey ones as filled. The same grey means "Fold" in the two grids beside it, so AA looks like a fold.
Fix: StudyTab.tsx:405, unchanged = `var(--cell)`, scale from 0.35 instead of 0.25; add to the legend at StudyTab.tsx:303
`{ label: 'không đổi', color: 'var(--cell)' }`.

## Minor

**D-5 Folded seats: text too pale.** Drill tables, all widths. `.dr-seat.dr-fold { opacity: .78 }` on muted 12px text = 3.50:1
("fold", "đặt"). Folded and waiting seats ("chờ") differ only by this opacity.
Fix: no opacity; `.dr-seat.dr-fold { background: transparent; color: var(--muted); }` (muted on panel passes AA).

**D-6 Diamond blue on cards 4.48:1**, and it is 12-13px in mini cards (Soi hand, run log). Fix: `.card.s1 { color: #1A62D6 }`.

**D-7 A 0% action looks disabled but can be clicked.** Sau flop, lab. `.pfl-zero { opacity: .55 }` puts the label at about 3.7:1 and looks the
same as `button:disabled` (.5). Fix: opacity 1, `color: var(--muted); border-color: var(--border)`.

**D-8 "≈" reads as a small "=" or a smudge.** Legends and summaries ("≈ hoà EV", "≈ +0.51bb"), 12-13px. The glyph in Be Vietnam Pro is
very small. It marks approximations, so it has to be legible. Fix: include U+2248 in the D-1 figure font (then ≥ ≤ + − match too).

**D-9 Tabs under the header no longer fit at 390.** Tra cứu: 370 px in 358, "ICM" is cut to "IC"; Luyện tập: 361 in 358. With
system-ui the strip fits. Nothing shows that it scrolls. Also 360 (370 in 328) and 320 (370 in 288).
Fix: `.section-nav button { padding-inline: 2px }` up to 400px (measured: 358, fits at 390), and the `.scroll-x` edge fade for narrower screens.

**D-10 Chơi cả giải scrolls sideways at 320** (page 325 px; 320 with system-ui): the "Bắt đầu từ" select is wider than its panel.
Fix: `.tr-run-config label { min-width: 0; max-width: 100%; }` (tried: 320).

**D-11 Selects cut the value that matters.** Đấu bot "Bàn đấu": "BTN – BB, 40..." at 960, "BTN – BB, 4" at 320; also cut at 360.
"Hero: Theo thiết lập (ghế 1" in Lời giải and "Stack ngoài bàn" in ICM at 390.
Fix: `.pb-config > .field { flex: 1 1 9.5em }` with wrap at every width; at 560px and below, give the long selects a line of their own.
Shorter labels help: "Ghế 1 (BTN), theo thiết lập".

**D-12 Header settings chip cut at 960 and 1024** ("GGPoker · 8-max · Freez..."): needs 303 px, has 203 / 267. Signed in at 960 it has 171.
Fix: below 1100px show the two facts that matter ("8-max · Freezeout"); keep the full text in `title`.

**D-13 Empty cells melt into the page in Range.** `--cell` on `--bg` is 1.05:1 and the grid sits outside a panel, so a new range is
bare letters; "Ngoài range" looks the same. Fix: put the grid in a `.panel` (1.17:1) and give empty cells
`box-shadow: inset 0 0 0 1px var(--border)` in `.grid.paintable`.

**D-14 One meaning, two colours, and swatches that do not match.** "Hand is in the range" is orange in Range and Equity (the raise colour,
also for a loaded shove range) and blue in Sau flop, "BB còn những tay nào". Fills are also drawn at opacity .85 (`.cell .fill`) and .9
(`.pfl-mix`) while the swatches are at full strength; on white this washes the colour out.
Fix: use the `UP` blue for range membership in Range / Equity and their legend; set both opacities to 1 (dark text passes on all fills).

**D-15 "đổi hành động chính" ring is weak**: `--warn` on the brown fill 2.23:1, on the blue fill 1.82:1. Fix: `.st-changed` ring
`inset 0 0 0 2px var(--text)`, same on the swatch.

**D-16 Chosen answer and keyboard focus look alike.** After a right answer both the chosen button (`--good`) and "Tiếp" (`--focus`) have a 2px
ring at 2px offset; the two blues differ by 1.66:1. Wrong (#B5482A) and Hơi lệch (#7A5200) rings differ by 1.29:1.
Fix: mark the chosen button with a fill as well (`background: var(--tint)` when right, `var(--cell)` otherwise) and the words "bạn chọn"
beside the existing "✓ tốt nhất".

**D-17 Small leftovers.**
- Red "×" (ICM seats, Equity) sits on a blue underline: `button.link.danger, .drawer-close { text-decoration: none }`, glyph at `--fs-lg`.
- Sign-in popover and toast have no shadow and the same white as the panel under them (edge 1.49:1); the term popover has one.
  Give `.hdr-popover, .hdr-toast` the same `0 4px 16px rgba(20,33,63,.2)`.
- Hero seat that has called or shoved (Gặp shove và call): the action border replaces the blue one inside the blue ring, giving a two-tone
  frame. Move the `.dr-hero` border rule after the action rules.

## Checked and fine
Nash ramp, its numbers and its legend ("màu càng đậm"); tie corners on light and dark cells; selected cell ring on all fills; chipEV/ICM corner flag;
bubble factor matrix; card backs; empty board slots; drawer backdrops; focus on fields; badges readable by shape; email templates;
title, manifest, theme colour, og image: all "Inlay". Unused hands in the flop explorer differ from fold by hatching and by text colour.

## Top 5 design improvements
1. Figure font with tabular digits and a clear "≈" (D-1, D-8).
2. Review bar coloured by grade, neutral by default (D-2).
3. Hover state for all buttons (D-3).
4. Diff grid: unchanged cells palest, with a legend entry (D-4).
5. Phone fit after the font change: tabs at 390, run settings at 320, cut selects (D-9, D-10, D-11).
