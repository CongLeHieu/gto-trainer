# UX critic — dogfood 2026-12-10 (production https://gto-trainer-hazel.vercel.app)

Method: headless Chromium (Playwright) against the live site, signed out. Viewports 1440x900, 1280x800, 768x1024, 390x844 (touch emulation for target sizes). Screenshots are in `ux/` with the prefixes `d1440-`, `d1280-`, `t768-`, `m390-` and these suffixes: `01` Trainer landing, `02` drill spot, `03` drill feedback, `04` session report, `05/06` old RFI drill, `07` Thiết lập giải drawer (`07b` = bottom of the drawer), `08` Study push/fold, `09/10` Study Preflop 15–60bb (open / facing open), `11` Ranges, `12/13` Equity (empty / result), `14` Push/Fold multi before Solve, `15` Nash chart, `16` HU, `17` ICM, `21/22` Push/Fold solving / result, `18/19/23` keyboard focus.
No console errors on any tab at any viewport.

Measured facts used below:
- Contrast, using the tokens in `src/styles.css:2-3` and `src/components/display.ts:21`: muted text on panel 5.58:1 (pass). `--raise` #e5484d text on panel 4.20:1, so 13px red text fails AA. Blunder/Mistake chip (red on #222c37) 3.62:1 (fail). Panel border on panel 1.32:1 (fails the 3:1 non-text rule for input borders). White cell label on raise-orange #E69F00 1.91:1, on all-in pink #CC79A7 2.59:1, on call green #009E73 2.90:1, on `--raise` 3.31:1. All of these fail; text-shadow helps a little, but not enough at 7–11px.
- Touch targets at 390px: every nav tab is 36px tall, the drill **Shove 96x36 / Fold 80x36**, the settings button, email and Đăng nhập are 33px, and the drawer close "✕" is icon-sized. All are below the 40px target.
- Mobile header is **298px tall** (35% of an 844px screen) before any content.
- Keyboard: Tab order is logical, the drawer is `aria-modal` with a focus trap, and Esc closes it (good). Study, Preflop and Nash grid cells are `<button>` with an `aria-label` (good), but arrow keys do not move between cells (169 Tab stops). Ranges grid cells are `<div>` with tabIndex -1, so the range editor cannot be used without a mouse. The nav has no `aria-current`/`aria-selected` and no `aria-label`. There is no skip link. The email input has only a placeholder, no label. Buttons use the browser default focus ring (1px auto); only grid cells have a custom 2px white ring.
- After "Bắt đầu drill", focus stays on the button that is now "Chia lại". Pressing Space (the documented "next" key) while that button has focus activates it, so it re-deals.

---

## Findings

