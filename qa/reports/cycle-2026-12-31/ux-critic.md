# cycle-2026-12-31: ux-critic

Site: production https://gto-trainer-hazel.vercel.app (main at e268608), Chromium. Sizes: 1280x800 and 390x844 with touch.
Scripts: `qa/scripts/cycle-2026-12-31/ux-views.cjs` (12 views, overflow, headings), `ux-states.cjs` (drill hand and answer, preflop drill, bot hand, Preflop study, Equity result, Nash result, Soi hand, keyboard focus), `ux-contrast.cjs` (action button and grid label contrast). Screenshots: `qa/reports/cycle-2026-12-31/ux/`.

Not reported again: the items UX-3a is fixing now (Back closes drawer and glossary, scroll on Back, plan bar after Back / Forward, drill settings folded during a hand, touch targets and wording D-9 / D-10 / D-11, ICM table scroll hint).

Limits: after a Playwright full-page screenshot, Chromium stops emulating touch (`pointer: coarse` turns off). So the touch-target list and the "(S)" / "Rê chuột" texts in the 390 runs are not valid evidence. I measured again on a clean touch context: drill buttons are 44px and key hints are hidden on touch, which is correct. There is no Supabase sign-in, no real phone and no screen reader.

Verdict: the look is its own: lacquer black, eggshell inlay, Phudu sign lettering. Nothing in it copies a commercial solver. Contrast passes everywhere I measured. The main problems are hierarchy: in two places the answer sits below a wall of setup or text (D-1, D-2), and the drill verdict gives the same number in three units (D-3).

## Findings

### D-1 HIGH: Preflop 15-60bb study opens with a 560px (1,500px on a phone) "Vì sao xấp xỉ?" text wall above the grid
- Evidence: `study-pre-1280-full.png` (the grid starts at y 1340), `study-pre-390-full.png` (the grid starts at about y 2700 of 3577). On a first visit the answer the player came for is two to four screens down, under nine bullet points of model notes with issue IDs ("Sẽ sửa ở B-49 (và B-44 / B-47)").
- Cause: `src/components/PreflopStudy.tsx:53` `whyOpen: true` (open on the first visit), and the panel is rendered at `:187`, before the result.
- Fix: default `whyOpen: false` and render `#pfs-why` after the result panel. The yellow warning above the grid already has a "Vì sao?" link (`:257` `showWhy`) that opens and scrolls to it. Take the backlog IDs out of player-facing text (move them to `docs/PREFLOP.md`). Give the closed summary a one-line teaser: "Vì sao xấp xỉ? — postflop ước lượng, một người theo, chipEV".

### D-2 HIGH: on a 1280x800 laptop the decision is below the fold in both drills and in Đấu bot
- Evidence: push/fold drill, `pf-answer-1280-full.png`: question at y 710, Shove / Fold at y 870-910, verdict at y 960 to 1310. Đấu bot, `bot-hand-1280.png`: the buttons sit at y 760-800, cut by the window edge, and there is about 100px of empty space between the hero seat and "Preflop, pot 2.5bb". The player scrolls on every hand.
- Overlap: UX-3a folds the drill settings during a hand. Check that the fold also applies on desktop, not only below 560px. If it does, the drill part is solved.
- Fix (bot): `playBot.css:20` `.pb-log { min-height: 6.2em }` and `:14` `.pb-do { min-height: 104px }` reserve space even when empty. Drop the log reservation preflop (`.pb-log:empty { min-height: 0 }`). At >= 900px, put the table and the decision bar in the left column and the "Tổng kết" in the right column below the log, so the buttons come right under the hero seat. Target: buttons above y 700 at 1280x800.
- Fix (drill, if UX-3a stays phone-only): at >= 900px show the seat ring and the cards in the right column next to the question, and move the grid that appears after the answer below the verdict.

