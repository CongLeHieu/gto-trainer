# P4-2 ux-critic: postflop lab with flop solving

Build: `dist/` as provided, port 4175, Chromium at 1280x800 and 390x844 (emulated phone).
Covered: full "Mẫu flop" solve on desktop (39.6 s solver time, 50 iterations, 0.47% pot); narrow ranges on two-tone, monotone and paired flops; both pickers, "Đổi lá turn", stop, stale solution, form errors.
Not covered: a real phone, a real screen reader, the full flop sample to completion at 390 px (started and stopped only), the "not converged" warning.

No blocker. No console errors, and no horizontal page scroll at 1280 or 390. Line numbers refer to `src/components/PostflopLab.tsx` (TSX) and `src/components/postflopLab.css` (CSS).

## Medium

### D-1 A finished solve lands below the fold, with no completion signal
At both sizes, solving from the bottom of the form leaves the result panel's top exactly at the viewport edge (800/800 and 844/844). After ~40 s the status text just disappears; the only visible change is "Giải" becoming active. No live region announces completion.
Fix: when a solve succeeds, keep a persistent `role="status"` by the button: `Đã giải xong: 50 vòng, 39.6 s. Xem kết quả` (link to the result). Scroll to the result only if the user has not moved or edited the form meanwhile.

### D-2 Keyboard focus is lost on "Giải" and again on "Dừng" (TSX 230-234)
Measured: `document.activeElement` is BODY after Enter on "Giải" (it becomes `disabled`) and after Enter on "Dừng" (it unmounts). On a long flop solve, a keyboard user must find "Dừng" again.
Fix: use one button that stays mounted and switches "Giải" / "Dừng", or use `aria-disabled` plus a guard in `solve()`, and return focus to "Giải" on stop.

### D-3 Unavailable equivalent cards look more available than the others (CSS 26) — `ux/stale-picker-390.png`
After a stopped re-solve, disabled normal cards have opacity .5 but disabled dashed cards .7, because `.pfl-same` overrides `button:disabled`. The whole dashed suit looks clickable and is dead.
Fix: `.pfl-river.pfl-same:not(:disabled) { opacity: .7; }`. Better, see D-5.

### D-4 Tapping 2♥ opens 2♣ with no explanation at the destination (TSX ~385-395)
The board and breadcrumb say "Turn 2♣"; nothing there mentions 2♥. The picker has a hint, but the result still looks like a mis-tap, especially on touch, where `title` is unavailable.
Fix: remember the card tapped and show under the board: `Bạn chọn 2♥: cùng chiến lược với 2♣ (đổi chất cơ và tép cho nhau), đang xem 2♣.`

## Low

### D-5 Dashed cards read as disabled (CSS 26) — `ux/turn-picker-1280.png`
Fading the card face to 70% is the usual "disabled" cue, but these cards work. On a monotone flop 26 of 49 cards are faded.
Fix: remove the opacity; keep the dashed border at 2px and add a small `= 2♣` caption, or offer "Ẩn lá trùng".

### D-6 Long-solve progress has no scale (TSX 233, 239-243) — `ux/solving-1280.png`
"8 vòng" has no total, elapsed time or current exploitability. The estimate was good (42 s against 39.6 s) but is static.
Fix: `Đang giải… 18 vòng · 13 s / khoảng 42 s`, plus a thin progress bar capped below 100%. Keep the ticking text out of the live region: the current `role="status"` can announce every update.

### D-7 Checkbox rows break on phone (CSS 16) — `ux/form-390.png`
At 390 px `src/styles.css:177` overrides `.pfl-check`, so the computed display is `inline-block`, not `flex`: donk text wraps under its box, and boxes are 13x13. The label is tappable (39 and 58 px high).
Fix: `.pfl-lab .pfl-check { display: flex; align-items: flex-start; min-height: 44px; }` and `.pfl-check input { flex: none; width: 20px; height: 20px; }`.

### D-8 Donk label is hard to parse (TSX 226-228)
"ở street đầu tiên coi là IP" does not say who is treated as what.
Fix: label `Cho OOP donk bet`; helper text `Donk = OOP bet trước vào người bet / raise cuối ở street trước. Ở street đầu tiên, IP được coi là người đó. Tắt: OOP luôn check trong các trường hợp này.`

### D-9 Per-street size fields lack grouping (TSX 210-222)
The first row does not say which street it covers; the second does. Raise size has no later field, and nothing says it is shared. The "như trên" placeholder is good, but the flop sample fills all three fields, so it is not seen there.
Fix: two `<fieldset>`s with legends `Flop` and `Turn, river (để trống = như flop)`, following the board length; label the shared field `Size raise, mọi street`.

### D-10 Samples are buried in a long paragraph (TSX 188-199) — `ux/form-390.png`
The quickest way to start is three 19 px high links after 11 lines of text on phone. Nothing marks the loaded sample.
Fix: a row of 40 px buttons above the form (`Mẫu flop · ~40 s`, `Mẫu turn`, `Mẫu river`) with the story in `<details>`.

### D-11 Small navigation targets on phone (CSS 18)
"Đổi lá turn / river" are 19 px high and breadcrumbs 31 px; the project target is 40 px. These are the main controls for comparing cards.
Fix: at max-width 560px, `.pfl-board button.link, .pfl-path button.link { min-height: 40px; }`.

### D-12 Picker is slightly clipped at 700-709 px (CSS 23)
The 13-column grid needs 644 px; its container is 634 px at 700 px wide and 639 px at 705 px. The page does not scroll, so the overflow eats into the panel padding. It fits at 715 px.
Fix: `repeat(13, minmax(0, 44px))` or move the breakpoint to 720px.

### D-13 "← Về Nước Chuẩn" uses the browser's default link blue (CSS 20)
Computed `rgb(158, 158, 255)`, off the lacquer palette. Fix: `.pfl-back a { color: var(--link); }`.

## Working well
- Heading focus lands on the new node after each step, at both sizes.
- The rank x suit picker keeps its layout, and gold marks viewed cards, including the equivalent one.
- Equivalent cards appear only where expected: 13 on two-tone, 26 on monotone, 12 on paired. The rainbow case was not opened in the picker.
- Accessible names include `(giống 2♣)`; errors say what to enter; labels switch to "River" for a 4-card board.
- Fold has a hatch pattern, so action colours do not rely on hue alone.

## Top 5 design improvements
1. Announce completion and link to the result (D-1).
2. Keep focus through solve and stop (D-2).
3. Make equivalent cards look usable, and explain the 2♥ to 2♣ switch (D-3, D-4, D-5).
4. Show elapsed time against the estimate (D-6).
5. Group sizes by street and turn samples into buttons (D-9, D-10).
