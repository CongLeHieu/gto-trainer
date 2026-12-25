# T-11a ux-critic: Trainer → "Đấu bot"

Build on http://localhost:4175/, Chromium. 7 hands at 1280x800 (keyboard) and 7 at 390x844 (touch emulation), spot "BTN – BB, 40bb".
Screenshots: `qa/reports/T-11a/ux/`. Pixel values are measured from the DOM.
Not checked: the failed-load error state, the other three spots, real phones, screen readers.

## High

### D-1 Phone: action buttons are off screen on the first decision
- `phone844-first-ask.png`, `phone-h0-0.png`. As BB, Fold / Call / 3-bet start at y=843 of 844 and All-in ends at 931. As BTN, the row ends at 866, so it is cut off.
- With a 664px visible height (browser bars showing) the row is 179px below the screen.
- Focus uses `preventScroll`, so nothing brings the buttons into view. Later streets also overflow (turn row ends at 892).
- Fix (`PlayBot.tsx`, `playBot.css`):
  1. Once a hand exists, collapse "Bàn đấu / Bạn ngồi" on phones into one line ("BTN – BB, 40bb · Đổi") and hide the h2. Saves about 120px.
  2. Under 860px put the seat's name, stack and bet beside its cards instead of stacked. Saves about 50px per seat.
  3. Make `.pb-do` `position: sticky; bottom: 0; background: var(--panel); z-index: 1`, with `padding-bottom: env(safe-area-inset-bottom)`. Move `.pb-log` above it: today it follows `.pb-do`, which limits the sticky range.
- Accept when every action is fully visible at 390x664 without scrolling, on every street.

### D-2 Each new hand unmounts the table and scrolls the phone back to the top
- `dealHand` sets `view: null` (`playBotRun.ts`). Until the first view arrives, the page shows the intro and "Chia bài" again, with no loading message.
- The first deal took 308ms on desktop and 184ms on the phone; later deals were nearly instant. On the phone the scroll went from 22-39px to 0 on every new hand, which brings D-1 back each time.
- Fix: keep the old table until the new view arrives, or store a `dealing` flag that renders an empty table with "Đang chia bài…" (`role="status"`) and hides the intro and "Chia bài".

## Medium

### D-3 Table jumps 17-35px when the bot thinks
- The empty last-action line is a normal space (`' '`, `PlayBot.tsx` `seat()`), which collapses to zero height. Desktop `.pb-do` moves 693 → 675 → 693; phone 753 → 718 → 753. Compare `phone-h0-2-think.png` with `phone-h0-2.png`.
- `.pb-do { min-height: 104px }` is also too small on phones: two button rows or a two-line prompt need 118-139px, so the log moves.
- Fix: `.pb-seat .dr-act { min-height: 1.45em; }` and, under 860px, `.pb-do { min-height: 140px; }`.

### D-4 Wrong prompt when you open the pot
- `desktop-h0-0.png`: BTN, no Call button, but the text says "Bạn cần thêm 1bb để theo."
- Fix: show that sentence only if an option has `kind === 'call'`; otherwise "Chưa ai vào pot, đến lượt bạn."

### D-5 Review gives every step the same weight
- `phone-h4-end-full.png`: 11 steps, 1154px tall, starting below the screen. The two "Sai nặng" steps look like the automatic checks. The sentence "Tự động: mô hình không có bet trước…" appears three times.
- Fix:
  1. Open with one line on the costliest decision: "Mất nhiều nhất: river, call 22bb (−22.05bb). Nên fold."
  2. Drop automatic checks from the review; explain them once under "Cách chấm và giới hạn của bot".
  3. Add a street heading instead of repeating the street on every step.
  4. Colour the left border of Sai / Sai nặng steps with `--bad`. The bot's border is only 1.29:1 on the panel; use `--border-input`.

### D-6 A bigger loss can get a milder grade, with no explanation beside it
- `desktop-h4-end-full.png`: turn raise loses 3.73bb = "Sai nặng"; river call loses 10.25bb = "Sai". Grades are relative to the pot, but that is only said in a closed disclosure.
- Fix: show both numbers: "mất 10.25bb (15% pot)".

### D-7 Focus falls to the page after each action
- `act()` removes the focused button. After Enter on Call, and after phone taps, `document.activeElement` was `body`. F / C / number keys still work, and the next Tab did land on Fold in Chromium, but screen reader users lose their place.
- Fix: in `Table`, when `v.ask` or `v.status` changes and focus is on `body`, focus the table group with `preventScroll`.

## Low

- **D-8 Clipped selects on the phone start screen** (`phone-start.png`): "BTN – BE", "Ngẫu nhi". Fix: under 480px, `.pb-config { flex-wrap: wrap; }` and `.pb-config .dr-start { flex: 1 0 100%; }`.
- **D-9 Mixed rounding:** the prompt says 2.95bb, the button "Call 3bb"; 22.05 vs 22. Fix: use one decimal in the prompt, stacks and pot.
- **D-10 Seat box repeats a finished bet as current:** "còn 1bb" with "All-in 10.3bb" after the bot covers you reads as a contradiction. Label it "All-in (đủ stack của bạn)" or omit the last action once the hand is over.
- **D-11 Shortcut labels:** Fold shows (F) and the next button (2), so 1 is never shown although it works. Acceptable; mention "hoặc phím 1-4" once if a hint is added.
- **D-12 "Ván tiếp" is 36px tall on desktop**, action buttons 40px. Fix: `min-height: var(--tap)`.

## Copy

| Now | Suggested | Why |
|---|---|---|
| Tự động: mô hình không có bet trước vào người vừa bet hoặc raise sau cùng. | Tự check: bot không tính donk bet. | Hard to parse; players say donk bet |
| Không chấm: solver không mang tay này tới đây | Không chấm: theo solver, tay này đã fold từ trước | "mang tay" is a literal translation. Check the wording also holds when the solver would have raised |
| Không chấm: bot rất hiếm khi đi nhánh này | Không chấm: bot rất hiếm khi đánh line này | Players say line |
| Bạn: Pair. Bot: Pair. | Bạn: đôi 5, kicker 8. Bot: đôi 5, kicker K. | Two equal names do not explain who won |
| Equity đầu turn so với cả range của bot: 26%. | Equity trên turn với range của bot: 26%. | Shorter |
| Bàn đấu | Thế bài | It selects positions and stack, not a table |
| Lựa chọn mới dùng từ ván sau. | Áp dụng từ ván sau. | Shorter |

The intro, the totals note and "Bot đang nghĩ…" read naturally.

## Passes
- Text contrast meets AA: muted 6.29 on panel and 5.65 on cell; labels on raise 8.22, call 5.41, all-in 6.05; tag 8.19.
- Action colours match the tokens, every button has a text label, and grades differ by shape as well as colour.
- Whole hands are playable by keyboard; Space deals the next one; tabbed buttons show a 2px focus outline.
- Touch buttons are at least 88x40px. No horizontal scroll at 390px. No page errors.
- Longest wait seen for the bot: 4.3s, with a status message.
- The table and lacquer card backs fit the app's own look.

## Top 5 design improvements
1. Keep the actions on screen on phones (D-1).
2. Keep the table mounted between hands (D-2).
3. Reserve the last-action line so nothing jumps (D-3).
4. Lead the review with the costliest mistake and drop automatic checks (D-5).
5. Fix the opening prompt and show loss as % of pot (D-4, D-6).
