# T-9 custom drills: poker-critic

Commit ff2a1f2. No critical finding: the spot the form describes is the spot that is solved, and no wrong EV was found. Four major findings: which spots are refused, and what the stage label means.
Numbers come from `qa/scripts/t9-critic-{spots,edges,refusal,pos}.mts` (shipped equity matrix, `STUDY_SOLVE`, spots built with `spotSettings` / `spotConfig`). Default event = GG 8-max PKO, 1,000 runners. Probes call the library, not the browser; UI statements are from reading the code.

## Major

### P-1 Common PKO spots are accepted by the form, saved, then refused at play with a message that does not explain them
On the default event at mid stage:

| Spot | Result |
|---|---|
| SB open, SB = BB at 6 / 8 / 10 / 12 / 15 / 20bb | all six refused: shoves 100% (72o +4.97 ... +0.25bb) |
| SB 15 open v BB 10 or 8 | refused: shoves 100% |
| BB 15 v SB 10, BB 25 v SB 12 | refused: **calls** 100% |
| BB 12 v BTN 8 (SB 14) | refused as rare: reach 0.00% |
| Same spot, early stage | refused as rare: the SB calls 100%, so the BB never acts |
| BB 3 v BTN 15 (also freezeout) | refused: calls 100% |

The refusals fit the model, but the text is poor. `NO_CUSTOM_SPOT` lists three causes without saying which applies, names only "shove mọi bài" when several cases are "call mọi bài", and never says "the SB calls everything first". It appears only after saving, so a friend opening a shared link gets just the error. "Shove any two" is also a real answer that the user asked for.

Fix:
1. Return the refusal reason and range from the worker, one message each. Examples: "Ở đây shove mọi bài là đúng (72o +3.0bb)"; "SB call mọi bài trước bạn nên BB gần như không bao giờ phải quyết định: đổi stack SB"; "Bạn đã all-in vì blind/ante".
2. For a fixed spot, deal any-two nodes anyway with that note (`skipDegenerate: false`). Keep refusing forced and rare nodes.
3. Add a "Kiểm tra tình huống" solve in the form, before saving or sharing.

### P-2 A big stack shoving into a short blind is refused as "quá sâu"
`pushFoldSkip` tests the shover's own stack for call nodes, not the effective stack. BB 10bb v SB 21bb or 40bb gives "SB shove 40bb là quá sâu (tối đa 20bb)", though only 10bb is at risk. Solved directly:

| BB 10 call % | SB 10 | SB 20 | SB 21 | SB 40 |
|---|---|---|---|---|
| Freezeout mid | 53.9 | 54.0 | 54.0 | 54.2 |
| Freezeout bubble | 10.4 | 10.4 | 10.4 | 10.4 |
| PKO mid | 72.5 | 72.5 | 72.5 | 72.5 |

This is a core bubble spot. The opposite side (SB 40 opening into BB 10) passes the form's depth rule.
Fix: for BTN / SB shovers use the effective stack against the seats behind (the open-node rule), at least when `villain` is set. Say "hiệu dụng" in the message.

### P-3 "Bubble" in a Sit & Go or small field is not the bubble
`stageDefaults` raises players left to the seat count. A 9-man SNG (3 paid) at Bubble opens with 9 seats and **9 left**; resizing to 4 seats keeps 9 left. An 18-man (4 paid) opens with 8-9 left.
BB 15 v SB 15 calls 31.5% as created, 35.2% after resizing to 4, and **13.4%** on the real bubble (4 left). The drill teaches calls more than twice too wide under a "Bubble" label.
Fix: when the stage preset is below the seat count, reduce the seats to it, as `drillSeats` does. In `resizeSpot`, recompute players left from the stage unless the user typed it. Warn when the label contradicts paid places.

### P-4 "Tự động" follows the stage label, not players left
Freezeout, BB 12 v BTN 8, 151 left with 150 paid, average 28bb:
- stage "early": chipEV, calls 44.2%, A5o call +1.83bb
- stage "bubble": ICM, calls 11.4%, A5o call -0.95bb

Editing only "Còn lại" therefore gives the opposite grade. "Bubble" with 600 left calls 38.4%, and `drillSummary` omits players left, so it reads the same as the 151-left drill.
Fix: add "còn 151/1.000" to the summary. Pick the auto model from players left against paid places, or warn when stage and players left disagree.

