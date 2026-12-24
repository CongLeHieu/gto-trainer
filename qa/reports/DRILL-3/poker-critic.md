# DRILL-3 poker audit of the build (poker-critic)

Commit `fee205f`. Probes: `qa/scripts/drill3-critic-audit.mts` (parts 1, 4, q, s, u, e) and `qa/scripts/drill3-critic-raise.mts`.
They follow the same steps as `DrillRun.prepare`. Settings: GG 8-max, 1,000 runners, unless stated. Samples are small, so read rates as
approximate.

**Verdict: the poker math is sound. Fix P-1 before merge. P-2 and P-3 are small and worth doing in the same package.**

## Deviations

| Deviation | Verdict |
|---|---|
| Satellite scenario keeps full tables (`satSeats`) | Accept. Its "safe vs medium" lesson was checked on full tables. TRAINER.md §8 says so. |
| Satellite extras only of the drawn type | Reject as built (P-1): about half the solves give no hand, and the hands are not 50/50 either. |
| Cấp 1 skips spots without both answers | Accept. It rejected 0 of 124 nodes. |

## Findings

### P-1 (major): one node type per satellite spot leaves many solves empty
Cấp 2 satellite, both node types on, 40 solves per row:

| Field | Extras | Hands open / call | Hands per open / call spot | Empty solves |
|---|---|---|---|---|
| 200 | drawn type only (built) | 10 / 16 | 0.33 / 1.60 | **20 of 40** |
| 1,000 | drawn type only (built) | 12 / 19 | 0.40 / 1.90 | **18 of 40** |
| 200 | both types (before) | 10 / 74 | 2.00 / 2.19 | 0 of 40 |

- All 38 empty solves were open spots where the hero shoves any two cards. The poker is right, but there is no decision to drill.
- Open spots fail about 63% of the time (38 of 60) and are drawn 75% of the time when they lag. Four failed attempts in a row then have
  a chance of about 0.475^4 = 5% per job, which shows "Không tìm được tình huống…". Computed, not seen in the app.
- The balance is not reached: about 61% calls. A call spot gives about 4.8× the hands of an open spot, above the 3× limit in the
  `balancedNodes` comment.
- `performance.md` F-1 found the same thing with a separate probe (24 of 40 open-only spots empty, 20 of them at the SB).

**Fix:** in the satellite scenario, use `balancedNodes` only to pick the designated node, and build the extras from the config's node types
(same hero, as before). State in TRAINER.md §8 that satellites are mostly calls. Test: the candidates of an open satellite spot include the
hero's call nodes.

### P-2 (minor): without bounties, Cấp 1 repeats 72o
60 solves per event type, 200 deals per hand:

| | Freezeout | PKO |
|---|---|---|
| Hands from 60 solves | 66 | 58 |
| Fold classes per spot, SB | 1–5 | all spots 20–66 |
| Fold classes per spot, BTN | 20–30 | (same) |
| Spots with 1–2 fold classes | **16 of 66** (15 have only 72o) | 0 |
| Most common fold | **72o, 32% of folds** (about 1 hand in 6) | 62o, 4% |
| Different fold / shove classes dealt | 30 / 73 | 64 / 90 |

The answers are right, and D-1 is fixed: always shoving now scores about 50%. But at SB 8–9bb a student only learns "72o = fold".

**Fix:** `level1Dealable` asks for at least 3 classes on each side. It would reject about 24% of these freezeout nodes and cut 72o to about
11% of folds (estimated from the table, not run). PKO is unaffected.

### P-3 (minor): wrong short-handed note when a level is on
`DrillTab.tsx` line 518: with the settings at the final table and any level active, `locked` skips the range text, so the panel falls through
to "Giai đoạn này có thể chỉ còn 3 người trong giải: drill chơi bàn 3 người". At Cấp 1 and 2 the drill plays mid or bubble tables. Before this
package the 8-max preset (8 left) showed no note. Found by reading the code, not in the browser.

**Fix:** show both notes only when `!locked`. For levels, change "Số ghế và loại tình huống vẫn theo cấu hình" to "Số ghế tối đa và loại tình
huống vẫn theo cấu hình; bàn cuối có thể ít người hơn", because Cấp 3–4 now deal 3–8-handed tables.

### P-4 (minor): Cấp 1 fold variety jumps at the 5-class limit
With 4 clear folds a BTN spot deals every pure fold beyond 0.5bb; with 5 it deals only those 5. Chip EV, equal stacks: BTN 10bb has 29 fold
classes, BTN 11.5bb has 5, BTN 13bb has 7. The answers stay right.

**Fix:** raise `CLEAR_SIDE_MIN` to about 12, or top up with the next-clearest classes.

## Checked and fine

**Final table, 3–7 left** (30 solves each for ICM and PKO, 92 nodes)
- Every reported node converged, sums to 30bb × players and always plays AA.
- 90 were real decisions, 2 were rare, and none that reached the student were any-two. 2 of 30 PKO solves gave no hand.
- Open / call hands: 23 / 21 in ICM, 22 / 23 in PKO.
- Ranges make sense. ICM BB calls 6.6% vs an HJ 14bb shove (6 left), and 87.5% vs a 4bb BTN shove (3 left).

**Units and grades**
- `floor` equals the prize of the last place left at every table size from 3 to 7.
- The own-average unit was never used (0 of 70 nodes; lowest ratio 0.51 vs the 0.30 limit). Without the banked payout it would wrongly apply
  on 50 of 70, so `withSpotUnits` matters here.
- Losses stay in proportion: folding AA costs 3–18bb of the hero's own stack, and calling 72o vs a tight shove costs 2–14bb.

**Cấp 1 answers are right**
- The taught answer was graded Best on all 24,800 deals. The closest hand is 0.50bb from the line in freezeout and 1.00bb in PKO.
- Second model with a min-raise option (chip EV, BTN and SB at 10, 11.5 and 13bb): it folds none of the taught shoves, opens none of the taught
  folds, and never prefers a raise to the jam by more than 0.3bb. It has no SB limp and no bounties, so PKO was not cross-checked.
- PKO any-two: 4 of 60 solves were skipped and drawn again.

**Cấp 2–3 balance** (25 solves each): Cấp 2 ICM 29 / 28, Cấp 2 PKO 33 / 31, Cấp 3 ICM 20 / 23 open / call hands, no empty solves.

**Copy:** the Cấp 1 text ("8–13bb, tay rõ ràng (mô hình push/fold)") and the Tự chọn final-table note are clear and honest.

## Not checked
- Cấp 3 PKO (the run hit its time limit), other table sizes, and the UI in a browser.
- SB limping. At 8–13bb it is a real option, which is why the "mô hình push/fold" label must stay.

## Ideas
- Satellite: a rare "shove any two" hand is a real lesson. Show it as a tip instead of only dropping it.
- Show "còn N người" next to the payouts at short-handed final tables, since N now changes from hand to hand.
