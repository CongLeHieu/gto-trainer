# RD-3 ux-critic: start page of a new visitor

Checked on http://localhost:4180 in fresh contexts at 360x640, 390x844, 768x1024, 1280x800. Automated Chromium only: no real screen reader,
no real phone, no real beginner. Screenshots: `/tmp/ux/<width>-q1..5|v1..5|end|after.png` (temporary).

## Findings

### D-1 High: "Luyện tiếp" does not continue, it opens a settings page
Evidence: `390-after.png`, `360-after.png`; `Welcome.tsx` `go('pushfold')`. After five instant hands the player gets a beginner notice, a
description that says the same again, "Bắt đầu drill", two selects, a level checkbox and two folded blocks. Momentum is lost at the key moment.
Fix: start the drill at level 1 directly with a hand on the table, and keep the settings folded.

### D-2 Medium: the page scrolls by itself after the first answers on phones
Evidence: 360x640 scrollY 0 -> 88 -> 130 (hands 1, 2); 390x844 0 -> 32 -> 51 (hands 1, 3). It never returns. At 360 the heading is then off screen and
"Bỏ qua" is cut (top -17). Cause: "Tay tiếp" falls under the bottom bar and `act()` calls `scrollIntoView`.
Fix: make the verdict state fit. At 390x844 a plate about 50px flatter is enough (the table is 400px high). At 360x640 about 130px is needed:
cut the plate further, drop the heading after hand 1, or put the explanation under the button.

### D-3 Medium: on a short phone the missing-options note is cut by the bottom bar
Evidence: `360-q1.png`, note at 568-607, bar starts at 583. "Ở bàn thật còn raise nhỏ và limp..." is the sentence the project rule wants
beside the buttons. Fix: place it above the buttons or shorten it to one line: "Ở đây chỉ so all-in với fold, chưa có raise nhỏ và limp."

### D-4 Medium: nothing says what this is or that it is five hands
Evidence: no screen says "năm tay" before the result; only "1/5". Under 740px height `.wl-head > p { display: none }` also removes
"Chọn một nước, app chấm ngay" and the tournament context, so a 360x640 visitor gets no explanation.
Fix: "Năm tay bài giải đấu. Chọn một nước, app chấm ngay." Keep this line for hand 1 at every size; move the field size into the prompt.

### D-5 Medium: a player who checks the numbers gets another result
Evidence: hand 3 says a call needs about 47%. Plain pot odds are 9.5 / 21.5 = 44%. Hand 2 says 43%, pot odds give 8 / 19 = 42%. The likely reason is
prize money (ICM); the screen does not say so, nor how many places are paid. "Mất 0.7bb" has no scale either.
Fix: on call hands add "đã tính cả tiền thưởng" (poker-critic to confirm the cause), and once, on hand 1: "bb = big blind; lệch 0.5bb một tay là nhiều" or similar.

### D-6 Medium: screen-reader and keyboard flow
- "Tay tiếp" moves focus to a heading with the same text every time; the new position, stack and cards are not in it.
  Fix: `aria-describedby` on the h2, pointing to the prompt and a text with the two cards.
- After "Bỏ qua" focus falls to BODY. Fix: focus the "Bạn muốn làm gì?" heading. The same is likely for "Vào trang Hôm nay" (same handler, not run).
- From the top it takes 10 Tab presses to reach Fold; the skip link exists, so no change needed.

### D-7 Medium: at 200% text the table is unreadable on a phone
Evidence: `t200-390.png` (all font sizes doubled by script, harsher than some browsers). Seat names, stacks, chips and pot overlap. No sideways scroll. The prompt
repeats position and stack, but not the other stacks. Fix: cap text inside the oval, or switch to a list when text is large.
This is in the shared `SeatOval`, so other tables probably have it too. With 200% browser zoom (640x400) nothing overlaps, but the buttons start at 494, below the screen.

### D-8 Low: right and wrong petals differ by colour only
Evidence: same shape; blue against brown has only 1.79:1 contrast between them. Fix: draw a wrong petal split, like the grade badge.

### D-9 Low: the result says the same for 0 and 4 right
Evidence: `Finish` has two texts. Fix: a middle text for 3-4, and name the hands missed ("Bạn nhầm K7o và Q4o"). "Mất EV" is unexplained here: use "mất chip".

### D-10 Low: copy
- "nên nhìn đẹp mà vẫn thiếu" has no subject: "Tay nhìn đẹp nhưng vẫn chưa đủ."
- "all-in" and "shove" are both used for one action on the same screen; use "all-in" here.
- No way back to the five hands was found on the Hôm nay page after skipping.

### D-11 Low: desktop
At 1280x800 the content ends near 540, leaving the lower third empty, and the footer moves 10px between question and verdict. Fix: a larger table, and a fixed room for `.ov-do`.

## What works
One question, two equal buttons and the cards are on the first screen at all four sizes. The look is its own and restrained. No sideways scroll and no console errors.
Muted text has good contrast, focus is visible, Enter plays through. Reload and switching tab keep the hand. At 768 nothing moves.

## Top 5
1. "Luyện tiếp" deals a hand at once (D-1).
2. Make the verdict fit, so the page never scrolls itself (D-2).
3. Say "năm tay" and what to do, on small phones too (D-4).
4. Keep the missing-options note visible (D-3).
5. Explain the needed percentage and the bb scale (D-5).
