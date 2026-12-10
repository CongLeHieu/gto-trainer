# Dogfood: production (https://gto-trainer-hazel.vercel.app), 2026-12-10

Method: headless Chromium (Playwright). Desktop 1280x800 and phone 390x844 (isMobile, touch). Not signed in. Screenshots are in this folder.
Volume: **about 115 drill decisions** in total.
- Persona A: 15 bubble/ICM, 12 FT/PKO, 13 ITM with RNG and a 5 s timebank, 4 re-drills, 10 satellite bubble, 8 at Level 4, plus 8 timing hands.
- Persona B: 22 at Level 1 on mobile.
- Also covered: all tabs, the Study push/fold and Preflop 15–60bb nodes, Push/Fold multi, HU and Nash chart, ICM, Equity and Ranges.
- No console errors or page errors appeared in any run.

## Personas

### (a) Mid-stakes GG MTT grinder (short stack and ICM)
- **Goal:** set up PKO, satellite and final table (FT) spots with real per-seat stacks, then drill ICM and bubble spots and review leaks.
- **Achieved:** partly.
- **Satisfaction:** 6/10.
- **What works:**
  - The settings drawer is rich: formats, payouts, stage, per-seat stacks and bounties.
  - Drill feedback is very good: EV per action, equity vs the range needed, bubble factor, the villain range with the hand outlined, and a "% pool / buy-in" conversion.
  - The session report, broken down by stage, position and stack, plus "Drill lại N lỗi này", is exactly the right workflow.
  - The ICM calculator with per-seat stacks and bounties works for FTs.
- **Top frustrations:**
  - The drill ignores the per-seat FT stacks and bounties from the settings.
  - Satellite drills never create the "safe big stack" spot, which is the key satellite lesson.
  - The default PKO push/fold chart says "shove any two cards from UTG".
  - Preflop 15–60bb has some ranges that look wrong (BTN folds suited connectors) and has no ICM or bounty.
  - There is no drill for 15–60bb spots.
  - Bubble hands sometimes take 2–4 s to deal.

### (b) Recreational live-tournament player, new to GTO
- **Goal:** on the phone, learn when to shove short and stop punting. Play 20+ hands and understand the feedback.
- **Achieved:** partly.
- **Satisfaction:** 5/10.
- **What works:** Level 1 is easy to start, and the feedback line ("Blunder 98s: bạn chọn fold; tốt nhất là shove — mất 1.03bb") plus the range grid with the hand outlined is understandable.
- **Top frustrations:**
  - The screen is a wall of dense Vietnamese text about convergence, RNG and EV formulas before you can start.
  - "Accuracy", "Best/Correct" and "bb tương đương" are not explained simply.
  - On the phone the situation line is scrolled out of view, the report table forces sideways scrolling, and the ICM $EV column is hidden.
  - The keyboard hints "(S) (F) (Space)" mean nothing on a phone.
  - The setup is unrealistic for a live player: "Đầu giải, còn 1.000/1.000 người" with 5–15bb stacks.

## Findings

### U-1: The final-table drill ignores per-seat stacks and bounties from Thiết lập giải
- **Type / severity:** bug (or a missing link), high.
- **Steps:**
  1. Open ⚙, set Giai đoạn = Bàn cuối.
  2. Set Stack từng ghế = `45, 12, 28, 8, 60, 19, 33, 15`, Bounty từng ghế = `3,1,2,1,5,1.5,2,1`, hero = 4, button = 2, then Lưu.
  3. Trainer → Độ khó Tự chọn → Bàn cuối → Bắt đầu drill.
- **Observed:** seats get random 5–15bb stacks and random bounties (6.5×, 21.25×, 12×…), and the configuration still says "5–15bb".
- **Expected:**
  - The drawer says "Mọi công cụ (ICM, solver, study, drill) sẽ dùng thiết lập này", so I expected to drill *my* final table.
  - The drill stage (Đầu giải) also differs from the settings stage (Giữa giải) by default.
