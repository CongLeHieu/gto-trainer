# P4-0 UX critic: postflop lab (`/?lab=postflop`)

Build served from /home/user/wt-postflop (vite preview :4175). Solve (defaults) ~150 ms, 150 iterations, 0 console errors on lab or main app. No horizontal scroll at 1280 or 375. Main app `/` unaffected (header, 6 tabs, onboarding card render normally at 1280 and 375; `ux-main-desktop.png`, `ux-main-mobile.png`).

Screenshots (qa/reports/P4-0/): `ux-lab-desktop-form.png`, `ux-lab-desktop-solved.png`, `ux-lab-desktop-deep.png`, `ux-lab-mobile-form.png`, `ux-lab-mobile-solved.png`, `ux-lab-mobile-deep.png`, `ux-lab-error.png`, `ux-lab-focus.png`.

## Findings

**D-1 (High) Fold is nearly invisible in the grid.** `--act-fold` #2b3642 is almost the same luminance as `--cell` #2C221C, so at IP-facing-bet nodes, cells that fold look empty or out of range (QJs, JTs, 43s in `ux-lab-mobile-deep.png`). Fold is the most important answer when facing a bet. Fix (PostflopLab.tsx:50): use a lighter fold fill in the lab, e.g. `color-mix(in srgb, var(--act-fold) 60%, #8fa3b8)`, or add a diagonal hatch like `.st-tie` (styles.css:159). Also make out-of-range cells clearly distinct (D-5).

**D-2 (High) Terminal actions are styled as disabled.** Fold 24% and Call 49% are `disabled` (PostflopLab.tsx:202) and render dimmed, as if they were not available, while they are the main strategy. Fix: keep them enabled-looking. Render them as `<span className="pfl-act pfl-term">` with full opacity and a small "kết thúc" suffix, or keep the button with `aria-disabled` and no dimming, plus title "Kết thúc ván (showdown/fold)".

**D-3 (High) No per-hand detail on touch or keyboard.** Per-hand freqs and EV live only in `title` (PostflopLab.tsx:215). Phone users and keyboard users can't read them, and grid cells aren't focusable (the Tab order goes from action buttons straight to the back link). Fix: make cells `<button>` (or `tabIndex=0` + `role="gridcell"`). Clicking or focusing a cell fills a detail panel under the grid: "K9s · Check 100% · EV 5.2 bb", plus combo count. Reuse the Study-tab cell pattern (`.st-cell` with focus-visible).

**D-4 (Med) The mobile grid is unreadable.** Cells are 22 px with 8 px labels (`.cell` clamp(8px,1.6vw,12px), styles.css:97), and mixed cells show slivers. Fix: in `.pfl-grid` on ≤560px, drop the labels for out-of-range cells and keep `font-size: 9px` min. D-3's tap detail panel is the real fix.

**D-5 (Med) Contrast for out-of-range cells.** `.pfl-out { opacity:.35 }` (postflopLab.css:11) leaves labels at about 2.8:1, which fails AA. Fix: `.pfl-grid .cell.pfl-out { opacity:1; background:transparent; color:var(--muted); box-shadow: inset 0 0 0 1px var(--border); }`. That reads as "not in range" without fading, and it stays distinct from fold (D-1).

**D-6 (Med) Bet sizes are hard to tell apart (color-blind and generally).** The bet sizes use shades of the same orange (55–100%, PostflopLab.tsx:53). "Bet 3.96" and "Bet 9" are hard to separate in the grid even with normal vision. Fix: add a pattern per size step (stripes for the small size), or put the size order inside the swatch ("1", "2"). Also show a legend directly above the grid. Today the action buttons act as the legend, which is fine on desktop, but on mobile they wrap to 2 rows.

**D-7 (Med) Action labels and copy.**
- "Bet 3.96 bb" comes from 33% of 12. Players think in % pot. Use "Bet 33% (4 bb)", and the same for raises ("Raise 100% → 30 bb").
- "Bet 3.96 bb 0%" shows an option with 0% frequency at full weight. Dim actions under 1% (`opacity:.6`) or label them "<1%".
- The heading "OOP hành động · pot 12 bb" reads awkwardly. Use "Lượt OOP · pot 12 bb".
- The stats line (PostflopLab.tsx:186) mixes debug info ("150 vòng · 37 ms") with what the user needs. Lead with "EV: OOP 4.14 bb · IP 7.86 bb" and move "150 vòng · 0.08% pot exploitability · 37 ms" to a muted second line.
- The back link says "GTO Trainer" but the brand is "Nước Chuẩn". Use "← Về Nước Chuẩn".

**D-8 (Med) The page lacks the app's identity and navigation.** LabPage.tsx renders no brand or nav, and the only way back is a default-colored link at the very bottom (rgb(158,158,255), off-palette; `a` has no global style). The lab's `<header>` picks up the global `header` flex and lacquer strip by accident. It looks fine, but on desktop the h1 and the long disclaimer sit side by side. Fix: move the back link to the top (`← Nước Chuẩn` in `.pfl-head`), style it `color: var(--link)`, and set `.pfl-head { flex-wrap: wrap }` with the paragraph at `flex-basis:100%`.

**D-9 (Low) Mobile form.**
- The Board input is 95 px wide and cuts off "Ks 8h 5d 2c 7s".
- The labels "Size bet OOP (% pot)" wrap to 3 lines.
- `rows={2}` textareas hide most of the range.

Fix (postflopLab.css:12): in the ≤560px block, add `.pfl-lab .field-row > .field { flex: 1 1 140px }` and give Board `flex-basis:100%`, use `rows={3}`, and shorten the labels to "Bet OOP %", "Bet IP %", "Raise %", "Raise tối đa".

**D-10 (Low) Touch targets.** The breadcrumb links ("Gốc", "OOP Bet 3.96 bb") are 19 px tall, and the back link is 16 px. "Giải" is 54×36. Fix: `.pfl-path button.link { min-height: 40px; padding: 0 8px }`, and make "Giải" wider (`min-width: 120px`, label "Giải spot").

**D-11 (Low) Feedback states.**
- The busy state ("Đang giải… n vòng" plus Dừng) is fine, but solves finish in about 150 ms, so it flashes.
- The error state works (`ux-lab-error.png`, "River cần đúng 5 lá board") but sits inline next to the button. Put `aria-describedby` on the offending field.
- After solving, focus stays on "Giải". Consider moving focus or scrolling to the result heading on mobile, because the result is below the fold.

What works: honest "bản thử" badge and disclaimer; app palette/action colors reused (check/call green, all-in pink); cards match the app; keyboard Tab order through the form is logical with visible focus; breadcrumb tree walk is clear.

## Top 5 design improvements
1. Make fold visible: lighter fold fill or hatch, distinct from out-of-range cells (D-1, D-5).
2. Tap/focus a hand cell to open a detail panel with freqs, EV and combos. This fixes mobile and keyboard access (D-3, D-4).
3. Stop dimming terminal Fold/Call. Show them as full-strength results marked "kết thúc" (D-2).
4. Label sizes as % pot with bb in brackets, dim <1% actions, and use distinguishable bet-size swatches with a legend above the grid (D-6, D-7).
5. Brand the page: top back link "← Nước Chuẩn" in palette color, EV-first stats line, a mobile form that doesn't truncate (D-8, D-9).
