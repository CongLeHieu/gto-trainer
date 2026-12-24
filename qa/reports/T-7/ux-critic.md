# UX critic — T-7 "Chơi cả giải" (TourneyRun)

Build: local `dist/` (fresh), `vite preview --port 4175`, Playwright, 1280x800 and 390x844.
Screenshots: `qa/reports/T-7/ux/` (`d-*` desktop, `m-*` phone): 01 setup, 02 loading, 03 prompt, 04 feedback, 05 auto-played hand, 06 finish, 07 mid-run.
I played two full runs with the keyboard only (S/F, then Space). Desktop: busted 16th of 1,000 after 194 hands. Phone: busted 93rd after 54 hands. No console errors. No horizontal scroll at 390px (scrollWidth 390 in every state).

Overall: the view follows the "Nước Chuẩn" lacquer look (panels, crackle primary button, seat tiles, grade chips) and fits next to the other drills. The problems are about state and layout clarity: after you answer, the screen shows two different hand numbers and the old question; the call button uses the wrong action colour; the finish summary sits at the bottom of the panel; and the setup form skips the drill config styles.

## Findings

### U-1 (High): after answering, the run header and the hand show different hand numbers, and the old question stays up
Screenshots: d-04-feedback0.png (header "Ván 2 … lên blind sau 19 ván", hand "Ván 1"), m-04-feedback0.png ("Ván 4" vs "Ván 3").
- `TourneyRun.tsx:305` `RunHeader` shows `run.no + 1`. `answer()` commits the next state before the user has read the result, so the header has already moved on.
- `TourneyRun.tsx:357` keeps showing "UTG shove 9.8bb. Call hay fold?" after the hand is resolved, and on auto-played hands too (d-06: "CO shove 99.3bb. Call hay fold?" under a hand the model played).
Fix:
- While `cur` is on screen, render the header from `cur.from` (the state the hand was dealt from), e.g. `<RunHeader run={cur && !run.finish ? cur.from : run} />`. Or show the header line only for the next hand, and only once `cur.res` is set.
- Hide the prompt once the hand is resolved or auto-played: `{node && !res && !s.auto && <p className="dr-prompt">…`. On auto hands, replace it with the auto note.
- Remove the duplicate line `Ván N · 8-max · ICM` (`:344`). The header already says this. Keep only `tableLabel(n)` as a caption if needed.

### U-2 (High): the Call button uses the all-in colour (pink), unlike the push/fold drill
Screenshot: d-03-prompt.png ("Call (C)" pink). `TourneyRun.tsx:361` always uses `pfd-act pfd-allin`. The push/fold drill (`DrillRun.tsx:580`) uses `dr-play dr-play-${word}`, so Call gets `--act-call` there. Colour meaning should be the same across the Trainer views.
Fix: `className={\`dr-play dr-play-${word}\` + (chosen ? …)}` and fold `dr-act-fold`. Also add `aria-pressed={score ? score.action === x : undefined}` as DrillRun does, so screen readers get the chosen answer and not just an outline colour.

### U-3 (High): the finish summary is buried below the last hand; "Giải mới" wipes everything at once
Screenshots: d-06-finish.png, m-06-finish.png.
- `Finish` (`:224`) renders after the HandView, below the cards, the auto note and the result line. On desktop the headline "Bị loại ở hạng 16/1.000 — nhận 5.48 buy-in" sits halfway down the panel at the same size as body text.
- `abandon()` on "Giải mới" (`:228`) deletes the run, its decision table and its log with no confirmation. It is the only action on the finish screen, so the summary cannot be reviewed again.
- Focus does not move to the result. A keyboard user stays on the old hand group, and Space does nothing (`:196` blocks it when `run.finish`).
- On the phone run the final hand was not shown at all (m-06): `cur` is not persisted, so after a reload, or on this path, the finish card appears without the hand that ended the run.
Fix:
- Render `<Finish>` above the HandView. Give it an `h3` ("Kết thúc giải") and a large headline (`.tr-finish .tr-place { font-size: 22px; font-weight: 700; color: var(--brand) }`). Call `focus()` on it when it mounts (`tabIndex={-1}`).
- Add a short stats row: hands played, decisions, best/correct %, EV lost (bb and buy-ins), ITM yes/no, prize.
- Add two buttons: "Chơi lại cùng thiết lập" (primary; calls `start(settings, run.config)`) and "Đổi thiết lập" (goes back to Setup). Map Space/Enter to the primary button on the finish screen.
- Persist the last shown hand (its plan number and the `res` log lines are already in `run.log`). On finish, show at least the bust hand's log line in the finish card.

### U-4 (Medium): the hand disappears between hands, so the layout jumps (worst with ICM, where each hand takes seconds)
Screenshot: d-02-loading.png (the panel collapses to the header plus one muted line). `next()` (`:239`) sets `cur: null` before `advance()`, so the `pfd-busy` dimming at `:343` never applies to the next hand. The preflop drill (QA B-45 U-1) keeps the previous hand dimmed while the next one loads.
Fix: in `next()`, keep `cur` and set `loading: true`. Replace `cur` only when `advance()` stores the new hand. The existing `busy` prop then dims the old hand and disables its buttons. Give the loading line a fixed spot under the header (`min-height`) and a small spinner or ellipsis animation that respects `prefers-reduced-motion`.

