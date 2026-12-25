# poker-critic: B-18 (exact ICM) + B-68 (FGS)

Verdict: no critical finding. The ICM engine is exact. The FGS mechanics are correct. The FGS horizon (1 hand at 5+ players) gives misleading ranges for every seat except UTG, and the UI does not say so (P-1, major).

Scripts: `qa/scripts/b18b68/critic-icm.mts`, `critic-fgs.mts`, `critic-fgs2.mts <nine|nine2|four|five|bub|tight|deep|misc|short>` (run with `npx vite-node`). "bbeq" = $EV divided by the table's average prize share per bb. All spots use a 1bb BB ante.

## Verified correct

**ICM (B-18)**
| Check | Result |
|---|---|
| All finishing orders, 150 random spots of 2-8 players, stacks spread over 4 decades, field group included | max diff 1.5e-15 |
| 50/30/20 stacks, 50/30/20 payouts | 0.38393 / 0.32750 / 0.28857 |
| Own integral (log t, unabridged pmfs), 151 left / 150 paid | 3e-13 of a min-cash |
| Same, 751 left / 750 paid | 2e-12 of a min-cash |
| Same, satellite 201 left / 200 seats | 1e-14 of a seat |
| Monte Carlo, 151 individual players, 60,000 runs | all 9 seats within 1.9 standard errors |
| Pool conservation, table + field | <= 3e-15 |

**FGS (B-68)**, against a second implementation written from scratch (own blinds, chip accounting, rotation, bounties, equilibrium loop) on 5 spots: 3-max, 3-max with a 1.5bb BB, heads-up, 3-max PKO, 4-max bubble. The next-hand values agree within 0.0007 of the pool and shove ranges within 2.4 points. The remaining gap is solver tolerance (P-2).
- Rotation is right: old UTG becomes BB, old BB becomes SB, old SB becomes BTN. Heads-up swaps. After a bust-out the BB goes to the next player still in.
- Busted players keep the place they took; a later bust-out takes a higher place.
- Blinds and antes are re-posted in the next hand. The walk is a real outcome and is valued with FGS too.
- PKO: the winner carries the progressive half of the loser's bounty into the next hand, and cash is paid once per bust-out.
- Winner-take-all: next-hand values sum to all the chips (40.000 of 40).

## The 3bb UTG result is plausible, not a bug
9-max final table, UTG 3bb, the others 10bb:

| | UTG shove % | Fold value (bbeq) | 72o shove - fold | T8o shove - fold |
|---|---|---|---|---|
| chipEV | 90.1 | 3.000 | | |
| ICM | 14.9 | 5.288 | -0.940 | -0.381 |
| ICM + FGS 1 | 94.6 | 4.209 | -0.093 | +0.716 |

- Folding means posting 2 of 3bb next hand. Plain ICM prices that fold as if the 3bb were free to keep. FGS 1 takes about 1.1 bbeq off it, and the range moves to about the chipEV one.
- On a 151-left bubble the same stack goes from 7.7% to 29.7%, so the size depends on payouts. I did not re-run the exact 12% -> 86% spot.
- The direction agrees with what HRC / ICMIZER describe for FGS: a short stack about to post shoves wider. That is from general knowledge. I had no HRC / ICMIZER output to compare numbers with.
- The size is an upper estimate, for two reasons: a 1-hand horizon counts the blind but not the free hands after it (P-1), and only one caller is allowed.

## Findings

### P-1 (major): with 1 FGS hand, seats after UTG get ranges that move the wrong way, unlabelled
`fgsMaxHands` allows 1 hand at 5+ players. One hand only shows UTG's big blind. The next seat sees a free hand, so FGS 1 makes it tighter, although it posts the BB one hand later. With 2 hands the sign flips.

Shove % of a 3bb stack, others 10bb:

