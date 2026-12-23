# UX critic: Hands tab (hand-history upload + EV-loss table), round hh-2

I tested the build in `/home/user/wt-hh2/dist` with `vite preview --port 4175`, at 1280x800 and 390x844. Inputs: the three fixtures in `tests/fixtures/hh/`, a set of 120 hands made by cloning those fixtures with new hand IDs, garbage text, and a PokerStars cash hand. The browser console showed no errors and the 390px page never scrolls sideways (document scrollWidth stays 390). Screenshots are in this folder.

## Findings (by priority)

### D-1 (High): On a phone the verdict columns are off-screen, and so is the reason a row was not graded
Screenshots: `(ảnh chụp không lưu vào repo)`, `(ảnh chụp không lưu vào repo)`
- At 390px the table is 775px wide inside a 324px `.hh-table-wrap` (`src/styles.css:247-248`). Only Hand, Vị trí, Bài and Stack fit on screen. "EV mất", "Đánh giá" and the "Chưa chấm: …" reason (`colSpan={5}`, `HandsTab.tsx:103`) all sit past the right edge, and nothing tells the user they can scroll sideways.
- The "Mô hình" notes wrap into a narrow column, so one graded row grows to about 400px tall. This is the large empty band in `m-07`.
- Fix: below 560px, show each row as a stacked card. The app already does this for `.dr-worst` (`styles.css:224-232`). Put the hand, position, cards and stack on the first line. Put "Bạn chơi → Nên chơi · EV mất · grade badge" on the second line. Put the Mô hình notes or the "Chưa chấm" reason in muted text under that. Hide the `thead` with the `.dr-worst thead` clip. If you keep the table, at least move Đánh giá and EV mất right after Bài, add the existing `.icm-scroll-hint` pattern, and give the notes `min-width: 16em`.

### D-2 (High): Rows of the same hand cannot be told apart, and "Tình huống" is empty on every ungraded row
Screenshot: `(ảnh chụp không lưu vào repo)`, rows 3 and 4
- Hand #250000000001 appears twice with the same position, cards and stack, and "Tình huống = —". The only difference is the reason text at the far right, which is hidden on a phone (see D-1).
- Fix (`HandsTab.tsx:94`): always show the situation, whether or not a model covers it. Use labels such as "Có limp trước", "Gặp 3-bet", "Gặp open 10bb". Add a small "Quyết định 2/2" or "sau 3-bet" sub-label taken from `spot.raisesBefore` and `spot.limpsBefore`. Then shorten the colSpan reason to the model gap only, for example "chưa có mô hình cho pot có limp".

### D-3 (Medium-High): After results arrive, the input panel still takes the top of the screen
Screenshots: `(ảnh chụp không lưu vào repo)`, `(ảnh chụp không lưu vào repo)`
- The textarea with the raw hand text, the "Phân tích N quyết định" button and the summary all keep their place. The first result row starts at y≈610 on desktop and below the fold on a phone.
- The summary also shows five grade counters even when they are zero ("Correct 0 Inaccuracy 0 Mistake 0 Blunder 0"). These are noise and compete with the one number that matters.
- Fix:
  - Once results exist, collapse the input into a one-line bar: "120 hand · 160 quyết định · [Đổi file] [Phân tích lại]". For example, wrap the textarea in a `<details>` that is closed when `results.length > 0`.
  - Make the summary the visual top: total EV mất as a large number, and scored / total.
  - In `Summary` (`HandsTab.tsx:79`), render only grades with a count greater than zero.
  - Turn the "Chỉ hiện lỗi" filter on by default once any Inaccuracy or worse exists. The point of the tab is to find leaks.

### D-4 (Medium): After "Dừng" the results look finished; progress has no bar; Dừng is too small to tap
Screenshot: `(ảnh chụp không lưu vào repo)` ("Đang giải 97 / 160…" next to Dừng, partial summary "Đã chấm 24 / 97")
- After Stop, `progress` becomes null (`HandsTab.tsx:66`). The summary then reads "Đã chấm 24 / 97 quyết định", with no sign that 63 decisions were never analysed. The main button reads "Phân tích 160 quyết định" again and restarts from zero.
- Fix:
  - Keep `stopped: {done, total}` in the store and show "Đã dừng ở 97 / 160 — [Tiếp tục]". Resume from `results.length`.
  - In the summary, use the total of the whole run as the denominator.
  - Add `<progress value={done} max={total}>` (styled with `accent-color`) next to the status text.
  - Give `Dừng` `min-height: 40px` under `@media (pointer: coarse)` (`styles.css:141`); it is 36px today. Also move focus to it when analysis starts, so keyboard users can stop with Enter.
- Note: with solutions cached, 160 decisions finish in about 0.7s, so this state is mostly seen on first loads and new stack depths. It still needs to be correct.

