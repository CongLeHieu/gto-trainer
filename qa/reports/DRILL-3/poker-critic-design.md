# DRILL-3 design pre-review (poker-critic)

No code was changed. Probe: `qa/scripts/drill3-critic-design.mts` (run with `npx vite-node`, parts a–f). Settings: `sitePreset('gg')`
(8-max, 1,000 runners, 150 paid). "ICM" rows have PKO off. Solver samples are small (4–12 solves per question), so read them as
directions, not rates.

## Verdicts

| # | Item | Verdict | Implement |
|---|---|---|---|
| 1 | B-87 node-type steering | approve | P(lagging) = 0.75, 50/50 when level |
| 2a | Final table | approve | uniform on [3, min(tableSize, left)], average stack stays 30bb |
| 2b | Mid | change (small) | uniform on [max(2 × paid, tableSize + 1), round(0.6 × field)], preset if empty |
| 2c | ITM | change | uniform on [max(round(0.6 × paid), tableSize + 2), **paid**], preset if empty |
| 2d | Satellite floor | change | floor is `equalSeats(s) + 1`, and only outside the B-60 bubble scenario |
| 2e | FT bubble | change the seats | keep left = tableSize + 1, but deal 5 seats (8-max), not 8 (D-2) |
| 3a | B-89 rescale | approve, wider scope | also when the table holds most of the players left; do it before `pushFoldNodeOk` |
| 3b | Sigma | change | 0.7 for every `fieldDraw` table; satellite scenario stays 0.6 |
| 4 | B-90 Cấp 1 at 8–13bb | approve **only with the D-1 fix** | hero [8, 13] |
| + | Any-two calls | add | `skipDegenerate: true` for field spots (D-3) |

## 1. B-87
Hands planned per solve (2,000 draws per type, before the rare / forced filter), and a 20,000-spot simulation:

| Table | open | call | call share at 50/50 | at 0.75 | largest gap at 0.75 |
|---|---|---|---|---|---|
| Tự chọn mid | 1.37 | 2.12 | 61.0% | 50.0% | 27 hands |
| Cấp 2 bubble | 2.12 | 2.88 | 57.7% | 50.0% | 39 |
| Final table, 8 left | 1.99 | 2.86 | 59.5% | 50.0% | 34 |
| 5 left | 1.68 | 2.50 | 60.2% | 50.0% | 28 |
| 3 left | 1.37 | 1.73 | 55.6% | 50.0% | 27 |

- 0.75 balances as long as one type yields less than 3× the other. The largest ratio measured is 1.55×.
- Do not use 1.0. If one type gives no hands on some settings, the run would stay on that type.
- Count by each hand's own `node.action`, not by the spot's type: satellite spots mix both types in one solve.
- Count after the level filter, and reset with the run (`stopRun`), like `yieldSum`. Replays do not count.

## 2. B-88
- **Final table: uniform is right.** Weighting toward 8 would bring P-5 back, and I have no measured distribution to weight by.
- **Average stack: keep 30bb.** Real averages rise as players bust and fall as blinds go up. I have no data for the net effect. With
  3 left it is a 90bb table.
- **tableSize 2** gives an empty interval [3, 2]: fall back to the preset (2 left).
- **Mid floor.** Small fields give 2 × paid ≤ tableSize: field 18 (4 paid) gives [8, 11], field 27 gives [8, 16]. 8 left at an 8-max
  table is a final table labelled "Giữa giải". Fields of 12 or fewer have an empty interval, so they use the preset.
- **ITM ceiling.** The preset is 0.75 × paid, so the proposal only spans [90, 113] of 150. The label is "vừa vào tiền", so the upper end
  should be `paid`. Field 100: [10, 15]. Fields of 45 or fewer: empty, preset.
- **Satellite floor.** A custom satellite table can pay more places than it has equal seats, so use `equalSeats`, not `paidCount`. A
  standard satellite at ITM is already rejected by `allSeated`. `satPlayersLeft` must stay as it is.

## 3. B-89
- **Rescale: approve.** It is always feasible at A = 30. The tightest case is 3 left on a call node with one free seat: 90 − 2 − 3 = 85bb,
  under the 90bb cap (3A).
- **Order.** Draw, set the hero / shover, rescale, round to 0.5bb (put the remainder on a seat with room), then test `pushFoldNodeOk`.
  Rescaling changes effective stacks. Draw the bounties after it, because they scale with stack.
- **Scope.** Rescale to `n × A` whenever `n > left − n`, not only when left = seats. The off-table players are modelled at exactly A, so
  the table must hold n × A. This covers the FT bubble and one-table SNG spots at any stage.
- **Sigma 0.7.** CV 0.8 is σ = √ln(1.64) = 0.70. Two spreads for one field in the same solve cannot be defended, and neither is calibrated.
  Say "khớp với mô hình field ICM" in the code comment, not "realistic".

