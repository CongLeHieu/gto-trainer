# UX critic — round B-45 (Preflop drill 15–60bb)

Build: http://localhost:4175 (production build, already running; nothing rebuilt). Viewports: 1280x800 desktop, 390x844 phone (touch).
Screenshots: `qa/reports/B-45/ux/` (desk-01…10, phone-01…08). Scripts were kept outside the repo, in /tmp/uxb45.
Smoke facts: no console errors; no horizontal scroll at 390px (scrollWidth 390); after an answer, focus moves to "Tiếp"; Space deals the next hand; the white focus ring shows on the action buttons (desk-09).

Overall: the drill fits the "Nước Chuẩn" lacquer chrome. It reuses the Okabe-Ito action colours and has honest model notes, and it does not look AI-generated. The weak points are hierarchy once a drill is running (the hand sits below the fold), the phone scroll after "Tiếp", and a few places where it breaks consistency with the push/fold drill.

## Findings

### U-1 (High) — On phone, "Tiếp" leaves the new situation above the viewport
Screenshot: `phone-08-after-next-viewport.png`. Measured after tapping Tiếp: `.dr-spot` top = −272px. The seats, summary and prompt ("UTG open…, bạn 3-bet…") are off-screen. Only the cards and buttons are visible, so the user answers without seeing the action. On Start the opposite happens: the actions sit at y≈1260 on an 844px screen and the page does not scroll (`phone-05b`), so tapping "Bắt đầu drill" seems to do nothing.
Cause: `showNext()` sets `cur: null` (PreflopDrill.tsx:112), so the spot unmounts and the page shrinks. `Spot` then only focuses with `preventScroll` (PreflopDrill.tsx:291). The push/fold drill already solves this in DrillRun.tsx:521-531 (a useLayoutEffect with `scrollIntoView({block:'nearest'})` when top < 0, or when bottom > innerHeight on ≤860px).
Fix: copy that effect into `Spot` (keyed on `s`). Also keep the previous spot mounted while the next hand loads, so the layout does not collapse. Change `store.set({ cur: null, … loading: true })` to `store.set({ answer: null, loading: true })` and render the old spot with `aria-busy` / `opacity:.5` until the new one arrives. Note: this means `answer()` must ignore input while `loading`.

### U-2 (High) — Desktop: the decision is below the fold at 1280x800
Screenshot: `desk-05b-spot-viewport.png`. The cards start at y≈778 and the buttons sit at y≈899. Above them are the beginner intro, the description paragraph, the settings line, the PKO warning, "Chia lại", the config summary and the summary line. Together these take about 330px that a running drill does not need.
Fix: after `st.active`, compress the landing into one toolbar row: `[Chia lại] Cấu hình ▸ · 8-max · BB ante · open 2bb · Thiết lập giải`. Hide the description `<p>` (PreflopDrill.tsx:191-194) and move it into the "Cách chấm điểm" disclosure. The PKO note can shrink to one line. Also lay the seats out in one row on desktop (U-9). Target: cards plus buttons fully visible at 1280x800 without scrolling.

### U-3 (Medium) — The beginner intro still describes push/fold on the Preflop view
Screenshots: every `*-02…07`. The text "Mỗi ván là một tình huống giải đấu stack ≤ 20bb: bạn chọn shove, call hoặc fold… Bắt đầu ở Cấp 1" (TabIntro.tsx:8) shows above the preflop drill, which has no levels and no ≤ 20bb limit.
Fix: make the trainer intro depend on the view. Pass `view` into TabIntro, or render the intro inside TrainerTab. Suggested preflop copy: "Mỗi ván là một quyết định preflop ở stack 15–60bb: open, 3-bet, 4-bet, call hoặc fold. Điểm dựa trên **EV mất** so với lời giải preflop (xấp xỉ). Chọn loại tình huống trong Cấu hình rồi bấm Bắt đầu drill."

### U-4 (Medium) — The two side panels are misaligned (right panel 16px lower)
Screenshots: `desk-02`, `desk-05`. The left panel top is at 197px and the right panel top at 213px. `.drill .panel + .panel { margin-top:16px }` (styles.css:193) is meant for stacked panels, but in PreflopDrill both `.panel`s are direct grid children (PreflopDrill.tsx:189/217). The push/fold drill wraps its right column in a `<div>`, so the rule does not fire there.
Fix (either one): wrap the right panel in `<div>` like DrillTab, or add `.two-col > .panel + .panel { margin-top: 0; }`.