## Minor

### P-5 Per-seat bounties go stale
Entered at mid (1.5x), they stay 1.5x after switching to the final table, where the 6-left mean is 12.9x: BB 12 v SB 10 calls 36.6% instead of 41.5%, AA +9.83 instead of +14.12bb. Resizing 6 to 8 seats at a final table gives the new seats 1x beside 13x.
Fix: fill new seats with the stage mean. On a stage change, reset the bounties or offer "đặt lại theo giai đoạn".

### P-6 The UTG-CO refusal contradicts itself
UTG 25bb with everyone else at 10bb is refused with "chỉ luyện khi stack hiệu dụng ≤ 12bb", but the effective stack is 10bb. The real cause is the hero's own stack above 20bb.
Fix: a separate text for `heroDeep`. For `openDepth` (UTG 15bb, rightly refused) add the reason: min-raise / fold is standard. Point to the 15-60bb preflop drill.

### P-7 Impossible position + stack combinations pass the form
Random tables, open only, UTG at 13-20bb: 0 of 60 dealt after 200 redraws each. UTG + HJ at 15-20bb: 1 of 60. Both save without an error.
Fix: in `posErrors`, warn when only UTG-CO opens are asked and `minBb` > 12, and state the 12bb rule in `NO_POS_SPOT`.

### P-8 The builder does not say what is solved
The spot form never mentions Nash push/fold, one caller at most, or shovers playing a Nash range. That note is only in the answer feedback. The early-PKO warning shown in the normal config panel is also missing.
Fix: one line under "Quyết định": "Lời giải Nash push/fold xấp xỉ (không limp / min-raise, tối đa một người call)". Show `EARLY_PKO_NOTE` for early PKO spots.

### P-9 New-spot stacks are unrealistic
All seats at 15bb in a 40bb-average field.
- Freezeout mid barely depends on the average: BTN 10 shoves 42.7% (average 40) v 40.9% (15).
- PKO mid does: 60.5% v 47.5%.
- On a freezeout bubble the all-15bb table shoves 28.0%; one mixed table around the 28bb average gave 19.2%.

Fix: start from a mixed table around the stage average, keeping the hero at 10bb.

### P-10 Final-table bubble with few seats
5 seats gives 6 left, which is a 6-max final-table bubble even when the event is 8-max (9 left, tables of 5 and 4). The effect is small: 36.0% v 34.4% calls.
Fix: keep the event's table size whenever it seats everyone, and use table size + 1.

### P-11 Copy and range input
- Sit & Go shows as "Sit" in the summary ("ICM · Sit · 9 người"). It comes from the older `summarize`; T-9 now shows it on every SNG drill.
- "Giai đoạn bài" can read as "stage of the cards": use "Giai đoạn giải".
- `77–99` (en dash, common when pasting), `A2+` and `Ax` are rejected. Normalise dashes.
- `AKo:0.5` is accepted but its weight is ignored without notice.

## Checked and correct
- **Typical spots that deal:**
  - bubble BB 12 v BTN 8: 11.4% freezeout, 21.6% PKO
  - final table 6-handed, same stacks: 26.3% / 44.9%
  - freezeout mid SB 10 open 74.2%, BB 10 v SB 10 call 53.9%
  - UTG 10 open, freezeout: 16.0% mid, 6.2% bubble
- **Satellite AA fold deals:** 101 left for 100 seats, BB 25 v BTN 20 plays 0.0%, AA -0.66bb. With 6 left for 5 seats, AA -1.29bb. ITM is refused with the right reason (everyone has a seat). BTN 15 and UTG 10 opens are refused as any-two (P-1).
- **Mapping:** hero, button and villain are correct in every spot tried. The villain filter leaves exactly one call node.
- **Position conditioning:** 60 of 60 dealt for all 8 mid positions and for UTG / CO / BTN / BB at bubble, final table and satellite bubble (5-15bb). Open / call split about 30 / 30 where both exist.
- **Hand filter:** combo weighting and hard share match theory (A5s 67.4% v 67.3% expected). `hard` marks only non-trivial hands, so accuracy is not inflated.

## Ideas
- Pin the villain's range (e.g. "BTN shove 40%") for exploit practice.
- Show the solved range and the closest hands in the builder before saving.
- One-click templates: BB v BTN at bubble, SB v BB 10bb, satellite AA fold, final table 3 left.
