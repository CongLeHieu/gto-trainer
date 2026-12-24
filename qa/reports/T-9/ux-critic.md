# T-9 "Bài drill của tôi": UX audit

Build on http://localhost:4175, headless Chromium, 1280x800 and 390x844 (touch), signed out, no saved data.
Scripts: `ux-walk.cjs`, `ux-probe.cjs`. [M] = measured or reproduced in the browser, [C] = read in the code only.
Not tested: signed-in state (account list, "Chuyển vào tài khoản", network errors), "Bàn của tôi" drills, screen readers.

**Verdict:** the whole flow works on both sizes, with no console errors and no horizontal page scroll. No blocker.
Fix D-1 to D-5 before shipping.

## Major
**D-1. "Lưu cấu hình hiện tại" does not save what the user is playing under a level. [M]** (CustomDrills.tsx:164)
The default is Cấp 1, page summary "Cấu hình: theo Cấp 1". The builder opens with the hidden draft instead: mid, 5–15bb, open + gặp shove, ICM + PKO.
Nothing says so. Screenshot `m-5-config.png`.
Fix: pass `level` to CustomDrills. If it is not null, either build the config from the level policy, or show in the form:
"Đang ở Cấp 1: bài này dùng cấu hình Tự chọn bên dưới, không phải cấu hình của cấp." The second is enough for this release.

**D-2. Focus falls to `<body>` after most actions. [M]** Confirmed on both sizes after Huỷ, Lưu, Giữ lại, Xoá hẳn, Thoát bài, saving an opened link, and closing a bad link.
Good already: opening the builder (heading) and starting a drill (the hand).
Fix:
- List heading (line 157): add `ref` and `tabIndex={-1}`. Focus it after Lưu, Huỷ, Xoá hẳn, Lưu vào bài của tôi, Bỏ qua, Đóng.
- Giữ lại: focus that row's Xoá button.
- Thoát bài (DrillTab.tsx:350): focus the "Bài drill của tôi" button.
- customDrills.css:4 removes the heading outline; use `.cd h3:focus:not(:focus-visible)`.

**D-3. Status messages are stale and, on phone, off screen. [M]** (lines 100-107, 176)
- Delete signed out keeps the old message. After "Lưu và chơi", reopening and deleting "y", the panel says "Đã lưu bài “y”." over an empty list.
- After sharing one drill and deleting another it still says "Đã chép link." (`m-7-confirm.png`).
- On phone, "Đã chép link." rendered 98px above the viewport when sharing the second drill.
Fix: in `remove`, set `err: ''` and `msg: 'Đã xoá bài “…”.'` in both branches; clear `msg` in startCustom / on Chơi.
Show the copy result inside the share row, next to the link, with `role="status"`.

**D-4. An opened link can be missed, and is below the fold on phone. [M]** (`m-10-link.png`)
The card starts at y=718 of 844 and its buttons are cut off; focus stays on `<body>`. The page above shows "Bắt đầu drill", which starts a different drill.
Fix: on mount of `Shared`, `scrollIntoView({ block: 'center' })` and focus the card (`tabIndex={-1}`), also for the bad-link alert. Better: render it above the "Bắt đầu drill" row.

**D-5. Number fields fight the user. [M]** (lines 367, 371, 397, 400)
Clearing a stack gives 0, and typing 12 then shows "012". Every stack edit on phone hits this.
Fix: a small `NumField` that keeps the raw text locally and sends NaN/empty as invalid. Minimum: `onFocus={(e) => e.target.select()}` and show '' for 0. Add `inputMode="decimal"`.

## Medium
**D-6. Touch targets under 40px on phone. [M]** All panel buttons 36px high; Xoá 35x22, Huỷ 36x22, Thoát bài 66x19; text inputs and selects 33–36px; PKO and bounty checkboxes 22px; stack radios in the reused ConfigPanel 22px. Seat and position labels are already 40px.
Fix (customDrills.css:19):
```css
@media (pointer: coarse) {
  .cd button, .dr-custom button, .cd input:not([type=radio]):not([type=checkbox]), .cd select, .cd-form label { min-height: 40px; }
  .cd button.link, .dr-custom button { min-width: 40px; padding: 0 8px; }
}
```
`.dr-custom` is outside the lazy chunk: put its rule in styles.css.

