# UX critic — QA round B-44b (Preflop Study: chipEV / ICM model + comparison)

Commit 875aaaa, branch `claude/project-thread-plq5ll`. Built with `npm run build`, served with `vite preview --port 4175` (stopped afterwards).
Viewports: 1280x800 desktop, 375x812 mobile (touch). Scenarios: default settings (GG · 8-max · PKO, mid), Bubble (set in Thiết lập giải → Lưu), ICM on BTN RFI 25bb, BB vs BTN open 25bb, off-grid stack 33bb via "Stack khác", keyboard-only on the radio row.
Screenshots: `qa/reports/B-44b/ux/`.

What works: the radio row sits with the other spot controls and is a real native radio group (arrow keys move between options, the focus ring is visible: `desk-07-radio-focus.png`). The ICM solve takes about 3 s and shows a status line and a Huỷ button. The title ends in "— ICM". Moved cells say "(đổi so với chipEV)" in their aria-label, so screen readers do not depend on colour. The Bubble notice now points to the model row and goes away once ICM is on. The page does not scroll sideways at 375px. No console errors.

## Findings

### U-1 — Critical — The "moved ≥ 20%" ring never shows on the grid
Screenshots: `desk-06-moved-cell-closeup.png` (Q5s is moved, no ring), `desk-10-bubble-icm-vsraise.png` (59 moved cells, none visible), `desk-04-icm-hover-moved.png`.
`src/components/preflop.css:46` draws the ring as `box-shadow: inset … var(--warn)` on `.pf-cell`. The cell's child `.pf-bars` (`preflop.css:21`, `position:absolute; inset:0`) covers the whole cell, and the bar widths always add up to 100%. An inset box-shadow is painted under the children, so the bars hide it. The legend says "Đổi ≥ 20% so với chipEV" and the comparison line says "(viền trên bảng)", but the grid shows no marker at all. The headline visual of this change is missing for sighted users.
Second problem: even drawn on top, `--warn` (#e0b040) is almost the same colour as `--act-raise` (#E69F00). The ring would disappear on raise cells, and the legend swatch looks like the Raise swatch.
Fix: draw the marker in a pseudo-element above the bars. Use a shape that does not depend on colour (a corner flag), in eggshell with a dark edge so it stands out on all four action colours:
```css
/* replaces preflop.css:46-47 */
.pf-cell.pf-moved::after { content: ''; position: absolute; top: 0; right: 0; z-index: 1; pointer-events: none;
  border-style: solid; border-width: 0 10px 10px 0; border-color: transparent var(--brand) transparent transparent;
  filter: drop-shadow(0 0 1px #000) drop-shadow(0 0 1px #000); }
.pf-moved-swatch { position: relative; background: var(--cell); overflow: hidden; }
.pf-moved-swatch::after { content: ''; position: absolute; top: 0; right: 0; border-style: solid;
  border-width: 0 8px 8px 0; border-color: transparent var(--brand) transparent transparent; }
```
If a full ring is preferred, use `.pf-cell.pf-moved::after { inset: 0; box-shadow: inset 0 0 0 1px #000, inset 0 0 0 3px var(--brand); }`. That avoids the yellow, but it is harder to tell apart from the white hover/focus outline (`.cell.hl`), so the corner flag is better. Change the copy "(viền trên bảng)" to "(góc đánh dấu trên bảng)" (`src/lib/preflopStudy.ts:583`). Add a smoke check that a moved cell's `::after` has a non-`none` `content`.

### U-2 — High — The Study tab intro still says preflop is chipEV only
Screenshots: `desk-01-default.png`, `m375-01-default.png` (top banner).
`src/components/TabIntro.tsx:9`: "Push/fold ≤ 20bb có ICM và bounty; Preflop 15–60bb chỉ chipEV." This is now wrong, and it is the first thing a new player reads on this tab.
Fix: "Push/fold ≤ 20bb có ICM và bounty; Preflop 15–60bb có chipEV và ICM (so sánh, chưa tính bounty)."

### U-3 — High — The detail table's "chipEV" column is ambiguous, and the ICM EV unit is unclear
Screenshots: `desk-04-icm-hover-moved.png`, `desk-10-bubble-icm-vsraise.png`.
`PreflopStudy.tsx:434`: the headers read "Tần suất | chipEV | EV ICM (so với fold)". The chipEV column holds frequencies, but it sits right before an EV column, so players read it as "chipEV EV". The ICM EV is shown as "+0.32bb", while the footer calls it "bb tương đương (ICM)".
Fix: headers "Tần suất ICM | Tần suất chipEV | EV ICM (bb tương đương, so với fold)". In the chipEV model, keep "Tần suất | EV (so với fold)". In `<th>`, put the parenthetical on a second line (`<br/><span className="muted small">…</span>`) so it wraps neatly on mobile (see U-4).

### U-4 — High (mobile) — The detail table scrolls sideways at 375px and cuts off "★ tốt nhất"
Screenshot: `m375-03-icm-results.png` (scroll-x: scrollWidth 338 > clientWidth 309; "★ tốt n" is clipped).
The new chipEV column pushes the table past the B-44a fix (`preflop.css:36-40`). The best-action marker is the most important cell and it ends up off screen.
Fix (≤480px): show the star without the words.
```tsx
<td className="pf-best">{r.best[h] === i ? <><span aria-hidden="true">★</span><span className="pf-best-text"> tốt nhất{away ? ' (giả định)' : ''}</span></> : ''}</td>
```
```css
@media (max-width: 480px) { .pf-best-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); } }
```
Also shorten the first header to "Q5s · 4 combo" so it does not wrap onto two lines.

### U-5 — Medium — The disabled-ICM reason is not tied to the control, not actionable, and the disabled state is hard to see
Screenshot: `m375-04-offgrid-icm-disabled.png`.
`PreflopStudy.tsx:228-230`:
- The reason is a sibling `<span>` and a `title` on the label. The radio has no `aria-describedby`, so a screen reader that lands on the radio hears "ICM (so sánh với chipEV), dimmed" with no reason. The `title` tooltip duplicates the visible text and does nothing on touch screens.
- The label text keeps full contrast. Only the small native circle looks disabled.
- The copy "ICM chỉ có ở các thiết lập và mức stack có dữ liệu tính sẵn (các nút stack nhanh)" mentions "thiết lập", but the cause is only the stack (settings reasons have their own message). It also does not say what to do.
Fix:
```tsx
<input type="radio" … disabled={off !== null} aria-describedby={off ? 'pfs-model-off' : icmShown ? 'pfs-model-note' : undefined} />
{off && <span id="pfs-model-off" className="muted small pf-model-off">{off}</span>}
```
Drop `title` from the label. CSS: `.pf-model label:has(input:disabled) { color: var(--muted); cursor: not-allowed; }`.
Copy in `icmOffReason` (`PreflopStudy.tsx:39`): "ICM chỉ có ở các mức stack tính sẵn — chọn 15, 20, 25, 30, 40, 50 hoặc 60bb (đang hiển thị chipEV)." The "(đang hiển thị chipEV)" part also covers U-11.

### U-6 — Medium — The comparison line is hard to scan: unitless deltas, a different order from the summary
Screenshots: `desk-04-icm-hover-moved.png`, `desk-10-bubble-icm-vsraise.png`.
`preflopStudy.ts:578-585` produces "So với chipEV: Fold 32.1% (chipEV 34.2%, −2.0) · Call 61.2% (chipEV 47.3%, +13.9) · …". Three problems:
- "−2.0" and "+13.9" have no unit. They read as either % or bb, and they are percentage points.
- The line lists Fold first, while the summary line just above lists Call/Raise first.
- Each item holds three numbers, which is too dense on mobile (four lines at 375px).
Fix: use direction arrows, the same order as the summary, and the unit once:
"chipEV → ICM: Call 47.3% → 61.2% (+13.9 điểm %) · 3-bet 0.3% → 6.7% · All-in 18.3% → 0% · Fold 34.2% → 32.1% · 59 loại tay đổi ≥ 20% (đánh dấu ◥ trên bảng)". Show the "(± điểm %)" delta only when |d| ≥ 5, so small changes stay quiet. Optionally bold the action with the largest |d|.

### U-7 — Medium — The ICM answer does not say which ICM situation it uses
Screenshots: `desk-09-bubble-icm.png`, `desk-03-icm-result.png`.
The title says "… — 25bb — ICM", and the settings line shows table/ante/open but not the stage or players left. The same title appears for mid and for Bubble, with different answers. A player cannot tell which payout context they are looking at.
Fix: add the stage to the ICM note in ModelChoice (`PreflopStudy.tsx:231`) and to the results header, for example "ICM · Bubble · còn 165/1,000 người · stack đều 25bb". Reuse `STAGE_LABELS` and `settings.playersLeft` / `fieldSize`.

### U-8 — Medium — The note under the ICM radio is cryptic
Screenshot: `desk-07-radio-focus.png`.
"Giải trực tiếp trên máy bạn, vài giây; vị trí open sau giữ chipEV" — "vị trí open sau giữ chipEV" is a fragment that tournament players will not parse.
Fix: "Tính trên máy bạn (vài giây). Xấp xỉ: các vị trí open sau người đang xem vẫn theo chipEV — xem “Vì sao xấp xỉ?”." Make "Vì sao xấp xỉ?" a link-button that opens the `<details>` and scrolls to it.
Status line (`PreflopStudy.tsx:170`): "(tính giá trị fold theo ICM)" → "bước 1: giá trị fold theo ICM…", so the step before the iteration counter reads as progress.

### U-9 — Medium (touch) — The model radios are 22px tall on touch screens
Measured: the label boxes are 21.75px high at 375px with `pointer: coarse`. B-44a gave `.pf-nodes` 40px targets (`preflop.css:44`), but `.pf-model` did not get the same rule.
Fix: extend the existing rules:
```css
.pf-model label:has(input:checked) { color: var(--brand); font-weight: 600; }
@media (pointer: coarse) { .pf-nodes label, .pf-model label { min-height: 40px; display: inline-flex; align-items: center; gap: 4px; } }
```
The `:has(input:checked)` rule also makes the chosen model read as chosen, the same way as the node row.

### U-10 — Low — The Bubble notice asks the player to go find the control
Screenshot: `desk-08-bubble-chipev-notice.png`.
"Bubble: đang xem chipEV — chọn Mô hình ICM bên dưới để tính ICM." Two unrelated warnings (stage and PKO) share one yellow paragraph.
Fix: split them into two `<p>`s and turn the stage one into a one-tap action: `Bubble: đang xem chipEV. <button className="link small" onClick={() => store.set({ model: 'icm' })}>Xem theo ICM</button>`. Product question for the PM: at stage ≥ nearBubble, should ICM be the default (the cost is about 3 s)?

### U-11 — Low — Switching to an off-grid stack silently drops the ICM answer
If ICM is selected and the player types 33bb, the results switch to chipEV. Only the radio state and the title word change. Returning to 25bb brings ICM back without notice. The "(đang hiển thị chipEV)" suffix from U-5 is enough to fix this.

### U-12 — Low — Naming differs from the push/fold Study comparison
Push/fold Study offers "So sánh chipEV ↔ ICM" (`StudyTab.tsx:165`) with side-by-side grids plus a diff grid. Preflop offers "ICM (so sánh với chipEV)" with markers on one grid. Two names and two patterns for the same idea.
Fix (copy now): rename the radio "ICM (kèm so sánh chipEV)". Backlog: give both Study views the same comparison language. A diff toggle on the preflop grid could show only moved cells, dimming the rest the way `.st-dim` does.

### U-13 — Low (layout) — The mobile model row wraps awkwardly
Screenshot: `m375-02-icm-controls.png`, `m375-04-offgrid-icm-disabled.png`. "Mô hình:" and chipEV sit on one line, and ICM wraps under the label with a ragged indent.
Fix: replace the `role="radiogroup"` div with `<fieldset className="pf-model"><legend>Mô hình</legend>…</fieldset>`. You get native group semantics, and the visible label and the accessible name become the same element. At ≤400px use `.pf-model label { flex-basis: 100%; }`.

### Note for poker-critic (not a UX finding)
Bubble, 8-max, 25bb, BB vs BTN 2bb open, ICM vs chipEV: Call 61.2% vs 47.3%, 3-bet 6.7% vs 0.3%, All-in 0% vs 18.3%. Total defence 67.9% vs 65.8%, so ICM defends slightly WIDER on the bubble (`desk-10-bubble-icm-vsraise.png`). The jam → call shift is plausible, but a wider total defence under ICM risk premium deserves a sanity check.

## Top 5 design improvements
1. U-1: draw the moved marker above the bars (corner flag in eggshell with a dark edge, not `--warn`). Today the feature's main visual does not render.
2. U-2: fix the stale Study intro "Preflop 15–60bb chỉ chipEV".
3. U-3 + U-4: clear detail headers ("Tần suất ICM / Tần suất chipEV / EV ICM (bb tương đương)") and a star-only best column on mobile, so the table fits 375px.
4. U-6 + U-7: an arrow-style comparison line in percentage points that names the ICM situation (stage, players left).
5. U-5 + U-9 + U-13: the model row as a `<fieldset>`, with the disabled reason linked through `aria-describedby`, a visibly muted disabled label, an actionable reason, and 40px touch targets.

## Screenshots
- `ux/desk-01-default.png`, `ux/m375-01-default.png` — default chipEV, Study intro (U-2)
- `ux/desk-02-icm-solving.png` — ICM solve status
- `ux/desk-03-icm-result.png`, `ux/desk-04-icm-hover-moved.png`, `ux/desk-05-grid-zoom.png`, `ux/desk-06-moved-cell-closeup.png` — ICM answer, no visible ring (U-1, U-3)
- `ux/desk-07-radio-focus.png` — keyboard focus on the radio row
- `ux/desk-08-bubble-chipev-notice.png`, `ux/desk-09-bubble-icm.png`, `ux/desk-10-bubble-icm-vsraise.png` — Bubble stage (U-7, U-10, U-1)
- `ux/m375-02-icm-controls.png`, `ux/m375-03-icm-results.png`, `ux/m375-04-offgrid-icm-disabled.png` — mobile (U-4, U-5, U-9, U-13)