### D-3 MEDIUM: the drill verdict gives the same loss in three units, and the bb figure comes last
- Evidence: `pf-answer-390.png`: "Sai T4o: bạn chọn shove; tốt nhất là fold — mất 0.0027% pool = 0.0266 buy-in (≈ 0.59bb chip của bạn)". Below it: "EV shove 0.039% pool = 0.389 buy-in". At Cấp 1 the player thinks in bb. "% pool" is a 4-decimal number that means nothing to them.
- Fix (`DrillFeedback.tsx`): lead with one unit, the one used everywhere else in the app (bb): "Sai — T4o: fold tốt hơn shove 0.59bb". Put "$EV: −0.0266 buy-in (0.0027% pool)" in the EV table, one row, muted. Show the % pool only at Cấp 3+ or under a "Chi tiết ICM" disclosure.

### D-4 MEDIUM: the same stat is written three ways on one screen; "bb/100" means a loss here, a win rate everywhere else
- Evidence: `pf-answer-1280-full.png` session box: "Accuracy 0" (`DrillLevelUi.tsx:48`, toFixed(0)), "Accuracy: 0.0/100" (`DrillStatsLine.tsx:15`), the history table "0.0" (`DrillTab.tsx:677`). "Chuẩn/Ổn" sits next to the English "Accuracy". "81.7bb/100 quyết định" (`DrillStatsLine.tsx:16`) and "bb/100 tay" (`TrainingPlan.tsx:172`) give two different denominators. The plan's weekly table header is a bare "bb/100" (`TrainingPlan.tsx:245`, `focus-tab10-1280.png`). To a poker player bb/100 is a win rate, where higher is better. Here 82 and 325 are losses, so lower is better.
- Fix: one format, `Accuracy 0/100` (integer), everywhere. Rename the loss column to "EV mất /100 QĐ" (header) with the existing `Term id="ev-loss"` tooltip, and use "quyết định" not "tay" in `TrainingPlan.tsx:172`. Optionally colour the value with `--bad-text` when it is above the level target.

### D-5 MEDIUM: orange means "raise" in the action colours, and "in range" in the Range and Equity pickers
- Evidence: `equity-result-390-full.png`, `ranges-390-full.png`: selected hands are `--act-raise` orange, with the legend "Trong range". On Lời giải, orange cells mean Raise 2bb (`study-pre-1280-full.png`). A player who loads "Nạp từ Preflop" into Range sees the same orange with a different meaning.
- Cause: `src/components/RangeGrid.tsx:26` `action ? COLORS[action] : 'var(--act-raise)'`.
- Fix: add a neutral selection token, e.g. `--sel: #D9C9A3` (the eggshell already used for `accent-color`), with `--on-fill` text, and use it when no action is given. Keep the action colours only when a range is loaded from a solution with a known action.

### D-6 MEDIUM: on a phone the Nash multiway table is cut at the right with no hint
- Evidence: `nash-result-390-full.png`: the column "BB call % vs vị trí này" is clipped mid-word ("B… call %… vs v… trí nà…"), and the values are clipped too ("15.1", "18.3"…). This is not the ICM table UX-3a is fixing, but it needs the same pattern.
- Fix: reuse the UX-3a scroll hint on this table, and shorten the headers at <= 560px: "Shove", "P(fold tới)", "BB call". The table then fits in 358px without scrolling: 8 columns of about 44px.

### D-7 MEDIUM: Nash, Range, Equity and ICM still have no view title (UX-3 D-6, not in UX-3a)
- Evidence: the `ux-views.cjs` output: nash has `heads: ["H1 NƯỚC CHUẨN"]` only; ranges, equity and icm start at h3. Once the intro is dismissed, a screen-reader user, or anyone who arrives from Back, lands on bare controls.
- Fix: as proposed in UX-3: `<h2>` "Bảng push/fold", "Vẽ và lưu range", "Tính equity", "Tính ICM", plus `document.title`. Keep it in the backlog if it is not already there.

