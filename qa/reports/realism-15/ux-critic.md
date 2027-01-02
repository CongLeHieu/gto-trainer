# UX critic, realism-15

Scope: review of mistakes in "Gặp shove và call" (B-130) and the panel "Ván đã chơi với bot" (B-131), at 390 and 1280px.
Screenshots: `ux/` (`oc-*`, `bh-*` from the two scripts, height 900; `st-*` from `ux/states.cjs`, 390x844 touch and 1280x800).
Not seen: loading, error and "Xem thêm" states, a signed-in account, hands against the unnamed opponent.

| Id | Severity | In this diff |
|---|---|---|
| D-1 | medium | yes |
| D-2 | medium | yes |
| D-3 | medium | yes |
| D-4 | medium | yes |
| D-5 | low | yes |
| D-6 | low | yes |
| D-7 | low | yes |
| D-8 | medium | no, check separately |
| D-9 | low | no, backlog |

## Worth fixing in this diff

**D-1, medium. "Kết quả" contradicts the grade just given.** `st-1280-answered.png`, `st-390-answered.png`.
After a review hand graded "Chuẩn" the panel still says "Chưa có câu nào được chấm." The reason disappears at that moment: the
sentence "Kết quả không tính vào bảng bên" is hidden once the hand has a result. On a phone "bảng bên" is also wrong: the panel is below.
Fix, `OvercallDrill.tsx`: note, always shown whole: "Ôn lại đúng ván bạn từng sai, cùng bài và cùng stack. Không tính vào mục Kết quả."
Panel, when `!today.n && hand?.card`: "Ván ôn lại không tính ở đây. Câu mới sẽ được tính."

**D-2, medium. At 1280x800 Fold / Call are below the screen in a review.** `st-1280-q.png`: the buttons start at y=823.
Plan bar, intro and a two-line note stack up above the table. Fix: when `hand?.card`, show the note in place of the intro paragraph
("Trước bạn đã có người all-in..."). Saves about 70px, which brings the buttons to about y=755 (estimate, measure after the change).

**D-3, medium. Touch targets under 40px in the list.** Measured at 390px touch: "N quyết định" 31.5px, "Chơi lại ván này" 32px,
directly under each other. Neither is a link inside a sentence, so the `--tap` rule applies.
Fix, `playBot.css:72`: `@media (pointer: coarse) { .pb-hands summary { min-height: var(--tap); align-content: center; } .pb-hands button.link { min-height: var(--tap); } }`

**D-4, medium. The panel title does not read as a title or as a control.** `bh-390-before.png`, `st-1280-open.png`.
Regular weight beside bold "Kết quả / Tổng kết" headings, default cursor. `styles.css:297` already styles `details.panel > summary`,
but here the `details` sits inside a `div.panel`. Fix, `PlayHands.tsx`: `<details className="panel" onToggle=...>` without the outer div,
as the tokens ask; add `cursor: pointer` to `.pb-hands summary`.

**D-5, low. "Ổn" beside "không mất EV".** `st-1280-open.png`, hand 6♥ Q♦. A grade below Chuẩn with no loss looks like an error; the loss is
only under the 0.05bb cut. Fix: `lost >= 0.05 ? ... : worst === 'best' ? 'không mất EV' : 'mất dưới 0.05bb'`.

**D-6, low. Decision rows are cramped and the verdict breaks.** `bh-390.png`. Badges touch from row to row, and "mất / 2bb" and
"tốt / nhất là" split over two lines. Fix: `.pb-hands ol li { padding: 3px 0; }` and `white-space: nowrap` on the span holding "mất Xbb".
Put a comma before "tốt nhất là": the row now reads "Hơi lệch tốt nhất là Fold".

**D-7, low. The empty state does not say what to do.** `st-390-empty.png`. Fix: "Chưa có ván nào được chấm. Chơi xong một ván với bot, ván đó sẽ nằm ở đây để xem và chơi lại."

## Outside this diff

**D-8, medium. A caller who is all-in shows "0bb / call".** `oc-390-again.png` (HJ 0bb, call), `st-1280-q.png` (UTG+1).
DESIGN-TOKENS: a player who is all-in shows "All-in" instead of a stack. At a real table a call for the whole stack is an all-in.
Fix in the seat data of the run table: stack 0 with cards gives "all-in", with "call" kept as the action.

**D-9, low. The list is far down.** After a hand its title is at y=1817 (1280px) and 2170 (390px). Hôm nay says "ở cuối trang Đấu bot",
but its link lands at the top with the list closed. Fix: let that link open the panel and scroll to it.

## Checked and fine

- Hôm nay names the review step and starts it; the same hands came back; the bar counts 0/2 to 2/2, then "Về kế hoạch" becomes the main button.
- Replay deals the same cards, scrolls to the top and moves focus to the table. While a hand is on, the replay buttons are
  disabled and the intro says why. Their contrast is about 2.6:1, which WCAG allows for disabled controls.
- Both `details` levels open with Enter, focus ring visible. No horizontal overflow at either width in the bot list.
- "Ôn lại tay từng sai" texts are clear and use the same name as the "Kết quả" panel. Grades read without colour.

## Top 5 design improvements

1. D-1: one honest sentence about what a review hand counts for.
2. D-2: note instead of the intro in a review, so the buttons are on the first screen.
3. D-3: 40px targets in the list.
4. D-4: `details.panel`, so the title looks like one.
5. D-8: "all-in" at the seat of a caller with nothing behind.
