# Poker-critic: T-A (T-2 difficulty levels, T-4 session report and "Drill lại")

Worktree `/home/user/wt-T-trainer`, branch `feat/T-trainer-phase2` at `cad641f`. Read-only audit. `src/` was not edited.

**Measured.** I ran `qa/scripts/pc-TA-cap1-small.ts`: Cấp 1, chipEV, early stage, GG preset with 1000 runners, 4 solved open-shove nodes, 300 Cấp 1 deals per node, the solver path the worker uses.

**Not run.** The full sweep `qa/scripts/pc-TA-levels.ts` (Cấp 1 and Cấp 2, all four stages, ICM, scored by simulated players) was rejected twice in this session, so I did not run it.

**Other sources.** The binomial figures are exact hand calculations. The Cấp 2 accuracy figures come from the B-6 measurement in `qa/reports/B-6/poker-critic.md` (P-8), which used hard share 0.6. Cấp 2 uses 0.8.

## Answers in brief
1. **Cấp 1 is not trivially easy, and it is not only AA/72o.**
   - Clear classes make up 53–61% of combos per node. The cutoff sits right at 0.5bb from the line, e.g. J5o shove SB 7bb (+0.53bb) and T7o fold CO 11.5bb (−0.52bb).
   - But the correct answer is badly lopsided per node: at SB 7bb, 98.5% of the clear combos are shoves (P-2).
   - Some "clear" hands still need chart knowledge (P-3).
2. **Thresholds are reasonable as a start.**
   - The promotion check runs on a sliding window after every answer, so it is lenient. Demotion at n = 15 is the noisiest point.
   - At Cấp 2 the EV-weighted accuracy is driven by the 20% non-hard deals, so the accuracy gate barely measures the hard hands it is meant to test (P-1).
   - At Cấp 1 accuracy behaves sensibly. A wrong answer there is always Mistake or Blunder, so Best/Correct % = % right.
3. **Replay is faithful on stacks, seats, ante, field size and players left. The note is incomplete.**
   - The bounty *value* (share, progressive) also comes from the current settings, but the note says bounty is rebuilt exactly.
   - A payout change can turn a recorded bubble spot into a non-bubble spot with no warning (P-4).
4. **Breakdown labels and buckets are correct.**
   - Replays are mixed into every breakdown and the headline stats (P-5).
   - Worst mistakes ranked by bb across chipEV and ICM is acceptable, with one caveat (P-7).
5. **Copy:** one claim can be false ("cả call", P-6), plus small terminology points (P-8).

## Findings

### P-1 (major): At Cấp 2 the accuracy gate barely measures the hard hands, and Best/Correct is lenient on them
- **Evidence:**
  - Cấp 2 deals 80% hard hands, i.e. |EV diff| ≤ 0.5bb, or boundary hands ≤ 1bb. The other 20% are uniformly random, and their stakes are often several bb.
  - EV-weighted accuracy = 1 − Σloss/Σstake, so the random 20% dominate the denominator.
  - B-6 (P-8) measured a player who is right on every hand > 0.5bb from the line and wrong on every closer hand, at hard share 0.6. Accuracy was 92.3 early, 88.8 bubble, 70.7 ITM and 68.5 FT.
  - All four are above the demotion line of 60, and two are close to the promotion line of 90.
  - A player who never gets a close hand right is therefore never demoted on accuracy. In early and bubble spots, they are also not far from passing the accuracy gate for promotion.
  - On the Best/Correct side, a wrong answer on a hand within 0.05bb of the line, or played ≥ 25% by the solver with loss < 0.3bb, still grades Correct. So Best/Correct is also forgiving on exactly the hands Cấp 2 deals.
  - Not re-measured at 0.8. Run `qa/scripts/pc-TA-levels.ts`; it prints a "top20 / top35 / coin / always" player per stage and level.