### D-1 (High) Action colours mean different things in different tabs
Screens: `d1280-02/03` (Shove button green, the shove range red), `d1280-09/10` (raise orange, all-in pink, call green), `d1280-22` (shove red, call **blue**), `d1280-15` (red = "20+", green = 8.5–12bb), `d1280-11` (RFI raise red).
- Shove/all-in is red in the drill, Study push/fold, Push/Fold and Ranges, but **pink** in Preflop Study.
- Call is **blue** (`--call` #3e8ed0) in Push/Fold and Study, but **green** (#009E73) in Preflop Study. The same blue is also the link colour (`button.link`, `styles.css:18`).
- The green `--accent` is used for the brand, the active tab, primary buttons, the Shove button, and the "Best/Correct" grade. The red `--raise` is used for raise, shove, Mistake/Blunder, the delete "×" and the timer "low" state. So "red" means both "aggressive action" and "you were wrong".
- The Nash chart uses a rainbow ramp (blue → green → yellow → orange → red). Adjacent bins (8.5–12 green, 12.5–16 olive, 16.5–20 orange, 20+ red) cannot be told apart with deuteranopia.

Fix: define one action palette and use it everywhere: `--act-fold #2b3642`, `--act-call #009E73`, `--act-raise #E69F00`, `--act-allin #CC79A7`. These are the Okabe–Ito values already in `display.ts:21`. Then:
- Replace `--raise` in `RangeGrid.tsx:13`, `StudyTab.tsx:468`, `.dr-seat.dr-shove` (`styles.css:~128`) and the Push/Fold grids with `--act-allin` for shove/all-in and `--act-raise` for open/raise.
- Replace `--call` in the Push/Fold call grid with `--act-call`.
- Add separate feedback tokens: `--good #3fb68b`, `--warn #e0b040`, `--bad #f2555a` (lightened for contrast; see D-5), and keep the brand accent off the action buttons.
- Colour the drill buttons by action: Shove = all-in token with dark text, Fold = neutral.
- Nash chart: switch to a sequential single-hue ramp (for example 7 steps of the all-in pink/purple from dark to light, or viridis). The number in each cell already carries the value.

### D-2 (High) The primary action on the landing screen is below the fold
Screens: `d1440-01`, `d1280-01-trainer-landing-full`, `m390-01`. "Bắt đầu drill" sits after about 25 lines of config and explanation: the RNG paragraph, the "Do cấp độ…" paragraph and the grading thresholds. At 1440x900 it is below the fold; on a phone it is about 3 screens down. A new user sees a form, not a trainer.

Fix (in `DrillTab.tsx`):
- Put a short hero at the top of the drill panel: one sentence plus a large primary button "Bắt đầu drill" (min-height 48px), with Độ khó and Tự động next to it.
- Collapse "Cấu hình" by default before the first session. It already collapses after start, and the summary line "Cấu hình: Đầu giải (early), 8-max, 5–15bb, chipEV" is a good collapsed state.
- Move the RNG/timebank paragraph and the grading thresholds into a "Cách chấm điểm" `<details>` or a "?" popover.
- Show the right-hand "Phiên luyện tập" card only after the first decision. At 0 decisions it reads "Accuracy: 100.0/100", which is wrong; use "—" (`DrillStatsLine.tsx:12`).

### D-3 (High) Mobile header uses 35% of the screen; nav wraps even on desktop
Screens: `m390-*` (298px header: 4 rows of tabs, then the settings chip, then email and login), `d1280-*` and `d1440-*` (nav wraps to 2 rows even with plenty of room, because `header nav { flex: 1; flex-wrap: wrap }` shares a row with a wide settings chip and an always-visible email field, `styles.css:9-11`).

Fix:
- Desktop: `header nav { flex: 0 1 auto; flex-wrap: nowrap; }`. Replace the always-open email input with a "Đăng nhập" button that opens a small popover (`Auth.tsx`). Shorten the settings chip to "⚙ GG · 8-max · PKO".
- At ≤640px: make the nav a horizontally scrollable tab strip (`overflow-x:auto; scroll-snap-type:x`) or a fixed bottom tab bar with 5 items. Put the settings and login in a single row with icon buttons. Target header height ≤ 112px.

### D-4 (High) Mobile layout bugs: page-level horizontal scroll in the session report; ICM results hidden off-screen
Screens: `m390-04-session-report` (the page is 541px wide on a 390px screen), `m390-17-icm`.
- Session report: the "N lỗi nặng nhất" table is wrapped in `.scroll-x`, but its grid parent `.two-col` collapses to `grid-template-columns: 1fr` at ≤860px (`styles.css:30`). `1fr` means `minmax(auto, 1fr)`, so the table's min-content width pushes the whole column, and every panel in it, to 557px. Fix: `@media (max-width: 860px) { .two-col { grid-template-columns: minmax(0, 1fr); } }`. Then give `.dr-worst` a stacked card layout below 560px: one row per mistake showing "TT · UTG · 12bb · Blunder −2.62bb" plus a "bạn chọn fold → nên shove" line.
- ICM: at 390px only Ghế / Bạn / Stack / Bounty are visible. `% chip` and **$EV**, the reason the tool exists, are cut off at the right edge with no hint that the table scrolls. Fix: below 560px, render each seat as a card (stack and bounty inputs on one row, `$EV %pool · $EV buy-in` on the next), or pin the Ghế column and add a right-edge fade/shadow on `.scroll-x` to show that it scrolls.

### D-5 (High) Contrast failures
- Mistake/Blunder chips (3.62:1) and other 13px red text such as "−1.28bb" (4.20:1) fail AA. Fix: use a lighter red for text, `#ff6b6b` (about 5.3:1 on #182029), and keep `#e5484d` for fills only.
- Cell labels on orange, pink and green fills (1.9–2.9:1) at 7–11px are hard to read (`d1280-09/10`, `m390-10`). Fix: use dark text (`#0f1419`) on raise/all-in/call fills, or put the label in a dark pill (`.pf-hand { background: #0f1419cc; border-radius: 3px; padding: 0 2px }`). Raise the minimum label size from `clamp(7px, 1.4vw, 11px)` to `clamp(9px, 2.4vw, 12px)` (`styles.css:37,81,96`, `preflop.css:5`).
- Input borders `--border` #2a3542 on panel are 1.32:1, so fields are hard to find (Equity, ICM). Fix: `--border-input: #4a5868` (about 2.4:1; add an inner background tint for 3:1) or lift `--border` to #3a4756.
- Disabled buttons use `opacity:.5` and look like ghost buttons. For example, "Báo cáo phiên" at 0 decisions looks clickable but broken. Fix: hide or explain the button ("Cần ≥1 quyết định").

### D-6 (Medium) Feedback state does not show what the user chose
Screens: `d1280-03`, `m390-03`. After answering, the Shove button stays green (primary) and Fold stays grey, and both are disabled. When the user chose Fold, the screen still highlights Shove. The grade line says "bạn chọn fold", but the visual says the opposite.
Fix (`DrillRun.tsx`): after an answer, mark the chosen button with `aria-pressed="true"` and an outline in the grade colour, and mark the best action with a "✓ tốt nhất" badge. Make "Tiếp (Space)" the primary button and move focus to it. That also fixes the Space-re-deals problem in the keyboard facts above. Show the grade chip at 1.25x size at the top of the feedback block.

### D-7 (Medium) Copy: inconsistent terms, mixed languages and too much jargon
- Tab names mix English and Vietnamese, and one is inaccurate. "Push/Fold 8–9 người" contains HU and a 6-max Nash chart. Suggestion: `Luyện tập · Học · Ranges · Equity · Push/Fold · ICM`, or keep the English poker nouns but make the first two Vietnamese, since they are the entry points.
- The same concept has three wordings:
  - "Facing shove (call / fold)" in Study push/fold.
  - "Gặp open all-in" in Preflop Study.
  - "Call vs shove" in the drill and the Nash chart.

  Pick **"Gặp shove"** and **"Gặp open raise"** everywhere. Use "shove" for the action and "all-in" only for the state.
- The session report alone translates the actions: "bỏ (fold) → tất tay (shove)", "theo (call)" (`SessionReport.tsx:78`). Nowhere else does this. Use `fold → shove` like the rest of the app.
- Button verbs: "Solve" (English) vs "Tính equity" vs "Chia lại" vs "Bắt đầu drill". Use "Giải" or "Tính", consistently: `Tính Nash`, `Tính equity`.
- Exposition density: every tab opens with a 2–4 line paragraph of model caveats, and several end with a 6–8 bullet "Giả định" panel (Push/Fold, Nash chart, ICM, Study, Preflop). The honesty is right (CLAUDE.md), but put it behind one consistent pattern: a "xấp xỉ" badge (already in Preflop, `preflop.css:2`) that opens the assumptions in a `<details>`/popover. Keep at most one sentence visible.
- Jargon to define on first use (tooltip or glossary): "exploitability", "biên range", "node", "FGS", "Malmuth–Harville", "bubble factor", "P(được fold tới)", "cover".
- "Preflop RFI (cash, cũ)" is the second top-level drill mode, but cash is out of scope (CLAUDE.md). Move it to a "Chế độ cũ" link or remove it, so new users do not start there.

### D-8 (Medium) Two "Giai đoạn" settings that disagree
Screens: `d1280-07b` (the drawer says Giai đoạn "Giữa giải (mid)", 500 left) and `d1280-01` (the drill config says "Đầu giải (early)", "còn 1.000/1.000 người"). Study's header follows the drawer: "Giữa giải (mid), 1.000 người (còn 500)". A user who sets the stage in Thiết lập giải will see the drill ignore it.
Fix: the drill's Giai đoạn should default to the global one and show "(khác thiết lập giải)" plus a reset link when overridden. Alternatively, label it clearly "Giai đoạn drill (ngẫu nhiên trong…)".

### D-9 (Medium) Thiết lập giải drawer: Save is not visible and the close target is small
Screens: `d1280-07`, `d1280-07b`, `m390-07`. Lưu / Huỷ / Mặc định sit at the very bottom of a long scroll, so on both desktop and mobile you cannot see how to commit. The "✕" is a tiny blue glyph.
Fix: make the footer sticky (`.drawer-footer { position: sticky; bottom: 0; background: var(--panel); padding: 12px 0; border-top: 1px solid var(--border) }`) and the close button 40x40 with `aria-label="Đóng"`. Group the fields under small headings ("Giải", "Bounty", "Cấu trúc blind", "Trả thưởng", "Bàn hiện tại"). "Tốc độ (ghi chú, chưa dùng trong tính toán)" should not be a visible field until it is used.

### D-10 (Medium) Grids: wasted space on desktop, too small on phone, legend inconsistent
- Desktop: every 13x13 grid is capped at 560px (`styles.css:36`), and the detail ("Rê chuột hoặc chạm vào một ô…") renders **below** it. At 1280px half the panel is empty (`d1280-08/09/15`). Fix: from 1100px up, put the grid and `.st-detail`/`.pf-detail`/`.nc-info` side by side (`grid-template-columns: minmax(0,560px) 1fr`) with a sticky detail.
- Phone: cells are about 24px with 7px labels (`m390-10`, `m390-15`). The Nash chart's 2-line cells are unreadable. Fix: allow the grid to use the full panel width (padding 8px on the panel at ≤480px). Drop the hand label to the first letter pair only for offsuit/suited (or show the label only on tap). Use `gap: 1px`.
- Legend: Study, Preflop and Nash each have their own legend markup and wording. The Push/Fold multi grids (`d1280-22`) have **no legend**, and the drill mini-grid has none either. Fix: one `<ActionLegend actions=[…]/>` component placed above every grid.

### D-11 (Medium) Keyboard and a11y semantics
- Nav: add `aria-label="Mục chính"` and `aria-current="page"` on the active tab (`App.tsx:28`). Sub-mode toggles such as "Drill giải đấu / Preflop RFI", "Push/fold ≤20bb / Preflop" and "Nhiều người / HU / Nash chart" should be `role="tablist"`/`tab` or carry `aria-pressed`.
- Grids: add roving tabindex plus arrow-key navigation (one Tab stop per grid). In Ranges, make cells `<button>` with `aria-label="72o 0%"` and let Enter/Space paint, so the editor works without a mouse.
- Add a global `:focus-visible { outline: 2px solid #fff; outline-offset: 2px }` for buttons, inputs, selects and summary. Add a skip link to `<main>`. Give the email input a visually hidden `<label>`.
- Add `aria-live="polite"` on the Equity result and the Study/ICM status lines. Today the only live region is `.dr-feedback`.

### D-12 (Low) Empty and loading states
Good: Push/Fold shows "Đang giải… / Đang chuẩn bị… / Huỷ" (`d1280-21`), and Study shows a status line.
Gaps:
- Push/Fold multi and HU show a blank area below the controls before Solve (`d1280-14`, `d1280-16`). Add a placeholder grid with "Bấm Tính Nash để xem range", or auto-solve the default (it is cached in about 0.7s).
- Equity has no result area until you press the button, and no "%" visual. Add equity bars next to each player.
- The history empty state "Chưa có quyết định nào." is fine. Add a CTA "Bắt đầu drill".

### D-13 (Low) Identity
The look is close to a GitHub-dark default: system font, #0f1419 background, green accent, Primer-like reds and blues on the card suits (`styles.css:45`: #1a7f37, #1f6feb, #cf222e are GitHub Primer colours). The grading words (Best / Correct / Inaccuracy / Mistake / Blunder) mirror chess.com's game review. Nothing is cloned from a poker tool (GTO Wizard, HRC and ICMIZER look different), but the app has no identity of its own yet: the logo is a "♠" text glyph, there is no wordmark, no tagline and no illustration on the landing screen.

Suggestions for the brand phase:
- A distinct display font for headings and numbers (for example a tabular-figure grotesk such as "Inter Tight" or "Be Vietnam Pro", which has good Vietnamese diacritics).
- A signature colour that is not an action colour (for example a deep teal or indigo brand colour). The action palette stays functional.
- Vietnamese grade names with icons, e.g. "Chuẩn / Ổn / Hơi lệch / Sai / Sai nặng", or keep the English terms but give them a unique badge shape.
- A real logo mark.

---

## What a design system needs (input for the brand phase)

**Tokens** (today there are 9 CSS variables plus about 20 hard-coded hex values across `styles.css`, `preflop.css`, `display.ts` and `StudyTab.tsx:25`):
- Surface: `bg`, `surface-1` (panel), `surface-2` (cell/button), `surface-inset` (input), `overlay`.
- Text: `text`, `text-muted`, `text-on-fill` (dark text for light fills), `link`.
- Border: `border-subtle`, `border-input` (≥3:1), `focus-ring`.
- Action (one meaning only): `act-fold`, `act-call`, `act-raise`, `act-allin`, `act-mixed-hatch`.
- Feedback: `good`, `warn`, `bad` (plus `-text` variants that pass AA), `info`, `approx` (the yellow "xấp xỉ" badge, now #e0b040 hard-coded 8 times).
- Data scale: one sequential ramp (Nash chart, stack bins) and one diverging scale (diff grid, `display.ts:6-9`).
- Type: today the stylesheet uses 10 font sizes (11, 12, 13, 14, 15, 18, 20, 24, 28px plus clamp()). Reduce to a 6-step scale (12/13/15/18/22/28) and 2 weights.
- Space: a 4px base (4/8/12/16/24/32). Today gaps are 1/2/4/6/8/12/16/20px, chosen ad hoc.
- Radius: today 3/6/8/9/10px. Reduce to 3 (cell), 6 (control), 10 (panel), pill.
- Target: `--tap: 40px` under `(pointer: coarse)` for every button, not just ICM (`styles.css:75`).

**Components** (each exists today in 2–4 ad-hoc variants):
- `HandGrid`: today 4 implementations: `.grid/.cell` (RangeGrid), `.st-grid/.st-cell` (Study), `.pf-grid/.pf-cell` (Preflop), `.nc-grid/.nc-cell` (Nash). Build one component with modes (fill bars / solid / value / diff), a shared legend, roving focus and hover/tap detail.
- `ActionLegend`, `ApproxBadge` + `AssumptionsDisclosure` (replacing the 5 different "Giả định" panels), `SegmentedControl` (sub-mode tabs, position pickers, stack quick-picks, hand filters: today plain buttons with `.active`), `Field` (label + control + hint + error), `StatTable` (`.icm-table` is reused for 7 unrelated tables), `GradeChip`, `SeatTile` (the drill table), `PlayingCard`, `Drawer` with a sticky footer, `EmptyState`, `StatusLine` (spinner + progress + Huỷ), `Disclosure`.

**Inconsistencies to resolve:**
- Primary button styles: "Bắt đầu drill" and "Solve" are primary, but "Lưu" uses the same style as the active tab. The active tab and the primary button look identical (`styles.css:16-17`). Give the active tab an underline or tint instead.
- Panel headings vary: `h2` "Drill giải đấu — …" (18px/500), `h3` panel titles (15px bold), and tabs with no heading at all (Equity, ICM, Push/Fold).
- Position chips: drill seats are tiles, Study uses a `<select>`, Push/Fold and Nash use button rows.
- Stack input: slider plus quick-picks (Preflop), slider only (Study/Push/Fold), number inputs (drill), text inputs (ICM).

---

## Top 5 design improvements
1. **One action palette everywhere** (D-1): Okabe–Ito fold/call/raise/all-in tokens; feedback colours separated from action colours; a colour-blind-safe Nash ramp.
2. **Make the drill the obvious first step** (D-2, D-6): a short hero with a big "Bắt đầu drill" button above the fold; config and grading copy collapsed; the chosen action clearly marked after answering; focus on "Tiếp".
3. **Fix mobile** (D-3, D-4, D-10): compact or scrollable header (≤112px), the `minmax(0,1fr)` fix for the report overflow, ICM seat cards so $EV is visible, larger grid labels, and 40px targets on all controls.
4. **Copy pass** (D-7, D-8): one term per concept (shove / Gặp shove / Gặp open raise), Vietnamese verbs on buttons, assumptions behind one "xấp xỉ" disclosure, drill stage tied to Thiết lập giải.
5. **A11y baseline** (D-5, D-11): AA text colours on fills (dark labels), a visible global focus ring, `aria-current` nav, arrow-key grids, keyboard-paintable Ranges, a sticky drawer footer.
