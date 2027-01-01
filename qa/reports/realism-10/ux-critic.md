# UX critic, round realism-10

Build in `dist/`, port 4175, headless Chromium at 390x844, 768x1024 (both touch) and 1280x800. Script: `qa/scripts/r10-ux.cjs`.
Every finding was seen in the running app. Causes and fixes come from reading the source; the fixes have not been tried. Contrast is computed from the CSS, without the panel's light gradient.

## Findings

### D-1 Medium: an ICM solve of 1 to 3 minutes starts with no message in sight
Tra cứu > Sau flop, "tính theo" = ICM: Bubble, tap the first flop. The flops go grey and nothing else changes: "Đang giải flop… / Dừng" is at y = 2376 in an 844px window (390), y = 1112 in 800 (1280). The solve took 164 s, with other agents sharing the CPU. The tapped button is disabled, so the focus falls to `body`.
Evidence: `ux/D1-busy-offscreen-390.png`. `PostflopTab.tsx`, `<Busy />` after `<OwnFlop />`.
Fix: while busy, `.pft-busy { position: sticky; bottom: var(--bar, 0px); background: var(--panel); padding-block: 8px; z-index: 2 }`, and focus "Dừng". Name the flop in the text ("Đang giải A♣ 8♦ 2♥…").

### D-2 Medium: closing a flop loses the place in the list
Scroll to the 21st flop, open it, close it. Scroll before / after browser Back: 2939 / 318 (390), 1685 / 348 (1280). After "‹ Về bảng theo loại board": 0 at both widths. Focus on `body`.
Cause: `places.ts` restores the scroll on step `show`, not `close`; the button only calls `closeHand`.
Fix: keep `scrollY` and the flop index in the lookup store in `openFlop`; when `Report` mounts again, scroll there and focus that flop button with `preventScroll`.

### D-3 Medium: at 1280 the hand detail is below the grid and half the panel is empty
Open a flop, pick a hand. The suit table starts at y = 755 of 800; about 570px beside the grid is unused. DESIGN-TOKENS asks for `.grid-split` / `.grid-side` from 1100px.
Evidence: `ux/D3-hand-1280.png`. `PostflopTab.tsx`, `Decision`.
Fix: wrap `HandGrid` and the block after it in `<div className="grid-split">`, the block in `<div className="grid-side">`.

### D-4 Medium: Soi hand at 768 cuts the "Mô hình" column
Score hands. The table is 727px in a 702px box: text is cut at the right edge, one decision is about 470px tall, nothing shows that it scrolls.
Evidence: `ux/D4-hands-768.png`. `hands.css:23`: cards only up to 560px.
Fix: raise that breakpoint to 900px (the navigation's), and add `scroll-x` to `.hh-table-wrap` for the fade above it.

### D-5 Low: percentages add up to 101
Flop list: 9♣8♣6♦ "Check 48% · Bet 53%", 9♣7♥7♦ "Check 49% · Bet 52%". `shortMix` rounds each part by itself.
Fix: group first (fold / check / call, all bets), then round the groups with `pcts`. Same for the button's `aria-label`.

### D-6 Low: scoring form on a phone
Soi hand, ICM, 390px: "Còn lại" and "/ 1,000 người" each break over two lines, and the field starts at another x than the selects.
Evidence: `ux/D6-hands-390.png`.
Fix, under 560px: `.hh-scoring label { display: grid; grid-template-columns: 6.5em minmax(0, 1fr) auto; align-items: center; gap: 8px; white-space: nowrap }`.

### D-7 Low: small text below AA (4.5:1)
- "5 flop" in rows with few flops: 3.11. Fix: drop `.pft-few { opacity: .6 }` from the text, dim only the bar, and write "5 flop, ít".
- Older than this branch: folded seats in Chơi cả giải and Gặp shove và call, 2.70 (`styles.css:223`, opacity .55). Fix: dim the border and background, not the text.
- Older than this branch: blue diamonds on small cards, 4.21. Fix: a slightly darker blue.

### D-8 Low: action colours with a second meaning
- "BB còn những tay nào" fills cells with `--act-raise`, under a legend where that colour is "Bet 75%". Evidence: `ux/D8-range-390.png`. Fix: `var(--brand)` in `rangeCells`.
- Check is green (call) in Sau flop, neutral like Fold on the play tables. Fix: choose one and write it in DESIGN-TOKENS.

### D-9 Low, older than this branch: "call" is pink in Gặp shove và call
The seats of the caller and the player say "call" in the all-in colour; the button is green. Evidence: `ux/D9-overcall-390.png`. `TourneyRun.tsx:469-470` gives a call the class `shove`.
Fix: a class `call` with `color: var(--act-call)`; for a caller who is all-in, keep the border and write "call all-in".

### D-10 Low: a loss of 0.01bb is shown as "1% pot"
Đấu bot review: "mất 0.01bb (1% pot)" with a pot of 5.9bb, which is 0.2%. `PlayTable.tsx`, `Lost`, `Math.max(1, …)`.
Fix: "dưới 1% pot" below 1%.

### D-11 Low: wording and numbers
- "pot raise, call" as a pot type: players say "single raised pot (SRP)". Fix in `BOT_POT_LABELS`.
- "5.9 bb" in Sau flop, "5.9bb" elsewhere. Drop the space in `postflop/labels.ts` and `PostflopTab.tsx`.
- "Xóa hand đã lưu" in Kế hoạch luyện, "Xoá" elsewhere. Use "Xoá".
- "Cách chấm và giới hạn của bot": "2,5 lần pot" beside "2.2bb". Use "2.5".
- Under the Soi hand table, "thì giải lời giải preflop bằng stack thật": write "thì giải lại preflop bằng stack thật".

### D-12 Low: touch, focus and keys
- Board type links in Sau flop are 32px tall on touch, target 40. `.pft-table button.link { min-height: var(--tap) }` under `(pointer: coarse)`.
- After "Đưa vào Kế hoạch luyện" the button goes and the focus falls to `body`. Focus the confirmation line.
- Kế hoạch luyện at 390: the link "Soi hand" in a sentence drops to its own line with a gap. Exclude `.link` from `.tp button { min-height }`.
- A street with two bet sizes has the keys C, B, 3, A. Show the number for both sizes.

## Checked and fine
- No sideways page scroll at 390, 768 or 1280 on the screens captured; no console or page error.
- Sau flop by keyboard: the grid is one tab stop with arrows and Enter; the focus ring shows on every control tried.
- Back closes an open flop, and an open flop is still there after a visit to another tab. Back from the turn closes the whole line, not one street.
- Đấu bot: the action buttons stay in sight at 390; "Chơi lại ván này" says that the hand does not count.
- Chơi cả giải, bubble, 40bb: one hand played to the river; the river call shows its ICM price, and an ungraded turn says so beside the buttons.
- Empty states of Đấu bot, Soi hand, Kế hoạch luyện and Gặp shove và call.

## Not covered
Signed-in state, "Đối thủ ẩn danh", bounty and satellite events, the end of a Giải tay đôi, final-table ICM in Sau flop, a failed or timed-out solve, other browsers, screen readers.

## Top 5 design improvements
1. Progress and "Dừng" always in sight during a long solve (D-1).
2. Return to the same flop after closing it (D-2).
3. Detail beside the grid on desktop (D-3).
4. Soi hand as cards up to 900px (D-4).
5. One meaning per action colour across lookup and play (D-8, D-9).