**D-7. Validation is far from the field and silent. [M]** (line 317, `m-3-errors.png`)
Errors are one line at the bottom of a form about 1,500px tall on phone. No `role="alert"`, no `aria-invalid`. Only one shows at a time: with players left 9999 and hands "zz9", only the first appears.
Its text says "từ 2 đến số người chơi" while the field's own min is the number of seats.
Fix: wrap errors in `<div role="alert" id="cd-errors">`; set `aria-invalid` + `aria-describedby` on the stack, players-left and hands inputs; show the hands error under its input; return hands and table errors together.
Copy: "Số người còn lại phải từ {số ghế} đến {tổng số người chơi}".

**D-8. Select overflows its fieldset at 390px. [M]** (`m-2-spot.png`)
"Giai đoạn bài" (304px) and "Trước bạn" (310px) are wider than the fieldset's 283px or so of content, and cross its border.
Fix: `.cd-form select { max-width: 100%; }` and `.cd-form label { min-width: 0; max-width: 100%; }`.

**D-9. Leaving a drill does not return to the list. [M]** (`m-9-returned.png`)
Thoát bài clears the hand and leaves the panel closed, so replaying or sharing takes another search for the button.
Fix: Thoát bài also does `customPanel.set({ open: true })` and focuses the played row or list heading.

**D-10. No saved copy is recognised when opening your own link. [M]**
Saving a link to a drill you already have makes a second, identical row.
Fix: compare payloads; when equal show "Bạn đã có bài này" in place of Lưu.

## Minor
- **D-11. Enter in a text field does nothing. [M]** Make `.cd-form` a `<form>`: Enter = Lưu, other buttons `type="button"`.
- **D-12. The entry button gives no hint of state or content. [M]** It looks like any other control and has no visual open state. Use "Bài drill của tôi ▾/▴" with `aria-controls`; add the count when loaded.
- **D-13. No empty state. [M]** Add: "Chưa có bài nào. Tạo tình huống để luyện đúng một spot, hoặc lưu cấu hình đang dùng."
- **D-14. Buttons disabled for a missing name. [M]** Reason is small text after the buttons, and hidden when there are other errors. Keep the buttons enabled; on click focus Tên bài and show "Nhập tên bài để lưu". Mark the label "Tên bài (bắt buộc)".
- **D-15. Hands placeholder is cut ("VD: 22+, A2s+") at both widths and vanishes on typing. [M]** Move it to a line below: "Để trống = mọi tay. VD: 22+, A2s+, KQo".
- **D-16. Xoá hẳn takes focus. [C]** A held or repeated Enter on Xoá can confirm at once. Focus Giữ lại instead.
- **D-17. Link has no "Chép" button. [C]** If the clipboard is blocked, the user must select 875 characters by hand. Add "Chép link", and "Không chép được: hãy chọn và chép link." on failure.
- **D-18. Seat state relies partly on colour. [M]** The hero has "(bạn)", the shover only a pink border. Add "shove" beside its position.

## Copy
| Now | Change to | Why |
|---|---|---|
| Cách tính EV (spot) / Mô hình EV (config) | Mô hình EV | one term for one control |
| Tạo bài nhiều bàn ngẫu nhiên | Lưu cấu hình bàn ngẫu nhiên | match the button just pressed |
| Giai đoạn bài | Giai đoạn | the group title already gives context |
| Chọn ô tròn ở ghế của bạn. | Chọn ghế của bạn. | and place it above the seats |

## Good
Fixed-spot summary line, seat labels, per-drill button names, two-step delete, clear bad-link text, honest "không tính lên/xuống cấp".
Muted text is about 6:1 on the panel.

## Top 5 design improvements
1. Make "Lưu cấu hình hiện tại" honest under a level (D-1).
2. Move focus deliberately after every action (D-2).
3. Put feedback where the action happened and clear it (D-3).
4. Bring an opened link to the top (D-4).
5. Phone form pass: number fields, 40px targets, inline errors, select width (D-5 to D-8).