### D-5 (Medium): The empty and disabled states give no direction; the button label is broken when empty
Screenshots: `(ảnh chụp không lưu vào repo)`, `(ảnh chụp không lưu vào repo)`
- With no input, the primary button reads "Phân tích  quyết định": the label contains a double space and no number (`HandsTab.tsx:136`, `{decisions || ''}`). It is drawn in the eggshell crackle style at 50% opacity and still looks clickable. The disabled text contrast is about 4.5:1, at the limit.
- Fix:
  - When `decisions === 0`, use the label "Phân tích" and put a hint beside it: "Chọn file hoặc dán hand để bắt đầu".
  - For disabled `.primary`, remove the crackle texture (`button.primary:disabled::before { display:none }`) and use a flat `--cell` background so the disabled state reads as clearly off.
  - Garbage-text error: add one line on what the tool expects. For example: "Cần file .txt xuất từ PokerStars (Hand History) hoặc GGPoker (PokerCraft → Download hand history), bản tiếng Anh."
  - The error has `role="alert"` and appears on every keystroke while typing. Debounce `load` by about 300ms or show the error only after a paste/blur, so screen readers are not flooded.

### D-6 (Medium): The cash hand is shown as a parse failure
Screenshot: `(ảnh chụp không lưu vào repo)`
- A cash hand shows "Đọc được 0 hand · 0 quyết định · **1 hand không đọc được**" in warning yellow. The bullet then says "Không phải hand giải đấu". That is not a read error: the file was understood and is simply out of scope.
- Fix: count out-of-scope hands separately and in neutral colour: "bỏ qua 1 hand cash (chỉ hỗ trợ giải đấu)". Keep `.warn` for real parse errors. This also helps users who export mixed cash and tournament files. Without it they will think the tool is broken.

### D-7 (Medium-Low): The action and grade columns ignore the app's colour system
Screenshot: `(ảnh chụp không lưu vào repo)`
- "Bạn chơi" and "Nên chơi" show bare text ("Raise", "Raise"). Every other tab colours actions with `--act-fold`, `--act-call`, `--act-raise` and `--act-allin`. The grade badges reuse `.dr-grade`, which is good. EV mất 0.00 looks the same as a real loss.
- Fix:
  - Show the actions as small chips with the same colours as Drill (`.dr-play-shove`, `.dr-play-call` at `styles.css:211-212`, plus a raise and a fold variant), keeping the text label for colour-blind users.
  - When `chosen !== best`, show "Fold → **Shove**" on one line.
  - Mute `0.00` and bold losses of 0.5bb or more.
  - Show bet sizes ("Raise 2bb", "Shove 18bb"); "Raise" alone hides the open size the model actually used.

### D-8 (Low): Small affordance, copy and touch-target fixes
Screenshots: `(ảnh chụp không lưu vào repo)`, `(ảnh chụp không lưu vào repo)`
- The file picker reads well: it has a visible white focus ring through `:focus-within` and is reachable with Tab. It is a 36px tall button-like label, but:
  - it does not accept drag-and-drop on the panel or textarea, which most users try first with HH files;
  - after a file loads, the file name is not shown.
  - Fix: add `onDrop`/`onDragOver` to the panel and show "đã tải: <tên file> (n KB)".
- The checkboxes "Chỉ hiện lỗi" and "Ẩn quyết định chưa chấm" are 21px tall, and the sort select is 32px. Under `@media (pointer: coarse)`, give these labels `min-height: 40px; display: inline-flex; align-items: center`.
- Copy:
  - "Chỉ hiện lỗi (Inaccuracy trở lên)" → "Chỉ hiện sai lầm (từ Inaccuracy)".
  - "lời giải chọn Raise 62%" → "solver: Raise 62%".
  - The footer disclaimer is a single 3-line paragraph. Split it into two short lines. The first should say chipEV and that ICM and bounty are not counted. The second should list which spots are not graded yet.
  - Dates mix time zones and wrap "ET" onto its own line. Use `white-space: nowrap`, or show only the date and put the time in a tooltip.
- Contrast is otherwise fine: muted text on the panel is 6.3:1 and on cells 5.7:1. The red, amber and green grade text on `--cell` all pass AA.

## Top 5 design improvements
1. On phones, show each result row as a stacked card (reuse `.dr-worst`) so the grade, the EV loss and the "chưa chấm" reason are visible without scrolling sideways (D-1).
2. Fill "Tình huống" on every row and mark which decision of the hand it is, so rows of the same hand can be told apart (D-2).
3. Collapse the input once results exist and lead with a large summary, showing only grades with a count above zero and defaulting to errors-only (D-3).
4. Make Stop honest: say it stopped, offer Tiếp tục, use the full-run denominator, add a progress bar and a 40px Dừng button (D-4).
5. Fix the empty and out-of-scope states: a clean disabled button with a hint, export instructions on the error, and cash hands counted as "bỏ qua" rather than as errors (D-5, D-6).
