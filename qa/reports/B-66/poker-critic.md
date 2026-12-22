# B-66 poker-critic: beginner glossary and tab intros

Scope: every `def` in `src/lib/glossary.ts` (27 entries), the 6 intros in `src/components/TabIntro.tsx`, and every
`<Term>` placement (DrillStatsLine, DrillFeedback, StudyTab, MultiPushFold, IcmTab, PreflopStudy, SolverTab). Each was
checked against the code that produces the number (`src/lib/drill.ts`, `drillRng.ts`, `study.ts`, `pushfoldMulti.ts`,
`preflop.ts`, `icm.ts`, `PreflopStudy.tsx`) and against the FIX-3 glossary (`docs/BACKLOG.md`). This was a static
review, so no browser run. `tests/b66.test.ts` passes (60/60). Every corrected wording below has been length-checked:
≤ 280 characters, ≤ 2 sentences for definitions, ≤ 220 characters for intros. Each still meets the existing test rules:
GRADE_LIMITS are quoted, the risk-premium regex matches, "áp lực" is kept, there is no "xấp xỉ", and no FIX-3 banned
string is used.

Overall the copy is in good shape. The ICM, bubble factor, risk premium, cover, Malmuth–Harville, FGS, equity,
effective stack and BB ante definitions are poker-correct. They match `icm.ts` (`bubbleFactor` uses the all-in for the
smaller stack, and `riskPremiumFromBf` = BF/(1+BF) − 0.5, so 1.5 → 60% / +10% is right). Every `<Term>` points to the
right entry. There are no critical findings. Two major findings are about content that contradicts the app's own
behaviour.

## Findings

### P-1 (major): `push-fold` says push/fold is "hợp lý khi stack khoảng 20bb trở xuống", which contradicts the app's own rules
Evidence: `drill.ts:319` `OPEN_SHOVE_MAX_BB = 12`, and `DrillTab.tsx:494` / `DrillTable.tsx:52-56` say "ở UTG–CO chỉ open
shove khi stack hiệu dụng ≤ 12bb (sâu hơn thì min-raise / fold)". `SolverTab.tsx:16` warns above 15bb (HU).
`MultiPushFold.tsx:132` warns that pure push/fold "bỏ lỡ nhiều EV so với min-raise / limp". In modern MTT theory, pure
push/fold is close to correct only at about 10–12bb and below. At 13–20bb, real strategies min-raise (and limp from the
SB) with a large part of the range. A beginner who reads "hợp lý ≤ 20bb" will open-jam 18bb from UTG.
Fix (`def`, 221 chars):
> Cách chơi stack ngắn chỉ có shove hoặc fold, không min-raise hay limp. Gần chuẩn ở khoảng 10–12bb trở xuống; 12–20bb người chơi giỏi thường min-raise ở vị trí đầu, app vẫn dùng push/fold tới 20bb như mô hình đơn giản hoá.

### P-2 (major): the Study intro says stage comes from Thiết lập giải for both views and lists only shove / call / fold
Evidence: `PreflopStudy.tsx:1-3` says "chipEV only". `Notices` (`PreflopStudy.tsx:180-186`) warns that at ICM stages "kết
quả ở đây là chipEV, chưa tính ICM / bounty", and the Preflop model uses a uniform stack. The intro says "bàn, stack và
giai đoạn lấy từ Thiết lập giải" for both Push/fold and Preflop. That implies Preflop 15–60bb results are ICM-adjusted
for the bubble or final table, and they are not. Preflop nodes also have raise / 3-bet / all-in actions, not only
"shove, call hay fold".
Fix (188 chars, keep `<Term id="ev">`):
> Xem lời giải từng tình huống: tay nào shove, call, raise hay fold và <Term id="ev">EV</Term> của mỗi lựa chọn. Push/fold ≤ 20bb có ICM và bounty; Preflop 15–60bb chỉ chipEV. Bàn và stack lấy từ Thiết lập giải.

### P-3 (minor, scoring accuracy): `grades` says "Correct = … hoặc tay hỗn hợp", which does not match `gradeOf`
Evidence: `drill.ts:535`: `lossBb < 0.05 || (freqChosen >= MIXED_FREQ && lossBb < 0.3)`, with `MIXED_FREQ = 0.25`
(`drill.ts:513`). The grading "mixed" rule is "the solver plays your action ≥ 25% of the time **and** the loss is under
0.3bb". That is a different threshold from the RNG mode's "tay hỗn hợp" (10–90%, `drillRng.ts:23,41`). A user who picks
a 15%-frequency action loses 0.1bb and gets "Inaccuracy". The glossary told them a mixed hand is Correct.
Fix (253 chars; the grades test still passes; add a test that the def contains `${MIXED_FREQ*100}%`):
> Chấm theo EV mất: Best = hành động EV cao nhất; Correct = mất dưới 0.05bb, hoặc lời giải chọn hành động đó ≥ 25% số lần và mất dưới 0.3bb; Inaccuracy dưới 0.3bb; Mistake dưới 1bb; còn lại Blunder. % Best/Correct = tỉ lệ quyết định đạt Best hoặc Correct.