- **Fix:** compute the adaptive metrics on the hard-dealt decisions only, which the window can store: `h: spot.hard`.
  - Promote from Cấp 2: Best/Correct on hard hands ≥ ~75% (hard ≥ 20 in window).
  - Demote: Best/Correct on hard hands < ~50%.
  - Keep EV accuracy for Cấp 1 only, where it is meaningful.
  - Alternatively, use stake-capped accuracy: cap each decision's stake at e.g. 2bb, so a few AA/72o stakes cannot drown everything else.

### P-2 (major): At Cấp 1 the right answer is nearly constant within a node, so "always shove" or "always fold" passes many spots
- **Evidence:** measured with `pc-TA-cap1-small.ts`, chipEV early. Share of the clear combos that are shoves, per node:

  | Node | Eff. stack | Solver shoves | Clear combos | Of clear combos, shove |
  |---|---|---|---|---|
  | SB | 7bb | 80.9% | 61.4% | **98.5%** (the only clear fold is 72o) |
  | UTG | 5bb | 33.3% | 52.9% | 33.3% |
  | CO | 11.5bb | 32.5% | 55.1% | 30.4% |
  | UTG | 11bb | 18.9% | 56.0% | **14.8%** |

  Over 1,200 Cấp 1 deals:

  | Player | Best/Correct | Accuracy |
  |---|---|---|
  | solver majority | 100% | 100 |
  | always fold | 54.6% | 37.6 |
  | always shove | 45.4% | 62.4 |

  - Over a mixed window, the accuracy gate correctly stops both one-button strategies from promoting.
  - But within a single SB spot, the drill teaches "shove" and nothing else. In EP spots it is mostly "fold".
  - A student gets little signal on *where* the line is, which is the point of push/fold training.
  - Combo weighting also makes offsuit trash and offsuit broadways dominate.
- **Fix:** in `dealForLevel(…, 1)`, first draw the target answer at 50/50 (shove / fold), then draw a clear class of that answer, combo-weighted. If one side is empty (SB 7bb has no clear fold besides 72o), fall back to the other side. This keeps "no hard hands" and makes every node a two-sided test. A 60/40 split toward the node's majority is also fine.

### P-3 (minor): "Clear" starts at 0.5bb from the line, so Cấp 1 includes hands a beginner cannot know without a chart
- **Evidence:** the measured weakest clear shoves and strongest clear folds per node:

  | Node | Weakest clear shoves (EV diff) | Strongest clear folds (EV diff) |
  |---|---|---|
  | SB 7bb | T5s +0.50, 86s +0.51, J5o +0.53, T7o +0.59 | — |
  | CO 11.5bb | JTs +0.55, QTs +0.60 | J3s −0.52, T7o −0.52 |
  | UTG 11bb | KQs +0.74 | Q8o −0.51, K7o −0.54 |

  - These are "away from the line", not "obvious". The level label says "tay rõ ràng", and the demote banner says "luyện lại các tay rõ ràng".
  - This is acceptable pedagogy (it is still easier than Cấp 2), but the gap between Cấp 1 and Cấp 2 is only the 0.5 → 1bb band.
  - The spec's "never a hard hand" also has an exception: if `clearClasses` is empty, `dealWeighted([], 1)` deals uniformly random cards, which may be hard. It is flagged `hard: false` and is documented.
- **Fix:** raise the Cấp 1 margin to |diff| ≥ 1bb, or to "≥ 1bb or in the top/bottom third of the node's ranking by diff". Keep 0.5–1bb for Cấp 2's non-hard share. Alternatively, keep the threshold and rename the level to "tay xa ngưỡng".

