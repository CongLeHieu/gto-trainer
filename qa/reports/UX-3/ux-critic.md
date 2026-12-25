# UX-3: ux-critic

Build at http://localhost:4175/ (branch `claude/project-thread-q8xcmb`), Chromium, 390x844 and 375x667 touch, 1280x800, plus 320 / 760 / 761 / 768 for navigation.
Scripts: `qa/scripts/ux3-critic-{views,phone,nav,prod-signin}.cjs`. Screenshots: not committed (4 MB); the scripts make them again.

Limits: the local build has no Supabase, so its header shows "Local mode". Header widths with "Đăng nhập" or an email were measured with the same markup injected. The sign-in popover was opened (nothing submitted) on production, which runs the older build. No real phone and no screen reader was used.

Verdict: the five sections are clear and the look holds together. Two layout regressions should be fixed before shipping: the bottom bar covers play buttons (P-1, P-2) and the header overflows on tablets (D-1).

## A. Shell and views in this branch

### D-1 HIGH: the header runs off the page at 761-840px (iPad portrait) and at 320-340px
- Evidence (page overflow in px): 768 wide: 33 with "Local mode", 65 with "Đăng nhập", 74 signed in. 800: 1 / 33 / 42. 820: 0 / 13 / 22. 320: 0 / 29 / 38; 340: 0 / 9 / 18; 350 signed in: 8. "Đăng nhập" is cut off, the settings chip shrinks to "⚙…", and on touch the whole page zooms out (768 lays out at 834). `nav-768.png`, `nav-761.png`, `nav-320.png`.
- Cause: `src/styles.css:72` moved the breakpoint from 900 to 760, and `.main-nav` is now `flex: none`. The smoke test only checks 960 and 390.
- Fix: use the bottom bar up to 900px: change `max-width: 760px` to `900px` on lines 72 and 84. For 320-350: `@media (max-width: 360px) { .hdr-tools { gap: 4px } header h1.brand { font-size: var(--fs-md) } .settings-btn .hdr-short { display: none } }`, then re-measure signed in (38px to recover). Add 320, 768 and 820, signed out and signed in, to `smoke.cjs`.

### D-2 MEDIUM: focus is lost when the button that changed the view disappears
- Evidence: Enter on a start-page entry, or browser Back, leaves focus on `<body>`. The page title is the same in every view and nothing is announced. Choosing a view from the navigation keeps focus on the button, which is right.
- Fix: after a place change, if `document.activeElement === document.body`, call `document.getElementById('main')?.focus({ preventScroll: true })` (effect on `place` in `App.tsx`). Set `document.title` to `${view label} · Nước Chuẩn` there too.

### D-3 MEDIUM: Back does not close the settings drawer or the glossary
- Evidence: with the drawer open, Back changed the view behind it (ICM to the previous entry, Lời giải) and the drawer stayed. With the glossary open on a fresh phone visit, Back left the site. On a phone both cover the whole screen, so Back is the natural way to close them. Unsaved settings can be lost by leaving.
- Fix: push a history entry (same `place`, `overlay: true`) when either opens; close on `popstate`; closing by button calls `history.back()`.

### D-4 MEDIUM: Back does not reliably return to the scroll position
- Evidence: ICM scrolled to 500, go to Hôm nay, Back: scrollY 151. Likely cause: the browser restores before the view has its full height.
- Fix: store `scrollY` in `history.state` when leaving (`places.ts` `go`), restore it after the view has rendered; set `history.scrollRestoration = 'manual'`.

### D-5 MEDIUM: a new visitor is set up for a PKO and gets warnings about it
- Evidence: `defaultSettings()` is the GG preset (`src/lib/tournament.ts:446`): PKO, 1,000 players. On first visit the preflop drill and "Chơi cả giải" show a yellow "chưa tính bounty" warning above the start button, and "Tra cứu" shows a disabled bounty comparison with a PKO note. `preflop-390-full.png`, `run-390-full.png`, `study-390-full.png`.
- Fix: default a new device to a freezeout and keep PKO one choice away in the drawer. This is a product decision (poker-critic / product-manager). Otherwise show the line as muted, not as a warning, until the player has chosen a type.

