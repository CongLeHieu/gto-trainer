# T-8 Kế hoạch luyện: poker-critic

Verdict: no critical finding (EVs, grades and direction rules are right). Six major findings: fix P-1, P-2 and P-3 before release; P-4 to P-6 should be fixed or stated in the UI. Audited at cae1462.
Method: vite-node probes in /tmp against `src/lib` (default GG 8-max settings; seeded). UI judged from source, not in a browser.

## Major

### P-1 The leak drill for "Gặp shove" mostly deals another stack band
`focusConfig` (dailyPlan.ts) puts the band on the HERO's stack, but a push/fold leak group is keyed on the EFFECTIVE stack, min(hero, shover) for a call. The shover is drawn in 2–20bb whatever the band.

Share of dealt nodes inside the leak's own band (1,500 spots each; designated node / first 3 candidates; before the worker drops rare nodes):

| Band | Call, mid | Call, bubble | Call, final table | Open, all three stages (designated) |
|---|---|---|---|---|
| ≤ 7bb | 100 / 100% | 100 / 100% | 100 / 100% | 100% |
| 7–10bb | 65 / 73% | 66 / 74% | 64 / 70% | 90–92% |
| 10–15bb | 53 / 64% | 51 / 60% | 52 / 61% | 88–92% |
| 15–20bb | **25 / 35%** | **25 / 32%** | **25 / 34%** | 76–87% |

A player told to fix "Gặp shove · 15–20bb" gets about 1 hand in 3 there, about 18–22% of them ≤ 7bb. The answers also land in other groups, so the leak hardly gets new data although the step says "Xong".
Fix: filter candidates by `depthBucket(effectiveStack(...))` for plan drills (redraw while the designated node is outside the band), or draw the shover in at least `minBb` for call groups. Test: ≥ 90% of dealt nodes in band.

### P-2 "vào tiền quá rộng" reads as "in the money"
`DIR_LABELS.loose`. The same UI uses "vào tiền" for ITM: the stage label "ITM (vừa vào tiền)", the bubble glossary entry, and custom-drill messages ("chưa vào tiền"). One leak line can read "chủ yếu vào tiền quá rộng · mất nhiều nhất ở ITM (vừa vào tiền)". For preflop it is also inaccurate: a loose min-raise or flat is not putting the stack in.
Fix: "chơi quá rộng (nên fold)"; push/fold could say "shove quá rộng" / "call quá rộng" by node type.

### P-3 "Biggest leak" ignores how often the spot occurs
The score is EV lost per decision within a node type. The heading "Điểm yếu lớn nhất" and the daily plan therefore favour rare nodes. Equilibrium frequency from the shipped grid, 8-max, 1bb BB ante, open 2bb, per 100 hands dealt to a seat:

| Stack | RFI | vs open | vs 3-bet | vs 3-bet shove | vs 4-bet | vs 4-bet shove | vs 5-bet shove |
|---|---|---|---|---|---|---|---|
| 20bb | 49 | 37 | 0.2 | 5.2 | 0 | 0.07 | 0 |
| 40bb | 46 | 41 | 5.3 | 0.2 | 0 | 1.4 | 0 |
| 60bb | 45 | 42 | 5.5 | 0.01 | 0.9 | 0.35 | 0.14 |

Probe: 40 hands of vs 4-bet with 8 misses of 0.8bb score 0.156 and rank above 40 RFI hands with 12 misses of 0.4bb (0.124). In play the RFI leak costs about 45 × 0.12 = 5.4bb per 100 hands dealt, the vs 4-bet one about 0.9 × 0.16 = 0.15bb: about 36 times less.
Fix: order by loss per decision × a node weight. `KIND_WEIGHT` (4/4/1/2/2/1/1/1) exists but is far too flat; use a small table from the grid by kind and band. Push/fold open vs call also needs a weight. Minimum: rename to "Mất EV nhiều nhất mỗi quyết định" and state in "Cách xếp hạng" that frequency is not counted.

### P-4 The review queue outgrows its cap, and cheap cards starve
At most 12 cards a day, costliest first. Each card needs 4 correct answers on or after its day. Simulation with the real `reviewCards` / `dueCards`, 12 replays done every day:

| New hands/day | Rate of misses ≥ 0.3bb | Review accuracy | Due at day 30 | Due at day 90 | Oldest overdue, day 90 | Learnt, day 90 |
|---|---|---|---|---|---|---|
| 24 | 10% | 85% | 7 | 42 | 56 days | 110 |
| 40 | 10% | 85% | 51 | 203 | 75 days | 97 |
| 40 | 15% | 80% | 117 | 389 | 86 days | 88 |

The miss and accuracy rates are assumptions. From about 40 hands a day the 1/3/7/21-day schedule is not kept, while the copy says "quay lại sau 1, 3, 7, 21 ngày".
Fix: keep some slots (about 4 of 12) for the longest overdue cards; limit active cards (e.g. 60, new ones enter costliest first); show "12 trong N tay đến hạn hôm nay". Say that cards can wait when many are due.

### P-5 Review can grade a different question and still move the card
Push/fold cards are rebuilt on the tab's CURRENT payouts and event, also when the hand came from a custom drill (T-9) with its own settings. `changed` only shows a warning; the answer still advances or resets the card.
- Measured: 7 bubble call spots played as a satellite and rebuilt as a freezeout. Of 142 cards that had cost 0.3–1.5bb, 33 (23%) now grade the originally right answer "Hơi lệch" or worse. Example: QQ, fold was best by 0.46bb; the same fold now loses 4.65bb. (Generic field tables, not the satellite scenario generator.)
- Smaller in other directions: freezeout to satellite 2% of 1,284 cards (all losses ≥ 0.3bb); PKO to satellite 0% of 1,259, because a PKO record keeps its bounties.
- Preflop ICM: the card key has `model` but not `spot.icm`. In a probe a miss on the bubble and a right answer in the early stage are one card, which moved to step 1.