### P-4 (minor): `exploitability` describes one opponent's gain, but the app reports the sum over the sub-game's players, per time the action is folded to the opener
Evidence: `pushfoldMulti.ts:497` ("Σ over the sub-game's players of what a best response gains"), and `preflop.ts:27`
uses the same unit, "per time the action reaches k". The UI labels agree ("mỗi lần được fold tới", MultiPushFold:170;
"bb / khi fold tới", PreflopStudy:290). The definition "Số bb mà một đối thủ … có thể lời thêm" understates the
quantity, and it hides the per-fold-to unit that the labels next to the term use.
Fix (210 chars):
> Tổng số bb mà mọi người chơi có thể lời thêm nếu mỗi người đổi sang cách chơi tốt nhất chống lại lời giải (app tính mỗi lần được fold tới người mở). Càng gần 0, lời giải càng gần cân bằng của mô hình đang dùng.

### P-5 (minor): `accuracy` uses the undefined phrase "EV đặt cược"
"Đặt cược" reads as "chips bet". The drill uses stake = |EV(play) − EV(fold)|, capped at the hero's stack
(`drill.ts:20-22,554`), and the sums are over the group of decisions. This is the main score, so beginners should be
able to read the formula.
Fix (221 chars):
> Điểm 0–100 của một nhóm quyết định trong drill: 100 × (1 − tổng EV mất ÷ tổng EV có thể mất), với EV có thể mất của một tay là chênh EV giữa hai lựa chọn. Sai ở tay rõ ràng bị trừ nhiều, tay sát ngưỡng gần như không tính.

### P-6 (minor): `mixed` omits the app's own honesty note about push/fold mixes
Evidence: `drillRng.ts:9-17` (RNG_NOTE): push/fold Nash is almost pure, mixed classes are rare (0–3 per node), the EV
gap is < 0.3bb (usually < 0.05bb), frequencies are not fully converged, and every hand keeps its EV grade. The
glossary implies RNG is how you "làm đúng". In this app the score is still the EV grade.
Fix (245 chars):
> Tay mà lời giải chơi theo tần suất (ví dụ shove 60%, fold 40%) vì EV hai lựa chọn gần bằng nhau; trong push/fold loại tay này hiếm và chênh EV rất nhỏ. Chế độ RNG cho bạn một số ngẫu nhiên 0–99 để làm theo tần suất đó, điểm vẫn chấm theo EV mất.

### P-7 (minor): `bubble` says ICM pressure is "lớn nhất" on the money bubble
This is conceptually overstated. Pressure depends on the stack: big stacks feel little pressure and medium stacks feel
the most. The FT bubble and the final table, both stages in the app (`tournament.ts:94-96`), often carry bubble
factors as high as the money bubble or higher, because pay jumps are steep. (I did not measure this; it is a wording
issue, not a numeric claim.)
Fix (220 chars, keeps "áp lực"):
> Giai đoạn ngay trước khi vào tiền: người bị loại tiếp theo không nhận gì, nên áp lực ICM rất lớn, nhất là với stack trung bình. Bubble bàn cuối và bàn cuối cũng có áp lực ICM lớn vì tiền thưởng giữa các hạng chênh nhiều.

### P-8 (minor): `bubble-factor` does not say what all-in amount is used, and uses two decimal styles
Evidence: `icm.ts:665-668` and StudyTab:520: the all-in is "cho stack nhỏ hơn", with no blinds or antes. The definition
writes "1.5" and then "1,5" in the same sentence. The app uses "." elsewhere ("0.05bb").
Fix (205 chars; the test regex still matches "Bubble factor 1.5"):
> Tiền thưởng kỳ vọng mất khi thua một all-in chia cho phần được khi thắng nó (all-in cho stack nhỏ hơn giữa hai người). Bubble factor 1.5 nghĩa là thua đau gấp 1.5 lần thắng, nên cần equity cao hơn để call.

### P-9 (minor): `risk-premium` says "call có lời"; the threshold is break-even
`icm.ts:678-681`: "needed … to break even". Change "để call có lời theo ICM" to "để call hoà vốn theo ICM". The rest
stays as it is (159 chars; the test regex is unaffected).

### P-10 (minor): `bb-equiv` says Study uses the table average, but Study shows both units
Evidence: `study.ts:452-462` `formatDiff` prints "≈ x bb chip TB bàn; ≈ y bb chip hero", and StudyTab:131 explains both.
Only the exploitability (StudyTab:301, where the Term sits) and Push/Fold use the table average. The Drill claim is
right (`heroUnitOf`: the marginal chip value, or the bounded own-average in near-locked or satellite spots, B-60).
Fix (212 chars):
> Kết quả ICM (tiền thưởng) quy ngược ra bb để so được với chipEV. Drill quy theo giá trị một chip của chính bạn; Study ghi cả hai (chip TB bàn, chip hero); Push/Fold và exploitability theo chip trung bình của bàn.

