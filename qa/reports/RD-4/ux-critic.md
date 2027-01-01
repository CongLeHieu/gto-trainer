# RD-4 UX review: page "Hôm nay"

Build at localhost:4180, 360x640, 390x844, 768x1024, 1280x800. Screenshots: `/tmp/ux4/<state>-<width>.png`
(states new, five, leak, step2, bots, over), `t200-*.png` (doubled font sizes), `focus.png`.
Histories other than "new" and "five" are seeded (artificial). Signed-in states, including the load error, were not rendered:
this build has no Supabase, so D-5 comes from the code only. No real screen reader was used (names and roles read from the DOM).

## Findings

**D-1 (major) The leak is stated as fact when the data is thin.** In `leak` the top says "Bạn hay mất EV nhất ở Open shove · 10–15bb";
the panel below says of the same leak "ít dữ liệu, chưa chắc chắn" (12 hands). `Now` uses `leak.few` only to hide the direction.
Fix (`TrainingPlan.tsx`, `Now`): when `leak.few`, "Có vẻ bạn hay mất EV nhất ở X (mới N tay, chưa chắc chắn)."

**D-2 (major) From the first hand until a leak is found, the top says nothing about where EV is lost.** `fresh` is `n === 0`, so the
promise disappears after one answer (`five-390`: 4 wrong of 5, no word about it). After 15 hands a leak may still be missing
(a group needs 8 hands with 2 mistakes), so "Đi 15 nước đầu tiên, app sẽ tìm ra" also promises too much.
Fix: without a leak and n > 0: "Chưa đủ tay để thấy chỗ bạn hay mất EV nhất. Cứ đi tiếp." New: "Luyện vài bài đầu, app sẽ dần chỉ ra chỗ bạn hay mất EV nhất."
When n is large and there is still no leak: "Chưa thấy chỗ nào mất EV rõ rệt."

**D-3 (medium) Leak and exercise look linked but often are not.** `leak`: leak Open shove 10–15bb, button opens "Ôn 4 tay từng sai".
`step2`: leak is Push/fold, button opens Preflop. The leak is live, the plan is fixed for the day.
Fix: put the exercise directly above the button as the strong line and the leak after it as the secondary line. If the exercise is that leak, use one
sentence: "Bài 2/3: luyện đúng chỗ bạn mất EV nhất, …" (otherwise the same label shows twice).

**D-4 (medium) Same thing offered three times.** In `bots` the main button "Chơi với bot" sits directly above the row "Chơi với bot", and the
plan has it again. The three `Ways` rows also repeat the navigation and push the plan to y=859–882 at 390x844, under the bar.
Fix: move `Ways` below the plan (or show it only to newcomers), and drop its bot row when the main button is the bot.

**D-5 (medium, from code) Load error removes the whole page.** `st.err` returns only a panel with "Thử lại": no way to practise, and the heading is
"Kế hoạch luyện" while the page is "Hôm nay". Fix: keep `Ways` and a button to Push/fold under the error, heading "Hôm nay", "Thử lại" as primary.

**D-6 (medium) A finished day looks unfinished.** Bot petals are outlines only (`over-390`), so 5/5 is paler than 5/15, and the results of the
day's drills are gone from the top. Fix: fill finished bot petals with a light blue (`--range` or `--tint`; not graded, so no paint stroke), and add one line in `over`, e.g. "Hôm nay: 11/15 nước đúng".

**D-7 (medium) "Hơi lệch" is counted and read as "sai".** `stepMarks` uses `isGood`, so an inaccuracy gets the cracked brown petal and the
label "4 nước sai", while the leak panel says "lệch hoặc sai". Fix: aria text "N nước lệch hoặc sai"; better, a third mark in `--warn` without the crack.

**D-8 (low) Empty petals are faint:** 1.95:1 on the plate (`--border-input` at opacity .55). The count says the same in text, so nothing is lost.
Fix: opacity .9 or more, or drop it, for the 3:1 of the tokens.

**D-9 (low) Copy and wrapping.** "nước" in the ring and "tay" in the line under it count the same thing: use one ("tay"; "ván" for the bot).
"Open / shove" breaks inside the name on every width, also at 1280 where there is room; "10–/15bb" breaks in the plan list.
Fix: non-breaking space in "Open shove", `white-space: nowrap` on the stack range, no `balance` from 760px.

**D-10 (low) 200 % text:** the page itself reflows without sideways scroll, but the bottom-bar labels overlap (`t200-390`). That is `MainNav`, outside this scope.

## What works

- One filled button per state; visible without scrolling in every state at all four sizes (lowest: bottom edge 520 of 583 at 360x640).
- No horizontal scroll. Keyboard order follows the page and focus is visible; after "Về kế hoạch" focus lands on "Đi tiếp".
- Right and wrong differ by the crack, not only by colour (the two fills are 1.79:1 against each other). Muted text 5.98:1 on the ground.
- The plate is the page's own look: simple, one blue, no clone of a known tool. With 4 or 5 petals it looks sparse but keeps its shape.

## Top 5 design improvements

1. Say when the leak is uncertain (D-1).
2. Always have a line about the leak, also before there is one (D-2).
3. Exercise first and next to the button, leak second (D-3).
4. Plan above the other ways in, no repeated bot entry (D-4).
5. A finished plate that looks finished, with the day's result (D-6).