### D-8 LOW: keyboard shortcuts for the same action differ between the drill and the bot table
- Evidence: preflop drill "3-bet 8bb (R)", "All-in 39bb (A)" (`PreflopDrill.tsx:384`, `ACTION_KEYS`). Đấu bot "Raise 2.2bb (2)", "3-bet 9bb (3)", "All-in 39bb (4)" (`PlayTable.tsx:26`, index fallback `i + 1`). A keyboard player trained on R / A hits the wrong button in the bot game.
- Fix: in `PlayTable.tsx:26` add `allin: 'A'`, and give the first raise / bet `R`. Use digits only for the extra sizes. Check that the digit and letter sets never collide with C (check / call) or F.

### D-9 LOW: the Fold button is brown, while fold cells in every grid are slate
- Evidence: `pre-hand-390.png` Fold button `rgb(44,34,28)` (= `--cell`). Fold cells and legend are `--act-fold #2b3642` (`styles.css:12`, `:128`). The other three actions match their grid colours. `docs/DESIGN-TOKENS.md:21` defines `--act-fold` for "fold".
- Fix: `button.pfd-fold, .dr-actions button.fold { background: var(--act-fold); border-color: #44515f; }`. Contrast of `--text` on #2b3642 is about 11:1, still AA.

### D-10 LOW: Range on a phone, the brush comes after the grid
- Evidence: `ranges-390-full.png`: the 13x13 grid is first, then "Nạp range giải đấu", then "Cọ tô 100/75/50/25/0%". To paint at 50%, the player scrolls down past the grid to pick the brush and back up to paint. The grid also sits outside any panel, unlike every other view.
- Fix: at <= 560px, order brush, grid, text box, load / saved. Put the brush in a sticky one-line row above the grid (`position: sticky; top: 0`) and wrap the grid in `.panel`.

### D-11 LOW: Nash needs a "Giải" click, Lời giải solves on its own
- Evidence: `nash-1280.png` shows a faint placeholder grid and "Kết quả sẽ hiện ở đây sau khi giải" until the small textured "Giải" button is pressed. The answer then comes from cache in under a second (726 ms). Lời giải shows its result at once with the same inputs.
- Fix: solve automatically on first open and when an input changes (debounced, as Lời giải does). Keep "Giải" only for the long ICM / FGS runs, labelled "Giải lại".

### Checked and fine
- No horizontal page scroll at 390 or 1280 in any of the 12 views. No page errors.
- Action button contrast with `--on-fill` text: Call 5.41:1, Raise / 3-bet 8.22:1, All-in 6.05:1, Fold 12.6:1. Grid labels sit on a 72% dark pill. All pass AA.
- The action palette is Okabe-Ito (colour-blind safe), and every coloured cell or button also carries a text label. Mixed cells use hatching plus a number.
- Focus ring: 2px white, visible on the eggshell primary (`focus-tab10-1280.png`). After an answer, focus goes to "Tiếp".
- On real touch emulation, key hints are hidden and drill buttons are 44px (`styles.css:297-298`).
- Empty and disabled states give a reason: Soi hand "Tải file hoặc dán hand để bắt đầu", Ôn lại "Chưa có tay nào cần ôn…", Điểm yếu "Chưa đủ dữ liệu…".
- Identity: lacquer and eggshell inlay, the header strip and the shop-sign logo are distinctive and used the same way throughout.

## Top 5 design improvements
1. Put the answer first: close "Vì sao xấp xỉ?" by default and move it below the Preflop grid (D-1).
2. Keep the decision above the fold on a laptop in the drills and the bot table (D-2).
3. A verdict in one unit, bb, with $EV and % pool as detail (D-3). One format for Accuracy and the EV-loss rate (D-4).
4. Colour means action only: a neutral selection colour in the Range and Equity pickers (D-5), and Fold in `--act-fold` (D-9).
5. Finish the phone pass: Nash table headers and scroll hint (D-6), brush before grid in Range (D-10), and titles on the four Tra cứu views (D-7).