- **Screenshots:** 08-settings-FT-perseat.png, 11-drill-FT-PKO.png

### U-2: The default Push/Fold 8–9 người solve with ICM + PKO gives "UTG shove 100%, BB call 75.9%"
- **Type / severity:** content, high.
- **Steps:** open the Push/Fold tab with default settings (GG PKO, mid stage, 10bb), choose ICM, tick Tính bounty PKO, then Solve.
- **Observed:**
  - Every position shoves any two cards.
  - "Bounty ≈ 15bb (= 150% stack hiệu dụng)".
  - A yellow warning explains why, but this is still the out-of-the-box result.
- **Expected:**
  - A believable mid-stage PKO chart.
  - A starting bounty worth 150% of a 10bb stack at mid stage does not match how real GG PKOs feel.
  - A rec user would take "shove ATC" as advice.
- **Screenshot:** 25-pushfold-multi-ICM-PKO.png

### U-3: Satellite drills never create spots where you are safe or have a big stack
- **Type / severity:** content, high.
- **Steps:**
  1. Set Satellite, 100 runners, 10 seats, Bubble (11 left, average stack 28bb).
  2. Drill with ICM and stacks 5–20bb.
- **Observed:**
  - Hero is always shorter than average, so every answer is "shove almost anything": 42o UTG 10.5bb = Mistake to fold, T5o and 87o = Blunder to fold.
  - Push/Fold with equal 10bb stacks gives 99.8% shove and 0.5% call.
- **Expected:**
  - The main satellite lesson is "big or safe stack folds AA". The drill's stack range should include stacks around and above average, plus a "ghế an toàn" scenario.
  - Also confusing: "EV call − fold −34.80bb" when only 15bb is at risk. The ICM-to-bb conversion needs a short explanation.
- **Screenshots:** 30-satellite-bubble-settings.png, 31-drill-satellite-bubble.png, 32-pushfold-satellite-bubble.png

### U-4: Preflop 15–60bb ranges that look wrong
- **Type / severity:** content, high.
- **Observed:**
  - **BTN RFI 25bb:** folds 98s, 87s, 76s, 65s, 54s, T7s and T9o, but opens Q8o, K3o/K2o, Q5s and J9o, and jams 22 at 100%. Any commercial chart opens suited connectors on the BTN at 25bb.
  - **BB vs BTN 25bb:** T7s jams 98% (EV +0.50 vs call +0.39), and "3-bet 0.0%".
  - **SB vs BTN 40bb:** All-in 16%, which looks far too high at 40bb.
  - **Default nodes:** "Gặp open raise" defaults to UTG+1 vs UTG, and "Gặp open all-in" defaults to an empty node ("UTG gần như không open all-in ở 25bb").
- **Mitigation already in the UI:** the "xấp xỉ" badges and the "Vì sao xấp xỉ?" section honestly explain the flat-call and realization model.
- **Expected:** suited connectors in BTN ranges, and useful default nodes (BB vs BTN, BB vs SB jam).
- **Screenshots:** 18-preflop-study.png, 20-preflop-facing-open.png, 21-preflop-facing-jam.png, 22-BB-vs-BTN-25.png, 23-SB-vs-BTN-40.png

### U-5: Space as the next-hand shortcut toggles a focused checkbox instead
- **Type / severity:** bug, medium.
- **Steps:**
  1. During a drill, expand Cấu hình.
  2. Tick Chế độ tốc độ and choose timebank 5 giây.
  3. Press Space for the next hand.
- **Observed:** Space unticked "Chế độ tốc độ" (focus was on the control), and no new hand was dealt.
- **Expected:** the drill shortcuts (S/F/C/Space) work whenever a hand is on screen, or focus returns to the drill.
- **Screenshot:** 12-drill-RNG-timebank.png (checkbox unticked, with focus ring)