### P-4 (major): The replay note overstates fidelity: bounty value and the stage context come from the current settings
- **Evidence (code):**
  - `replaySpot` rebuilds on `withFieldSize(base, fieldSize)` → `drillStageSettings` (`withTableSize`, `withEventType('pko')` if needed, `withStage`) → `gameFromSettings`.
  - The record stores bounty **units** only. `game.bounty.share`, `progressive` and `buyIn` (`bbPerBuyIn(s, share)` in chipEV, `1/poolBuyIns(fieldSize, share)` in ICM) come from the current settings.
  - If the user's current event is not PKO, `withEventType(s,'pko')` applies the default PKO share. So "bounty" is not rebuilt exactly: a 1× bounty can be worth a different number of bb than when the spot was played.
  - The payouts come from the current site or custom table, rescaled to the recorded field. A spot recorded as a bubble (players left = paid + 1) can replay as 3 off, or deep in the money, if the user changed site or payout table. The decision then changes completely, but the stage label still says "Bubble".
  - The off-table field uses `STAGE_AVG_STACK_BB` (a constant, so stable), unless players left ≤ n, in which case the table mean is used. Both are fine.
  - What is faithful: stacks in action order (the inverse-`seatOrder` mapping is correct), hero and opener, ante (overridden with the recorded ante), mode, field size, players left, and short-handed n (the smallest table size ≥ n).
  - Re-dealing a new combo of the same class is fine for push/fold: the solver works per class.
- **Fix:**
  1. Change the note to: "Dựng lại đúng stack, vị trí, số bounty và tay; payout và cấu trúc bounty (tỉ lệ, progressive) theo thiết lập giải hiện tại, nên EV có thể khác lúc chơi." Also update the spec text.
  2. Store a small fingerprint in `DrillSpotSummary`, either `paid` (number of paid places) or a hash of the payouts and bounty share/progressive. When it differs, show "Thiết lập giải đã đổi kể từ lúc chơi — kết quả có thể khác" on the replay banner.
  3. Optionally skip the item (count it in `SKIPPED_NOTE`) when `paid` changed and the recorded spot was within ~10% of the bubble.

### P-5 (minor): Replays are mixed into the session's headline stats and breakdowns
- **Evidence:**
  - `sessionReport` passes every record, including `spot.replay === true`, into `stats`, `byStage`, `byNode`, `byPosition` and `byDepth`. Only `byLevel` separates them (group "Drill lại").
  - Replays are a selection of the user's worst spots, so they pull session accuracy down and skew the position and depth tables toward past leaks. The same applies to the history aggregates.
  - The adaptive window correctly excludes them.
- **Fix:** compute the headline `StatsLine` and the four breakdowns on non-replay records. Show replays as a separate line: "Drill lại: g/k Best/Correct, EV mất x bb". Worst mistakes can keep them, since dedupe already merges a replay with its original spot.

### P-6 (minor): The Cấp 2 label and the promotion banner promise call spots that may not come
- **Evidence:**
  - The level option "Cấp 2 — Trung bình (tay sát ngưỡng, **cả call**)" and the banner "Lên Cấp 2 … **và có cả call vs shove**" promise call spots.
  - But `levelConfig(c, 2)` keeps the config's node checkboxes, which stay enabled at Cấp 2. With "Call vs shove" unchecked, Cấp 2 never deals a call.
  - The default config has both, so this only bites users who changed it.