### U-5 (Medium): number formats mix locales: "1.000 người" next to "1.296 buy-in" and "15.3bb"
Screenshots: d-06-finish.png ("Bị loại ở hạng 16/1.000 — nhận 5.48 buy-in", "6.52bb · 1.296 buy-in"), d-04 ("0.058 buy-in").
Counts use `toLocaleString('vi-VN')` (the dot is a thousands separator), but bb and buy-in values use `toFixed` (the dot is a decimal point). "1.296 buy-in" reads as 1,296 buy-ins to a Vietnamese reader. The app header chip shows "1,000 người", so the app itself is inconsistent.
Fix: pick one convention for the whole app. Poker players read "15.3bb" naturally, so the least disruptive choice is English-style grouping for counts: replace `toLocaleString('vi-VN')` in TourneyRun (`:261,291,305,395`) with a shared `fmtCount = (n) => n.toLocaleString('en-US')`. Also show buy-in values to 2 decimals in summaries (`1.30 buy-in`) and keep 3 decimals only in the table.

### U-6 (Medium): the setup form does not use `.dr-config`, so the fieldset is unstyled and touch targets are small
Screenshots: d-01-setup.png (radios wrap in the middle of a label: "Luôn ICM (chậm hơn khi còn / nhiều người)"), m-01-setup.png.
`.tr-run-config` (`tourneyRun.css:2`) does not get the rules at `styles.css:225-230`: branded fieldset, one nowrap item per label, `min-height: 32px`, 40px plus 20px inputs on coarse pointers. Measured: radios and checkbox are 13x13, "Thiết lập giải" is 86x19, and selects are 32px tall.
Fix: `<div className="tr-run-config dr-config">` (or copy the rules). Add `label { white-space: nowrap }` inside the fieldset. Put the autoFold checkbox in its own row and move its parenthetical to a `muted` hint below. Put "Thiết lập giải" on its own line as a normal button (`button.link` inside `.pf-settings` breaks oddly on desktop).

### U-7 (Medium): seat cards and boards are plain text with no suit colours or spacing
Screenshots: d-04 ("K♦ J♦" and "Q♥ A♥" in seat colour), log "board 6♥5♣9♣9♥6♠".
`cardText` (`:388`) drops the four-colour deck that `Card` uses (`styles.css:113`). Boards run together with no spaces, and ♥ and ♦ look the same at 12px.
Fix: render seat cards as `<span className={'tr-c s'+suit}>`, using the same colours as `.card.sN` with lighter shades for the dark background (e.g. `#3fb950 / #58a6ff / #ff7b72 / var(--text)`). Join board cards with a thin space. Put the board in its own `<span className="tr-board">` with `white-space: nowrap`.

### U-8 (Medium): the decision table is cramped on desktop and has no labels on the phone
Screenshots: d-06 ("Tốt nhất" header wraps onto two lines; "0.42 · 0.058 BI" wraps), m-06 (each row is a run like "3 · LJ · 15bb · Gặp shove của UTG (8bb) · KQo · fold · fold · Best 0.00"; you cannot tell which "fold" is yours and which is best).
The mobile card layout shared at `styles.css:249-254` hides `thead` and gives no labels.
Fix:
- Merge the two action columns into one: "Bạn → tốt nhất" (`fold → call`). When they match, show `call ✓`. This also frees width.
- Add `th { white-space: nowrap }` (as `.pfd-session th`).
- On mobile, add `data-label` to the action and EV cells and `td[data-label]::before { content: attr(data-label) ': ' }`, or for this table render line 2 as "Bạn fold, tốt nhất call · EV mất 0.42bb".
- Highlight mistake and blunder rows with a left border in the grade colour.

### U-9 (Medium): the hero is mostly a spectator, and the side panel does not show that
Screenshot: d-06 ("Tay mô hình chơi thay hoặc bạn không phải quyết định: 173" against 21 decisions in 194 hands). Once the hero goes above 20bb (trail "15 → 22.7 → 40.2 …"), most hands are auto-played. Each auto hand the hero is in still needs a Space press, and nothing marks it as unscored except a muted line (d-05).
Fix:
- Show the auto hand with a visible "Tự chơi — không chấm" chip (`.dr-grade`-style, muted colour) next to the hand title, not as a muted paragraph after the cards.
- Add a setting or toggle "Chỉ dừng ở quyết định của tôi" that skips auto hands straight to the log.
- Rewrite the count line: "21 quyết định được chấm · 173 ván tự chơi/không phải quyết định".
- Render the stack trail as small chips or a tiny bar sparkline labelled "Stack theo mức".
(Product owner: the >20bb auto-play rate is a scope question. I flag it here only for its UX effect.)