### U-6: Phone layout problems
- **Type / severity:** visual, medium.
- **Observed:**
  - **(a)** The session report's "lỗi nặng nhất" table makes the page 535px wide at a 390px viewport, so the whole page scrolls sideways (43-m-session-report.png).
  - **(b)** In the ICM tab, the $EV (% pool / buy-in) columns are hidden off-screen in a scroll area with no hint. The main output is invisible (49-m-icm.png).
  - **(c)** At drill start the page is scrolled so the cards and buttons show, but the seat list and the "Mọi người fold tới bạn ở BTN (6.5bb…)" line are above the fold (41-m-drill-hand.png).
  - **(d)** Keyboard hints "(S) (F) (Space)" are shown on touch devices.
  - **(e)** The 6 tabs wrap onto 4 rows and the header takes about 300px.

### U-7: Header shifts when "Đã lưu trên máy này" appears
- **Type / severity:** visual, low.
- **Observed:** after the first saved decision the badge appears and the desktop tab bar re-wraps from 2 rows to 3, so content jumps about 40px.
- **Screenshots:** 11-drill-FT-PKO.png vs 04-drill-hand.png

### U-8: Unrealistic default and level drill context
- **Type / severity:** content, medium.
- **Observed:**
  - Level 1–4 and the default drill use "Đầu giải (early) · còn 1.000/1.000 người" with every seat at 5–15bb under chipEV, and Level 4 "Chuyên gia" is still early-stage chipEV.
  - FT PKO drill: "1× bounty ≈ 0.33bb" next to bounties like 21.25×.
- **Expected:** levels that move through stages (mid, bubble, FT), and realistic stack and bounty distributions.
- **Screenshots:** 04-drill-hand.png, 11-drill-FT-PKO.png, 33-drill-level4.png

### U-9: Slow deals at bubble with a large field
- **Type / severity:** performance, medium.
- **Steps:** Tự chọn, Bubble, ICM, call + shove, 5–20bb, default 1,000-player field.
- **Observed:**
  - In the first run, each next hand took **3.3–4.8 s** (15 hands in 72 s).
  - Re-measured: 3.8 s, 0.01, 0.01, 1.8 s, 0.01, 0.01, 2.8 s.
  - Under the same conditions, ITM and FT were about 0.01–0.8 s, early chipEV about 1.3 s for the first hand, and the satellite first hand 1.8 s.
- **Expected:** under 0.5 s per hand. It feels laggy in fast drills, and the timebank does not start until the hand appears.

### U-10: ICM tab, outside-table field groups give inconsistent $EV
- **Type / severity:** bug or content, medium.
- **Steps:** open ICM with the defaults (1,000 runners, 500 left, 40bb average).
- **Observed:**
  - "Ngoài bàn, nhóm vừa (×221, 33.7bb) … $EV 0.253% = 1.26 buy-in" and "nhóm lớn (×123, 81.9bb) … 0.253% = 1.26 buy-in".
  - Meanwhile a 40bb seat at the table = 1.01 buy-in.
  - So a 33.7bb stack is worth more than a 40bb stack, and the same as an 82bb stack. This is a side effect of merging groups, but it is displayed as if real.
- **Expected:** monotonic values, or hide or flag the merged rows.
- **Screenshot:** 03-tab-ICM.png

### U-11: Equity tab error messages are in English
- **Type / severity:** content/copy, low.
- **Observed:** "Could not deal: ranges conflict with board/dead cards" and "Cannot parse token: foo", while the rest of the UI is Vietnamese.
- **Screenshot:** 28b-equity-invalid.png

### U-12: Contradictory drill explanation copy
- **Type / severity:** content/copy, low.
- **Observed:**
  - 55 vs UTG shove: "Equity 46.4%; cần ≈ 46.4% … → không đủ" while the solver calls 75% and the hand is graded Best.
  - KQs on a pure hand still shows "RNG: 67 (tay hỗn hợp: …)" before acting.
  - "4 lỗi nặng nhất" lists 55 with an EV loss of 0.00bb as a "heavy mistake" (because it was a timeout).