- **Fix:** either force `nodes: ['open','call']` at Cấp 2 (and disable the checkboxes, as the spec's "Under a level … node checkboxes are disabled" implies), or make the copy conditional: "(tay sát ngưỡng, theo loại tình huống đã chọn)".

### P-7 (minor): Ranking worst mistakes by bb across chipEV and ICM is acceptable, with a caveat
- **Evidence:**
  - ICM `ev_loss_bb` = loss in pool share / the hero's marginal chip value. A big stack (low marginal chip value) has its ICM losses inflated in bb relative to their $EV, and a short stack has them deflated.
  - So in a mixed session, a big-stack bubble mistake can outrank a short-stack one that costs more of the prize pool.
  - This is consistent with how grades are assigned (the same unit), so it is not wrong. The % pool column helps.
- **Fix:** keep bb as the single sort key, and add a tooltip on "EV mất": "ICM: quy ra bb theo giá trị chip của chính bạn". Optionally break ties within ICM-only sessions by `ev_loss_icm`.

### P-8 (minor): Promotion and demotion statistics (noise)
- **Evidence:** exact binomial, single window, Best/Correct gate only.
  - Promotion needs ≥ 26/30, which is 86.7%, not 85%. The probability of passing at the first check, by the player's true Best/Correct rate p:

    | p | P(pass at first check) |
    |---|---|
    | 0.90 | 82% |
    | 0.85 | 52% |
    | 0.80 | 26% |

  - The check repeats on a sliding window after every answer, so a steady 80% player will usually promote within a few dozen more hands. That is lenient but harmless: promotion only makes the drill harder, and Cấp 2 can demote.
  - Demotion needs ≤ 8/15 at n = 15. A solid 70% player is demoted at the 15th answer with probability 13%, plus more chances as the window grows to 30. That is a fairly noisy demotion for a reasonable Cấp 2 player.
  - At Cấp 1, with clear hands only, Best/Correct % equals % right exactly: a wrong clear answer always loses ≥ 0.5bb at freqChosen ≤ 2%, so it is Mistake or Blunder. Accuracy is then stake-weighted % right and dominated by premiums. The two gates are consistent there.
- **Fix:** for demotion, use n ≥ 20 or a Wilson lower bound. Make the UI line match the actual integer threshold ("≥ 26/30"), or set PROMOTE_GOOD so that 85% of 30 is reachable, i.e. state it as "≥ 26 trên 30". The spec already marks these as heuristics to tune.

### P-9 (minor): Copy and terminology
- **Correct as checked:**
  - The level, report and banner strings match the spec. The Vietnamese is natural.
  - Stage labels (Đầu giải (early) / Bubble / ITM (vừa vào tiền) / Bàn cuối (final table)) are fine.
  - Position labels (UTG, UTG+1, UTG+2, LJ, HJ, CO, BTN, SB, BB; 6-max UTG/HJ/CO; HU SB/BB) all fall in `POSITION_ORDER`, so position group counts sum to n.
  - The depth buckets are upper-inclusive and correct. "15–20bb" is never exceeded because MAX_BB = 20.
- **Problems:**
  - "Bạn chọn → Nên chọn" shows raw English action words (`shove → fold`). That is acceptable poker slang, but it is inconsistent with the Vietnamese around it. Keep it, or map to "shove / call / fold" in a badge style.
  - "% pool" in the worst-mistakes table: in PKO it is the non-bounty pool (open B-6 P-10). Use "% quỹ thưởng".
  - "Open shove (được fold tới)" as a group label is fine.
  - The report header shows "0 phút" for one-decision sessions. Show "< 1 phút".

## Ideas
- **Per-node weakness map in the report:** show where the misses are, e.g. a grid of hand classes by "too loose / too tight" across the session (shove or call with negative EV vs fold with positive EV). "Bạn shove quá rộng ở SB 8–12bb" is the most actionable feedback push/fold students get.
- **Leak summary line:** split EV lost into "too loose" (played a −EV hand) vs "too tight" (folded a +EV hand). Most MTT students have a one-sided leak (calling too tight on the bubble, shoving too loose early).
- **Spaced repetition for "Drill lại":** re-queue a replayed spot that is still wrong a few hands later, and retire it after two correct answers.
- **Cấp 1 → Cấp 2 bridge:** at Cấp 1, after a wrong answer, show the node's range grid with the hand highlighted. Clear hands are where a student learns the chart's shape.
- **Level ladder by node type:** track the adaptive level separately for open and call nodes. Calling ranges vs shoves (especially ICM bubble calls) are much harder than opens, and one shared level blurs them.

## Scripts
- `/home/user/wt-T-trainer/qa/scripts/pc-TA-cap1-small.ts` (ran, about 1 minute): Cấp 1 clear-class composition and one-button players.
- `/home/user/wt-T-trainer/qa/scripts/pc-TA-levels.ts` (not run in this session): the full Cấp 1/2 × stage sweep, with distribution, |diff| quantiles and simulated players. Running it would confirm or refute P-1 at hard share 0.8.