Fix: do not schedule cards whose fingerprint differs (`changed`); hold them until the settings match and show how many wait. Add the fingerprint (`tourney` / `icm`) to the ICM card key. Rebuild custom-drill cards on the drill's saved settings when it still exists.

### P-6 "Tiến bộ theo tuần" can show a decline because the player follows the plan
`weekly` mixes levels and plan drills. A plan drill deals the player's worst groups with 60% close hands; at Cấp 1 the normal hands are clear ones. Moving from Cấp 1 to 2 changes the dealing in the same way. The caveat that levels do not compare is only in the leaks disclosure, not under the weekly table.
Fix: leave `plan:` rows out of the weekly table, or give them their own column, and repeat the caveat there.

## Minor

- **P-7 Correctly followed RNG rolls count as mistakes.** At Cấp 3–4 the level logic accepts an answer that followed the roll (`e.f`), but leaks.ts does not. Probe: 10 hands, 4 followed rolls graded "Hơi lệch" (0.2bb) give a leak "fold quá nhiều". Such an answer also resets a card. Fix: if `spot.rng.mixed && spot.rng.followed`, no direction, no mistake count and no reset.
- **P-8 "tay sai" does not match the grade "Sai".** The leak line counts Hơi lệch (≥ 0.05bb) as "x/y tay sai", while the review panel defines Sai as ≥ 0.3bb. Fix: "x/y tay lệch / sai", or count Sai and Sai nặng separately.
- **P-9 The entry bar is low.** 8 hands with two 0.2bb misses give a named leak with a direction and position ("2/8, fold quá nhiều, BB"), and it replaces a data-gathering free step. The "mới N tay, chưa chắc chắn" label is honest. Fix: below 25 hands require at least one Sai or 3 misses, and hide direction and position.
- **P-10 Stage and position follow volume, not weakness.** `top` uses total EV lost, and the stage has share 0, so one is always named although the code comment says "null: none stands out". Levels fix the stage, so it mostly shows the level played. The drill is then locked to that stage. Fix: compare loss per hand with a minimum count, and require a share ≥ 0.5 for the stage.
- **P-11 The push/fold leak drill ignores Cấp 1.** Preflop passes `basic`; push/fold has no equivalent. Cấp 1 is BTN / SB, 8–13bb, clear hands; its leak drill deals any open position with 60% close hands. Fix: at Cấp 1 set `heroSeats: 'btnSb'` and a lower hard share.
- **P-12 Preflop groups mix sound nodes with model artefacts.** In "Gặp open raise" leak drills 35–39% of hands have a non-BB hero, who cannot flat in this model, and 10–12% face an SB open (no limp in the model). For the kinds after a 3-bet the 3-bettor is not the BB in 64–100% of hands, and `basic` does not remove those. A hand like KQs in the CO can be scored as a leak because of the missing flat. Per-hand notes exist, the leak list has none. Fix: split "BB" from "vị trí khác" for vs open, or add a note on affected groups.
- **P-13 "Sai" resets on tiny misses and loses priority.** After a 3bb blunder, a 0.06bb "Hơi lệch" on review resets the card and replaces its loss with 0.06, so it drops to the back of the costliest-first queue. The copy only says "sai thì về 1 ngày". Fix: on Hơi lệch keep the step and repeat, and order by the card's largest loss.
- **P-14 A satellite leak at ITM or the final table silently drills "mid".** Those stages are invalid there (everyone has a seat), and the fallback starts at mid, not the bubble that the satellite levels train. Fix: for satellites fall back to bubble first.
- **P-15 "Đã thuộc" is a strong claim for push/fold.** Four binary answers can all be guessed right (1 in 16), and the card shows the same hand and stacks each time. Fix: "Đã qua đủ 4 lần ôn".

## Checked and fine

- Direction rules for push/fold and preflop, including call vs raise and raise vs all-in; the 2/3 majority rule.
- The 3bb cap and 10-hand shrink: one cooler does not name a leak. The shrink stays within one drill, so the two bb scales are not blended, though both are ranked in one list.
- Excluding timeouts and replays from leaks: right, because a timeout is not a decision and replays are selected mistakes.
- A new card needs ≥ 0.3bb: sensible, close hands should not be memorised one by one. Early right answers do not count; late ones do.
- 1/3/7/21 days is a normal spacing, and the code matches the text when the queue is short.
- Early-stage PKO is off in leak drills, as in the normal drill. Groups with no 4-bet or 5-bet size (15–30bb) cannot arise from the shipped solutions.
- "Lời giải … là xấp xỉ, không phải GTO chính xác" and the 10–15 minute estimate (36 hands × 25 s = 15 min) are fair.

## Ideas

- Drill the direction: for "fold quá nhiều", deal more hands just inside the playing range.
- Practise the pattern as well as the card: on steps 2–4 deal a neighbouring hand (A5s to A4s) or stack ± 1bb.
- After a leak step, show before and after loss for that group ("lần trước 18bb/100, hôm nay 9bb/100").
- Split "chọn sai giữa raise và all-in" into over-jamming and under-jamming, which need opposite fixes.
- Feed leaks from imported hand histories, weighted by real frequency.