### U-13: Too much text for new players
- **Type / severity:** friction, medium.
- **Observed:**
  - The drill card shows about 6 dense paragraphs before the Start button (hội tụ solver, RNG, Accuracy formula, bậc chấm).
  - "bb tương đương, chip của bạn", "% pool", "bubble factor" and "exploitability" appear without a beginner mode.
- **Screenshot:** 00-home.png
- **Expected:** a short intro plus a collapsible "Chi tiết" section, and tooltips for the terms.

### U-14: Cash/legacy content inside a tournament app
- **Type / severity:** friction, low.
- **Observed:**
  - Trainer → "Preflop RFI (cash, cũ)" and the Ranges tab both use 6-max 100bb cash RFI presets (UTG/HJ/CO/BTN/SB) while the app is set to 8-max BB-ante MTT.
  - HU push/fold says "không có ante".
- **Screenshots:** 29-ranges.png, 51-m-rfi-cash.png, 26-pushfold-HU.png

### U-15: Missing features I expected as a grinder
- **Type / severity:** missing-feature, medium/high.
- **Observed:**
  - There is no drill for 15–60bb spots (open, facing open, facing jam). It is Study only.
  - Preflop 15–60bb has no ICM or bounty ("chipEV, chưa tính ICM / bounty").
  - The drill has no "play my FT from settings" mode, and no spot builder (choose position, stacks and action, then drill).
  - There is no hand-history import, leak tracking across sessions beyond per-session tables, or postflop.
  - There is no FGS.
  - SB limp is missing in the preflop solver, although settings offer "Limp hoặc raise".

### U-16: Study "Theo thiết lập (ghế 4: BB → SB)" is confusing
- **Type / severity:** friction, low.
- **Steps:** set hero seat = BB, then Study → Open shove.
- **Observed:** hero silently becomes SB with the SB's 28bb stack in the title, while the line above says "stack hiệu dụng 8bb".
- **Screenshot:** 09-study-FT-perseat.png

### Positive observations
- **Drill feedback:** EV for each action, equity vs the needed equity, bubble factor with the extra equity required, bounty note ("BTN cover CO … nên chơi rộng hơn"), and the villain range with the hand outlined.
- **Session report:** grouped by stage, situation, position, stack and level. "Drill lại N lỗi này" rebuilds the exact spots.
- **Timeout and RNG handling:** clearly explained ("hết giờ, tính call").
- **Nash chart:** has a legend, flags non-monotonic hands, and lists its assumptions.
- **ICM FT calculator:** per-seat stacks and bounties, the bubble-factor matrix, and "Tổng $EV … đã trả 54% pool" are good.
- **Equity results:** match known values (AKs vs QQ 46.1%). Calculation takes about 0.35–1.8 s.
- **Speed:** page load about 1.9–2.5 s. Study push/fold solves in about 0.7 s, preflop nodes in 0.1–0.7 s, and the multi-way ICM+PKO solve in about 2.0 s.

## Top 5 changes that would most increase satisfaction
1. Make the drill use the tournament settings: per-seat stacks and bounties, stage, and FT/satellite scenarios, including big and safe stacks (U-1, U-3, U-8).
2. Add drills for 15–60bb preflop spots, and add ICM and PKO to the preflop solver. Fix suspicious ranges such as BTN suited connectors and default to useful nodes (U-4, U-15).
3. Give a sane PKO default (a realistic bounty-to-stack ratio) so the push/fold charts are not "any two" out of the box (U-2).
4. Fix the phone layout: the report table overflow, the hidden ICM $EV column, the hidden situation line, and the keyboard hints on touch (U-6).
5. Add a beginner mode: short intros, tooltips for the terms, and collapsible theory text (U-13). Also fix the Space-shortcut focus bug (U-5) and the slow bubble deals (U-9).
