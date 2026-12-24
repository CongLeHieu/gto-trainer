# B-45b UX critic - Trainer → Preflop 15–60bb

Local `dist/`, 1280x800 and 390x844. Screenshots in `ux/`. Ranked; no blocker.

- **D-1 (high) Cấp 4 runs its clock off screen on desktop.** First hand at 1280x800: timer at y=915, actions 941-977; cards cut at the fold. The player can time out without seeing timer or buttons. Hiding the beginner intro (about 88px) is not enough. `PreflopDrill.tsx:319-320` scrolls for `bottom > innerHeight` only at max-width 860px. Fix: also scroll when `s.modes.timebank` is set. `ux/d-cap4-live.png`
- **D-2 (medium) Verdict below the fold on phone after an answer or timeout.** Timeout with AA: actions end at y=820, feedback starts at 828 of 844, so only a red outline shows. The 3-line RNG rule adds about 45px. Fix: on answer, scroll `.dr-feedback` to `block: 'nearest'` at max-width 860px (`PreflopDrill.tsx:322`), and shorten the rule (D-4). `ux/p-timeout.png`
- **D-3 (medium) Timeout feedback contradicts itself when fold is right.** "Inaccuracy · Hết giờ, tự fold. Fold là lựa chọn tốt nhất", then "RNG 35 → lẽ ra Fold" although it did fold; EV loss 0. Nothing says why it is Inaccuracy. Fix (`PreflopDrill.tsx:372-374`): "Hết giờ, tự fold. Fold đúng là tốt nhất với A4o, nhưng hết giờ nên chấm Inaccuracy."; in `drillPreflopLevel.ts:170` use "RNG 35 → Fold" when the rolled action is fold.
- **D-4 (low) RNG rule is too long to read under a 15 s clock**: 2 lines desktop, 3 phone, on every hand. Fix (`drillPreflopLevel.ts:162`): "số thấp = hành động mạnh hơn; tay thuần: bỏ qua"; keep the full text in the config note.
- **D-5 (low) Keyboard focus drops to `<body>`** after "Đóng báo cáo" and after "Xem trong Study". Fix: on close, focus the "Báo cáo phiên" button (`PreflopDrill.tsx:158`); on Study open, focus the result heading.
- **D-6 (low) "Xem trong Study" lands at the page top on phone**: the first screen is only filters, not the grid or the hand. Fix: scroll the result heading into view when opened by link. `ux/p-study.png`
- **D-7 (low) Timer text contrast about 4.0:1** (calculated) over the cream fill; AA needs 4.5. Fix: `.dr-timer-fill { opacity: .3 }` (about 5.3:1), `styles.css`.
- **D-8 (low) RNG bands wrap on phone** ("26–/99"). Fix: `white-space: nowrap` on `.dr-feedback .numc` cells (`td`). `ux/p-rng-col.png`
- **D-9 (low) Small touch targets on phone**: "Tự động" 22px, "Chế độ tốc độ" 22px, level select 35px, "Xem trong Study" is a small text link; the config checkboxes beside them are 40px. Fix: `min-height: 40px` at max-width 560px for `.dr-level-pick select`, `.dr-modes label` and the auto label.
- **D-10 (low) Locked config explains itself twice** ("Cấp 1 tự đặt chế độ…" and "Do cấp độ quyết định…"), below the disabled controls. Fix: keep the second, with its link, and move it to the top of the config. `ux/p-config-cap1.png`

## Top 5 design improvements
1. D-1 timer and actions always in view. 2. D-2 verdict in view on phone. 3. D-3 honest timeout copy. 4. D-4 one-line RNG rule. 5. D-5/D-6 focus and scroll after report and Study.

Not checked: signed-in history, ICM drills, level up/down banner, changed-ICM replay warning, screen reader.