### D-6 MEDIUM: four of the five "Tra cứu" views have no title, and "Lời giải" and "Nash" overlap
- Evidence: Nash, Range, Equity and ICM have no `h2`; once the intro is dismissed they start with controls. "Lời giải" and "Nash" both solve push/fold with the same stack slider and EV model; the label "Nash" does not tell a beginner what differs. `nash-390-full.png`, `study-390-full.png`.
- Fix: add an `h2` to each: "Bảng Nash push/fold", "Vẽ và lưu range", "Tính equity", "Tính ICM". Order the row Lời giải, Equity, ICM, Range, Nash, so the specialist view is last. In the Nash intro add: "Muốn xem EV từng tay, dùng Lời giải."

### D-7 LOW: the active view's underline changes colour under the pointer
- Evidence: red-brown `rgb(168,68,43)` at rest, grey `rgb(168,154,136)` on hover; after a tap or click it stays grey. `study-1280.png` against `term-390.png`.
- Cause: `button:hover:not(:disabled)` (`styles.css:90`) wins; the main navigation has the exception, the section row does not.
- Fix: `.section-nav button.active, .section-nav button.active:hover { … }`.

### D-8 LOW: tapping the open section does nothing
- Evidence: at the bottom of Lời giải (scrollY 2010), tapping "Tra cứu" leaves scrollY at 2010. The view row scrolls away with the page, so changing view means a long scroll up (Lời giải is 2,854px tall at 390).
- Fix: in `MainNav`, `s === current ? scrollTo({ top: 0 }) : go(entryOf(s))`.

### D-9 LOW: small targets on touch
- Evidence at 390: "?" 32x32; "Tắt chế độ người mới", "Mở bảng thuật ngữ", "Nhập stack từng ghế" 19px high; `summary` lines 19-22px outside the plan page. All are listed in the views script output.
- Fix: in the `pointer: coarse` block, `.hdr-help { min-width: var(--tap); min-height: var(--tap) }`, `summary { padding-block: 9px }`, and `min-height: var(--tap)` on `.intro .link, .tp-start .link, .row > .link`. Check D-1 again: "?" gains 8px in the header.

### D-10 LOW: wording that no longer matches, or is not Vietnamese
| Where | Now | Suggested |
|---|---|---|
| `TournamentSettingsDrawer.tsx:70` | "ICM, solver, study và drill «Bàn của tôi» dùng…" | "ICM, Nash, Lời giải và drill «Bàn của tôi» dùng…" |
| `Glossary.tsx:47`, `:75` | "ở mỗi tab" | "ở mỗi trang" |
| `Auth.tsx` chip | "Local mode" | "Lưu trên máy này" (short form on phones: "Trên máy"; update smoke) |
| `RangesTab` | "lưu range vào database" | "lưu range vào tài khoản" |
| Drill cards | "Phiên luyện tập" / "Phiên này"; "Lịch sử" / "Lịch sử drill preflop" | same words in both drills |

### D-11 LOW: form layout is not the same across views
- Evidence: Đấu bot, Giải tay đôi and the drawer put labels above full-width fields. Push/fold drill, Lời giải, Nash and ICM put labels beside fields of different widths, which gives a ragged column on a phone. `icm-390-full.png`, `pushfold-390-full.png`, `bot-390-full.png`.
- Fix: use the existing `.field` pattern in those four at 560px and below.

### D-12 LOW: the ICM table is cut at the right on a phone with no hint
- Evidence: "$EV (buy-in)" is cut mid-number; bounty columns and "delete seat" are off screen. `icm-390-full.png`.
- Fix: a right-edge fade on `.scroll-x` while it can scroll, and a sticky first column.