### P-11 (minor): `ev-loss` does not say which chip value converts ICM loss to bb
This matters because the drill unit differs from the Study default (P-10). Change "(ICM: phần quỹ thưởng, quy ra bb)"
to "(ICM: tiền thưởng mất, quy ra bb theo giá trị chip của bạn)" (184 chars).

### P-12 (minor, model honesty): `malmuth-harville` and `pko` leave out the bias / valuation the tabs already disclose
- MH: IcmTab:434 already says the model "hơi đánh giá cao stack ngắn và đánh giá thấp stack lớn". Add that to the
  definition (221 chars):
  > Cách tính ICM phổ biến nhất: xác suất về nhất bằng stack chia tổng chip, các hạng sau tính lần lượt theo cùng quy tắc. Không tính kỹ năng, vị trí hay blind tăng, nên hơi đánh giá cao stack ngắn và đánh giá thấp stack lớn.
- PKO: the solver counts the to-head half at `TOHEAD_FACTOR = 0.5` (`pushfoldMulti.ts:157`; MultiPushFold:234 says so).
  Fix (227 chars):
  > Progressive knockout: mỗi người mang một bounty. Loại một người, bạn nhận ngay một phần bounty của họ bằng tiền (thường một nửa), phần còn lại cộng vào bounty trên đầu bạn; app tính phần này bằng 50% giá trị vì chỉ nhận về sau.

### P-13 (minor): the Push/Fold intro does not say the Nash chart is chipEV with equal stacks
NashChart:182 says chipEV, no ICM, no bounty, uniform stacks. A beginner on the bubble will read chart thresholds as
ICM-correct. Fix (201 chars):
> Range shove / call cho stack ngắn khi chỉ còn <Term id="push-fold">shove hoặc fold</Term>, theo Thiết lập giải (chipEV hoặc ICM). Nash chart (chipEV, mọi người cùng stack) cho biết stack tối đa mà mỗi tay vẫn nên shove hoặc call.

### P-14 (polish): the Trainer and ICM intros
- Trainer: change "so với lời giải" to "so với lời giải push/fold" (167 chars). This names the model without "xấp xỉ".
- ICM: change "Gần bubble," to "Gần bubble và ở bàn cuối," (145 chars). It matches P-7 and the app's ftBubble /
  finalTable stages.

### P-15 (polish): `p-fold-to` on the BB row
MultiPushFold shows `reach` for the BB row too. That number is the walk probability, which is not "open shove của bạn".
Fix (168 chars):
> Xác suất mọi người hành động trước bạn đều fold, theo lời giải: tình huống open shove của bạn xảy ra thường đến mức nào (dòng BB: xác suất cả bàn fold, BB thắng blind).

### Checked and correct (no change)
`ev`, `chipev` (matches early/mid = chipEV in PreflopStudy `Notices`), `icm`, `fgs` ("App này chưa dùng FGS" matches
IcmTab:434 and MultiPushFold:233), `cover` (≥ matches "mọi người cùng stack: ai cũng cover nhau"), `pool`
(`poolInBuyIns` excludes the bounty share), `nash` ("tối đa một người call" matches `pushfoldMulti.ts:3-4`), `converge`
(target or iteration cap, shown as "CHƯA hội tụ"), `node`, `hard-hand` (matches `hardClasses`: |diff| ≤ 0.5bb or a
boundary hand ≤ 1bb), `range`, `equity`, `effective-stack`, `bb-ante`. The Ranges and Equity intros are accurate
(`AsKs` and `TT+, AQs+` are the Equity tab's own examples). FIX-3 vocabulary is respected: "all-in" is used only as a
noun ("thua một all-in", "all-in 2 người"), "gặp shove" and "open shove" are used in prose, there is no banned string,
and aliases (which contain "all-in", "jam") are search-only, not rendered.

### Term placements
All 21 placements resolve to the intended entry. `bb-equiv` in DrillFeedback ("chip của bạn") and in StudyTab:301
(exploitability, table average) are both consistent once P-10 is applied. Two missed placements on the same line as
existing Terms, both safe (they are not button names): "EV mất" (DrillStatsLine:14) → `ev-loss`, and "Tay khó"
(DrillStatsLine:21) → `hard-hand`. `hard-hand` currently has no trigger anywhere.

## Ideas
- Add a test that `grades` quotes `MIXED_FREQ` (as for GRADE_LIMITS), and a test that `push-fold` quotes `OPEN_SHOVE_MAX_BB`,
  so the copy cannot drift from the scoring rules again.
- Small worked example in the `accuracy` popover: "2 tay: tay dễ (chênh 5bb) làm đúng, tay sát (chênh 0.2bb) làm sai →
  100 × (1 − 0.2/5.2) = 96". This shows beginners why Accuracy ≠ % đúng.
- Glossary entries still missing for MTT players: "Gặp shove / Open shove" (FIX-3 spot names), "stack TB / M-ratio",
  "dead money", "reshove / 3-bet shove", "satellite (bubble vé)", "ante cổ điển", "ITM", "bàn cuối". "ITM" is
  currently only an alias that lands on Bubble.
- Link each popover to the tab section that uses the concept (for example Bubble factor → ICM tab matrix) and not only
  to Thuật ngữ.