### U-5 (Medium) — The chosen answer is marked only by an outline colour, which is lost on the orange Raise button
Screenshot: `desk-10-answered-actions.png`. Here Raise was chosen and graded Inaccuracy. The `--warn` outline (#e0b040) around an `--act-raise` fill (#E69F00) is almost invisible, and the grade is shown only by hue (not color-blind safe). The best action gets a text mark ("✓ tốt nhất"), but the chosen one gets none. styles.css:213-215, PreflopDrill.tsx:316-319.
Fix: add text to the chosen button, e.g. `{ans && i === ans.chosen && i !== ans.best && <span className="dr-you"> · bạn chọn</span>}`. Use a neutral eggshell ring for "chosen" (`outline: 2px solid var(--brand)`) and let the grade pill in the feedback carry the grade colour. Apply the same change to DrillRun.tsx:581 to keep both drills identical.

### U-6 (Medium) — Session table is cramped: the "Tình huống" column wraps into 6–7 lines on phone, and headers wrap on desktop
Screenshots: `phone-06-answered.png` ("LJ vs BTN 3-bet shove — 20bb — chipEV" takes 7 lines), `desk-06` ("Tốt nhất", "EV mất" wrap). PreflopDrill.tsx:222-231.
Fix: split the title into "spot" (`BB vs UTG 4-bet`) and a muted second line `60bb · chipEV`. Add `.pfd-session th { white-space: nowrap }`. At ≤560px reuse the push/fold `dr-worst` card pattern (styles.css:237-242) by adding `dr-worst` to this table's class. Also apply `.dr-summary`'s format (U-10) to the title.

### U-7 (Medium) — The config disclosure uses run-on checkbox rows and the browser's default fieldset look
Screenshots: `desk-03-config-open.png`, `phone-03-config-open.png`. Labels wrap mid-item ("Gặp 3-bet" / "shove"), and a checkbox sits right next to the end of the previous label, so it is unclear which box belongs to which label. The fieldsets keep the default grey groove borders, which do not match the lacquer panels. Each checkbox target is about 13px on touch.
Fix (styles.css, near line 170):
```css
.dr-config fieldset { display:flex; flex-wrap:wrap; gap:4px 14px; border:1px solid var(--border); border-radius:8px; margin:8px 0; padding:6px 10px 8px; }
.dr-config legend { color: var(--muted); padding: 0 4px; }
.dr-config fieldset label { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; min-height:32px; }
@media (pointer: coarse) { .dr-config fieldset label { min-height:40px; } .dr-config input { width:20px; height:20px; } }
```
Optional: render the stack choices as toggle chips (`button[aria-pressed]`) instead of checkboxes. Add "Tất cả / Bỏ hết" link buttons to the "Loại tình huống" fieldset.

### U-8 (Medium) — Loading feedback is a bare line, with nothing shown for the on-demand solve
Screenshot: `desk-04-loading.png`. "Đang chia tay…" (PreflopDrill.tsx:212) looks the same on the shipped grid (instant) and in ICM / off-grid mode, where each hand takes "vài giây". There is no sign of progress and no way to cancel.
Fix: when `draft.model==='icm' || !onGrid`, show "Đang giải tình huống (ICM, vài giây)…" with the existing `.dr-timer`-style indeterminate bar. Keep the action-button row height reserved (`min-height`) so the layout does not jump. Together with U-1, show the old hand dimmed rather than an empty area.

### U-9 (Low) — The seat grid takes two rows on desktop and three on phone
Screenshots: `desk-05` (6 + 2), `phone-06` (3 + 3 + 2, about 210px tall). The grid uses `.dr-table { repeat(auto-fill, minmax(78px,1fr)) }`, and at ≤560px it switches to 3 columns (styles.css:173, 205).
Fix: set the columns to the table size, e.g. `style={{ gridTemplateColumns: \`repeat(${n}, minmax(0,1fr))\` }}` at ≥ 600px. On phone use 4 columns with smaller padding (`padding:4px 2px; font-size:12px`), which gives 2 rows for 8-max. Folded seats could collapse to the position name only.

### U-10 (Low) — Copy: the summary line duplicates the prompt with awkward separators
`BB vs UTG 4-bet 17.5bb — 60bb — chipEV · 8-max` (`desk-05`) mixes "—" and "·" and repeats what the prompt says one line below.
Fix: `BB vs UTG 4-bet · 60bb · chipEV · 8-max` (use one separator and keep the size only in the prompt). In `nodeTitle` (preflopStudy.ts) use " · " instead of " — " for the drill context.

### U-11 (Low) — "All-in 59bb" next to a seat showing 60bb
Screenshot: `desk-05` (BB hero, 60bb, BB ante 1bb). The button shows the amount behind after the ante, while the seat and prompt show the starting stack. Players will read this as a bug.
Fix: label the button as the total like the prompt ("All-in 60bb"), or show the seat as `59bb (+1 ante)`. Whichever you choose, use it in the button, the seat and the feedback table.

### U-12 (Low) — Folded seats fail contrast
`.dr-seat.dr-fold { opacity:.55 }` (styles.css:180) applied to muted 11px text (`.dr-act`) gives about 2.6:1 (estimated #6B6054 on ~#271E19). This fails WCAG AA 4.5:1. It is visible as the barely readable "fold" in `desk-05`. The push/fold drill has the same problem, but here up to 7 seats are folded.
Fix: drop the opacity and set `.dr-seat.dr-fold { background: transparent; border-style: dashed; } .dr-seat.dr-fold .dr-act, .dr-seat.dr-fold span { color: var(--muted); }` (#A89A88 on the panel ≈ 6:1).

### U-13 (Low) — ARIA details
- `<div className="dr-table" aria-label="Bàn">` (PreflopDrill.tsx:301): a generic div with no role ignores `aria-label`. Use `role="group"` or render the seats as `<ul role="list">`.
- `role="status"` covers the whole feedback block, including the table (line 325), so screen readers read every cell on each answer. Put `role="status"` only on the verdict `<p>` and leave the table static.
- The view switch (TrainerTab.tsx:24) uses a `group` of `aria-pressed` buttons, which is fine. Visually it looks like two ordinary buttons. See U-14.

### U-14 (Low) — The view switch and the panel headings are inconsistent with the push/fold drill
- The right panel is called "Phiên này" here and "Phiên luyện tập" in push/fold. "Cách chấm điểm" sits in the left panel in push/fold and in the right panel here. Use the same name ("Phiên luyện tập") and the same place.
- Push/fold always shows "Báo cáo phiên / Phiên mới" (disabled when empty). Preflop shows "Phiên mới" only after the first hand, and it clears the session without confirmation. Show it consistently, and confirm when there are ≥ 10 decisions ("Xoá N quyết định của phiên này?").
- The view switch looks like two loose buttons with the same weight as the tab bar. Make it a segmented control that matches the brand: `.view-switch { display:inline-flex; border:1px solid var(--border); border-radius:8px; padding:2px; } .view-switch button { border:0; } .view-switch button.active { box-shadow: inset 0 -3px 0 var(--lacquer); }`. Add a one-line muted hint under it ("≤ 20bb: shove/fold · 15–60bb: open, 3-bet, 4-bet") so the overlap at 15–20bb makes sense.

### U-15 (Low) — The crackle texture of the primary button runs over short labels
Screenshots: `desk-06`, `desk-10` ("Tiếp (Space)"), `desk-04` ("Chia lại"). The mask leaves only the middle 56% clear (styles.css:67-68). On narrow buttons the crackle lines cross the first and last letters, which looks noisy right where the eye lands after every answer.
Fix: give the masked edge a fixed width, `mask-image: linear-gradient(90deg,#000 0 6px, transparent 14px calc(100% - 14px), #000 calc(100% - 6px))`. Or set `min-width: 9em` on the in-drill "Tiếp".

### U-16 (Info) — The Fold button is neutral and does not use the grid's fold colour
Fold buttons use the default chrome (#2C221C), while Preflop Study grids use `--act-fold` #2b3642. The push/fold drill does the same, so the two drills are consistent. Either keep it on purpose (fold = "do nothing") and say so in DESIGN-TOKENS.md, or add `button.pfd-fold { border-color: var(--act-fold); box-shadow: inset 3px 0 0 var(--act-fold); }` so the four drill buttons map onto the grid legend.

## What works
- Button labels carry sizes ("Raise 2bb", "3-bet 8bb", "All-in 30bb") and keyboard hints (F/C/R/A, Space), and hide the hints on touch. Touch targets are 88x44 on phone.
- The feedback table ("Solver chơi QQ" %, "EV so với fold"), the equity line and the "range rất hẹp" warning are useful and label the approximations honestly.
- Action colours (Okabe-Ito, dark text ≥ 6:1) match Preflop Study. The raise seat colour matches the Raise button.
- Focus goes from the start button to the spot to "Tiếp", and the focus ring is visible.

## Top 5 design improvements
1. **Scroll the spot into view on phone and keep the old hand mounted while the next one loads** (U-1): copy DrillRun.tsx:521-531 into `Spot`.
2. **Compress the landing once a drill is running** so cards and actions fit in 1280x800 (U-2), and lay the seats out in one row on desktop (U-9).
3. **Make the beginner intro depend on the view** (U-3) and align the panel names and placement with push/fold (U-14). Fix the 16px panel offset (U-4).
4. **Add a text marker for the chosen action** and use a neutral "chosen" ring so the grade is not shown by colour only (U-5). Apply the same change to the push/fold drill.
5. **Tidy the config disclosure and the session table**: flex-wrapped nowrap labels with branded fieldsets and 40px touch rows (U-7), and a split title plus card layout for the session table on phone (U-6).