| Table, seat of the 3bb stack | ICM | FGS 1 | FGS 2 | FGS 3 |
|---|---|---|---|---|
| 9-max, UTG+1 | 16.7 | **12.8** | not offered | not offered |
| 5-max, CO (2nd to act) | 23.4 | **17.3** | 27.2 | not offered |
| 4-max, BTN | 27.6 | **19.0** | 37.5 | not run |
| 5-max, first to act | 19.5 | 42.3 | 33.8 | not offered |
| 4-max, first to act | 22.3 | 41.5 | 38.9 | 32.6 |
| 3-max, BTN | 17.4 | 36.9 | 41.4 | 25.5 |

- FGS 1 also overshoots for the first to act at 4-max and 5-max.
- `fgsNote` and the glossary say FGS shows "người sắp phải trả blind". At a 9-max table that holds for one seat only. A student with 3bb in UTG+1 is told to tighten up.

Fix:
1. Add to `fgsNote` when the table allows 1 hand: "Tính trước 1 ván chỉ thấy blind của người hành động đầu tiên (UTG). Các ghế sau UTG chưa thấy lượt blind của mình, nên range có thể chặt hơn thực tế."
2. In Study, show a warning when the hero posts the BB later than the chosen number of hands (hero's index in action order >= `fgs`).
3. Offer 2 hands at 5-max. It took 16-19 s on one thread here, before the helper pool. 6-max and up needs a faster value solve first.

### P-2 (minor): the displayed exploitability leaves out the error of the future hands
Future hands are solved to 0.02bb or 60 iterations; the last hand to 0.0002bb. Against a tight solve of the future hands:
- next-hand values are off by up to 0.052 bbeq;
- shove - fold is off by up to 0.034 bbeq, and shove ranges by up to 2.2 points;
- no hand changed sign by more than 0.01bb, and the error stays inside Study's 0.05bb tie band;
- it did not grow with depth (0.004 to 0.027 at FGS 2-3).

The ranges are fine to ship. But Study still says "exploitability ≤ 0.0002bb ... chặt như bảng Nash" with FGS on.
Fix: when FGS is on, add "(chỉ của ván này; giá trị các ván sau giải thô hơn, sai số khoảng 0,05bb)" in Study and Push/Fold.

### P-3 (minor): "các bàn khác đứng yên" does not say which way it biases
On a bubble, waiting is worth more than the model shows, because players at other tables can bust during those hands. FGS therefore undervalues a short stack's fold and shoves too wide there. I reasoned this from the model and did not measure it.
Fix: add "nên ở bubble nhiều bàn, FGS đánh giá thấp việc fold chờ người khác bị loại".

### P-4 (minor): a BB all-in on its blind loses without a showdown when two others are in
This is the existing one-caller rule, but FGS now uses it to price folds. For a UTG with 2bb who folds at 9-max, a shove plus a call before the BB happens in 8.4% of next hands, and the model gives the BB nothing. I estimate about 0.1bb too little fold value, so shoves come out slightly wide (UTG 2bb: 66.9% -> 100%).
Fix: mention it in the one-caller assumption when FGS is on. Later, give an all-in blind its share of the main pot.

### P-5 (minor): the "no dead button" simplification is not shown to the user
When the BB busts, the old SB posts the small blind again; with a dead button he would not. The code comment says this, the UI does not.
Fix: add "không có dead button" to the Study assumption line.

### P-6 (minor): "1–3 ván" in the assumption texts
`StudyTab.tsx` and `MultiPushFold.tsx` say the table plays 1-3 more hands. The real limits are 3 hands at 2-3 players, 2 at 4 players, 1 at 5 or more.
Fix: "1–3 ván (tuỳ số người ở bàn; từ 5 người trở lên: 1 ván)".

The glossary's removal of "sát thực tế hơn" is right. The drill's "không FGS" note is still true.

## Ideas
- Show the fold value under ICM and under FGS side by side ("fold mất thêm 1,1bb vì ván sau trả blind"). That is the lesson of the comparison.
- Default the comparison to the hero's distance from the BB when the table size allows it.
- FGS drills for 2-5bb stacks in the first two seats, once P-1 is solved.