| A = 28, 8 seats, 7 others | σ 0.6 | σ 0.7 |
|---|---|---|
| biggest stack | 1.93 × A | 2.05 × A |
| some seat ≥ 2.5 × A | 22% | 30% |
| some other seat < 10bb | 41% | 60% |

The main visible change is more short stacks behind and around the hero, which is what makes bubble folds interesting.

## 4. B-90
- 8–13bb is a better push/fold range than 10–15bb. The other blind also falls in 8–13bb only 5.3% of the time, so expect about 1 hand per
  solve at Cấp 1. My mid solves took 0.5–1.5 s each here. Performance should check the buffer.
- **It is not good for "clear hands" by itself: see D-1.**
- Copy: approve, with the model text still coming from the event (`ICM + PKO` in a PKO event, never a fixed "ICM gần chipEV"):
  "giữa giải (ICM gần chipEV), open shove ở BTN / SB với 8–13bb, tay rõ ràng (mô hình push/fold)".

## Problems to fix with this package

### D-1 (major, already live; B-90 makes it worse): without bounties, Cấp 1 often has only "shove" answers
`dealClear` promises 50/50 shove / fold. When the clear list has shoves but no folds, it always deals a shove. Clear needs ≥ 1bb from the
line, and a bad open shove from the SB rarely costs that much. Same table, only the hero's stack and seat change:

| PKO off | clear shoves (combos) | clear folds, ≥ 1bb | folds, ≥ 0.5bb | worst shove |
|---|---|---|---|---|
| BTN 8bb | 23.2% | **0** | 22.0% | −0.95bb |
| BTN 10bb | 19.9% | 0.9% (1 class) | 24.1% | −1.00bb |
| BTN 13bb | 16.3% | 3.6% | 30.5% | −1.09bb |
| SB 8bb | 40.3% | **0** | 1.8% | −0.55bb |
| SB 10bb | 36.3% | **0** | 3.6% | −0.59bb |
| SB 13bb | 30.3% | **0** | 5.4% | −0.63bb |
| SB 15bb | 27.6% | **0** | 7.2% | −0.70bb |

Four drawn tables agree: SB 0 and 0 clear-fold classes, BTN 2 and 0. A student who always shoves scores 100% on these spots and is
promoted. PKO spots are mostly fine (14–35% clear folds on the fixed table), but one of four drawn PKO tables had no folds at all (BTN
12bb).

**Fix:** choose the classes per side. If a side has fewer than 5 clear classes, use all its classes with solver frequency ≤ 2% / ≥ 98%
that are not hard and are more than 0.5bb from the line (`HARD_BB`). If the fold side is still empty, skip the node at Cấp 1
(`level1Dealable` requires both sides). SB 8–9bb then has about 2–4 fold classes, which repeats hands but is correct. Regression test: an ICM
SB spot at 10bb deals both answers.

### D-2 (major, already live): the final-table bubble is dealt at a full table
9 left in an 8-max event normally means two tables, 5 and 4 handed. Today Cấp 3 deals 8 seats plus one player elsewhere, so the student
practises UTG–HJ spots that do not occur there. The same applies whenever left is just above the table size (small-field bubble / ITM).

**Fix:** seats = `ceil(left / ceil(left / tableSize))`: 9 left gives 5, 10 gives 5, 17 gives 6, 151 gives 8, and left ≤ tableSize is
unchanged. `isFtBubble` still works (left > seats). The DrillTab note "chỉ còn … người trong giải" must stay limited to left < tableSize.
If this does not fit the package, file it as its own item.

### D-3 (minor): any-two calls in short-handed PKO
At 3 left the mean bounty is 18.3× (cap 73×). On 4 drawn 3-left tables, 2 of the 9 reachable call nodes were 100% call. A fixed 5-left
table also had one (BB 30bb facing a 10bb shove). The poker is right, but there is no decision. The 5-left and 8-left drawn tables had none,
and no open node did (26 of 26 fine).

**Fix:** pass `skipDegenerate: true` for field spots, as the satellite and table modes already do.

## Checked and fine
- **3-handed, hero 3bb:** converges and is a real decision (open 46.7% ICM, 60.4% PKO).
- **Covering chip leader (60bb vs hero 10bb, 3 left):** open 32.1% ICM, 39.7% PKO. No special case needed.
- **Final table with left > paid** (9-player SNG, 3 paid): a valid ICM spot, although the label says final table and not bubble.
- **Fields of 3 or fewer:** one prize, so ICM equals chipEV. Harmless.

## Not checked
- The final code, UI and solve times for 3–7 left.
- Real MTT stack distributions (none available), so A = 30bb and σ = 0.7 are model choices.