### Checked and fine
- No sideways scroll at 390 or 1280 in any of the 12 views; no console or page errors.
- Muted text: 6.81:1 on the background, 6.29:1 on panels, 5.65:1 on cells (AA needs 4.5). The active item is also marked by the shell strip, not by colour alone. The red-brown underline is 3.14:1, just above the 3:1 needed.
- Tab order: skip link, sections, tools, content. Esc returns focus from the drawer to its button.
- The bar hides while a field has focus; drawer and glossary cover it; page ends clear it.
- Sign-in popover on production fits at 390 and 1280, focuses the email field, and Esc returns focus.
- Action colours are the same in drills, bot table and grids, and always carry a text label.

## B. Files other threads are changing

P-1 and P-2 are caused by this branch's bottom bar, so whoever merges second must fix them.

### P-1 HIGH: bot game, the last row of decision buttons is under the bar
- Evidence at 375x667: "All-in 39bb" at y 611-651, bar starts at 610, a tap hits the bar. Đấu bot and Giải tay đôi both. A 390 phone with browser toolbars showing has about this height. `play-bot-1-375.png`.
- Cause: `.pb-do { position: sticky; bottom: 0 }` (`playBot.css:42`), written before the bar existed.
- Fix: define `--bar: calc(56px + env(safe-area-inset-bottom))` on `:root` inside the phone media query (0px elsewhere) and use `bottom: var(--bar, 0px)`.

### P-2 HIGH: push/fold drill, "Tiếp" is under the bar after every answer
- Evidence: 390x844 "Tiếp" at 780-824, bar at 787; 375x667 603-647, bar at 610. It has focus but cannot be seen in full or tapped at its centre, and the verdict is below it. `play-pf-2-390.png`.
- Cause: focus uses `preventScroll`, and `DrillRun.tsx:600` compares with `window.innerHeight`, which now includes the bar. `PreflopDrill.tsx:332` has the same comparison.
- Fix: subtract the bar's height there, and after an answer scroll the verdict into view as `PreflopDrill.tsx:337` does (`scroll-padding-bottom` already allows for the bar).

### P-3 HIGH: "Chơi cả giải", decision and next buttons start off screen
- Evidence at 375x667: Shove / Fold at 762-806, page at scroll 0. At 390 after an answer: "Ván tiếp" at 1090. `play-run-1-375.png`, `play-run-2-390.png`.
- Cause: `TourneyRun.tsx:353` only scrolls when the hand starts above the screen.
- Fix: same rule as the drills, bar included; hide the intro while a run is on.

### P-4 MEDIUM: drill settings stay open above the hand on phones
- Evidence: about 480px of settings sit above the cards at 390 (scrollY 479 at the first hand). Đấu bot already folds them into one line.
- Fix: use the same collapsed line in both drills once a hand is dealt.

### P-5 LOW
- Bot decision buttons are 40px high, drill buttons 44px: use 44px.
- "Bot thắng (0.0bb)" after a preflop fold reads like a bug: "Bạn fold, bot lấy pot 1.5bb".
- "Chơi cả giải" puts its start button at y 1049 on a phone: move "Mô hình EV" and "Tự fold tay rác" into a closed "Tuỳ chọn".
- Soi hand: say how to get the file ("PokerStars / GGPoker: tải lịch sử hand về máy, rồi chọn file .txt ở đây").

## Top 5 design improvements
1. One `--bar` height used by every sticky or scroll rule, so no play button sits under the bar (P-1, P-2, P-3).
2. Bottom bar up to 900px, and a header that fits at 320 (D-1).
3. Back closes the drawer and glossary, and returns to the same scroll position (D-3, D-4).
4. A title on every view, set as page title too, and focus moved to the content (D-2, D-6).
5. A first visit without PKO warnings, and one form layout everywhere (D-5, D-11).