### U-10 (Medium): screen reader experience: the header announces too much, and the prompt is not linked to focus
- `RunHeader` has `aria-live="polite"` (`:304`). The whole long sentence is re-announced on every state change, including each hand played without the hero while `advance()` loops. That is very noisy.
- On a new hand, focus moves to the `role="group" aria-label="Ván N"` (`:343`), so a screen reader says only "Ván 3, nhóm". The question and the hero's cards are not read.
Fix:
- Remove `aria-live` from the header. Announce only the key changes (level up, bubble, ITM, bust) in one visually hidden `role="status"` line.
- Give the prompt an id and set `aria-describedby={promptId}` on the group.
- Give the hand an accessible name such as `aria-label={\`Bài của bạn ${hand}\`}` on `.hand`.

### U-11 (Low): folded seats fall below AA contrast
`.dr-seat.dr-fold { opacity: .55 }` (`styles.css:184`, shared). The "fold" label, `--muted` on `--cell`, comes out at about 2.6:1 after opacity (5.65:1 without it), and the stack figure at about 5:1. The rule is shared, so fixing it improves every drill.
Fix: drop the opacity. Use `.dr-seat.dr-fold { background: transparent; border-style: dashed; } .dr-seat.dr-fold b, .dr-seat.dr-fold span:not(.dr-act) { color: var(--muted); }`. Text stays at 5.6:1 or better, and the seat still reads as "out of the hand" without relying on colour.

### U-12 (Low): Vietnamese copy fixes
- `:291-292` setup preview says "ICM từ khi còn ≤ 225 người" when the run starts with 165 left, which contradicts the Auto label "chipEV xa vùng tiền". Make it conditional: `preview.playersLeft <= icmFrom ? ' Đã ở vùng ICM ngay từ đầu.' : \` Chuyển sang ICM khi còn ≤ ${icmFrom} người.\``.
- `:305` "Mức 1 (blind ×1 so với đầu)" is awkward. Use "Mức 1 · blind ×1.00", and drop the multiplier at level 1.
- `:376` the sentence starts lowercase: "fold là lựa chọn tốt nhất với KQo." Use "Fold là lựa chọn tốt nhất với KQo." (capitalize `decision.action`) or "Đúng: fold là …".
- `:412` "Tay mô hình chơi thay hoặc bạn không phải quyết định" — see U-9.
- `:287` "Tự fold tay rõ ràng (solver không bao giờ chơi, fold hơn ≥ 1bb)" → "Tự fold tay rác" plus a hint underneath: "Tay solver không bao giờ chơi và fold hơn ít nhất 1bb sẽ được fold tự động, không chấm."
- `:395` the satellite text "Có vé (còn N người, mọi người đều có vé)" → "Có vé! Giải dừng khi còn N người — tất cả đều có vé."
- Grade labels (Best/Correct/Mistake…) and poker terms (shove, call, ICM, bubble, buy-in) are in English, which matches the rest of the app. Keep them.

### U-13 (Low): smaller keyboard and layout items
- `:202` "A" also triggers shove/call but is not shown on the button. Either show it ("Shove (S/A)") or drop it.
- `:383` "Ván tiếp" sits on its own row, while the push/fold drill puts "Tiếp" inline with the answer buttons (`DrillRun.tsx:586`). Use the same placement in both views so muscle memory carries over.
- "Bỏ giải này" uses `window.confirm` and sits right under the action buttons (d-03). It is a destructive action close to Fold on the phone. Move it to the bottom of the side panel or into a `details` menu. Style it `button.danger`.
- The side panel log (`.tr-log`) bolds the list numbers of hero rows too. Two entries per hand share the same number ("1." twice, d-04), which looks like a bug. Group them per hand, `<li value={no}>hand text<br><span class="muted">2 người bị loại ở bàn khác</span></li>`, or print elimination lines without a number.
- Phone: the view switch wraps "Chơi cả giải" onto a second line (m-01). Shorten labels on narrow screens ("Push/fold", "Preflop", "Cả giải") or let the row scroll like the main tab strip.

## What works
- The theme matches the brand: lacquer panels, crackle primary, the same seat tiles and grade chips as the drills. It has its own look and does not copy any commercial tool.
- Focus moves to the hand on deal and to "Ván tiếp" after answering. The full keyboard flow (S/C/F, Space) works.
- No horizontal scroll at 390px. On coarse pointers the action buttons get 44px through the shared rule.
- The PKO warning and the honesty notes ("Kết quả thực tế phụ thuộc nhiều vào may rủi; EV mất mới đo kỹ năng", the model limits in `details`) are clear and correctly hedged.
- The next hand is solved while you read the result, so chipEV hands feel instant.

## Top 5 design improvements
1. U-1: keep the run header in sync with the hand on screen, and remove the stale "Call hay fold?" after the answer and on auto hands.
2. U-3: put the finish summary on top as a focused hero card with a stats row and "Chơi lại cùng thiết lập", and don't wipe the run on a single click.
3. U-2 + U-7: use the same action colour semantics as the push/fold drill (Call = `--act-call`) and four-colour, spaced card text in seats and log.
4. U-4: keep the previous hand dimmed while the next one solves instead of collapsing the panel.
5. U-5 + U-8: one number format app-wide ("1.296 buy-in" must not look like 1,296), and a decision table that reads on the phone ("Bạn → tốt nhất" merged column with labels).
