# CLR-1 reviewer report

Scope: `git diff origin/main...HEAD` (src/, tests/) on `feat/CLR-1-clear-verdicts`, spec in `docs/BACKLOG.md` ## Next, CLR-1.
Repro scripts: `qa/scripts/CLR-1/reviewer-topnote.review.ts` and `reviewer-replay.review.ts`. Run them with
`npx vitest run --config qa/scripts/CLR-1/vitest.review.config.mts --root .`. They use a `.review.ts` suffix so that
`npm test` does not pick them up, and they write their output to `/tmp/topnote.txt` and `/tmp/replay.txt`.

No critical findings. The number helpers are correct at every converted call site, the grep guards work, and the
fmtInt/fmtNum/fmtBuyIns behaviour matches the spec.

---

## R-1 (major): the B-94 note fires on EV gaps that round to "0.00bb" in 44% of cases, and adds a stack-risk reason where it does not apply — CONFIRMED

`src/lib/drillPreflop.ts:480` (`top`) and `:491-496` (`pfdTopNote`)

`top` is the index of any action whose EV is strictly greater than `ev[best]`, with no tolerance. Mixed and equal-EV
classes are dealt (`stableClass` only rejects classes that are unstable or lose a lot). At equilibrium, the actions such
a class mixes have almost the same EV, so the note fires whenever the action named best is the most-played one and the
top-EV action leads it by a tiny margin. A sweep over the shipped grid (ring 15/25/40/60bb, every usable node, every
dealable class, with chosen = best) gave:

- 45,693 dealable (node, class) pairs; the note appears on 1,111 of them;
- **487 of those 1,111 notes print "0.00bb"**, and another 215 print "0.01bb".

Examples from the output:
- `pf-bb1-ring-o2-s15 vsRaise 55: " (Fold EV cao hơn 0.00bb; mô hình coi là ngang nhau)"`
- `pf-bb1-ring-o2-s15 vsRaise JTs: " (All-in 15bb EV cao hơn 0.00bb nhưng đặt cả stack; mô hình coi là ngang nhau)"`

What goes wrong for the player: the verdict reads "X là lựa chọn tốt nhất với 55 (Fold EV cao hơn 0.00bb …)". That is
noise, and it contradicts the verdict for no visible reason.

Second problem: the clause "nhưng đặt cả stack" is added whenever the top action is an all-in, even at 15bb. There, the
tie rule that picked best is the general one (`BEST_TIE_BB`: the most-played option within 0.05bb), not the deep-jam
rule (`DEEP_JAM_BB` 30, `SMALL_PLAY_BB` 20). At 15bb a jam is the normal play, and calling the stack risk the reason
teaches the wrong lesson.

Fix:
- Show the note (and set `top`) only when `ev[top] - ev[best] >= 0.005`, so the gap never displays as 0.00. Better
  still, use a teaching threshold such as `EV_TIE_BB`.
- Add "nhưng đặt cả stack" only when the deep rule actually applied: the top action is an all-in and `stackBb` ≥
  `DEEP_JAM_BB`, or ≥ `SMALL_PLAY_BB` for the SB-first-in and big-pair cases. `scorePreflop` already receives
  `stackBb`/`node`.
- Add a regression test with a 1e-6 gap.

## R-2 (major): replaying an FT-bubble hand ("Drill lại") shows the wrong event size, bringing back the U-3 contradiction — CONFIRMED

`src/lib/drillReport.ts:249` (replay `tableSize = smallest TABLE_SIZES ≥ n`), read by `src/lib/drill.ts:229-231`
(`spotTableLabel`) and the `DrillRun.tsx:627` header

A record does not store the event's table size. When it is rebuilt, `tableSize` becomes the smallest size that seats the
record's players (2, 6, 7, 8, 9), so a 5-seat FT-bubble hand is replayed with `tableSize` 6. Output:

```
8-max original: Bubble bàn cuối · bàn 5 người (giải 8-max) · còn 9
8-max replay:   Bubble bàn cuối · bàn 5 người (giải 6-max) · còn 9
9-max replay:   Bubble bàn cuối · bàn 5 người (giải 6-max) · còn 10
7-max replay:   Bubble bàn cuối · bàn 4 người (giải 6-max) · còn 8
```

In a 6-max event, 9 left is one table plus three players, not the final-table bubble. The header contradicts itself
again, on exactly the hands a player replays after a mistake.

Fix:
- Store the event's `tableSize` in `drillRecord().spot` (for example `ts`) and use it in `inputOf` when present.
- For older records, derive it from `tourneyPrint`, or omit the "(giải N-max)" part when it is unknown.
- Add a test: FT-bubble record → `replaySpot` → `spotTableLabel` names the original event size.

## R-3 (minor): the B-95 rule "one label for header and report" is not met for "Bàn của tôi" records or the history panel — CONFIRMED

`src/lib/drillReport.ts:137,141`, `src/lib/drill.ts:1019`, `src/components/DrillTab.tsx:691`

- **"Bàn của tôi" records.** The header shows `STAGE_LABELS[table.stage]` (`DrillRun.tsx:627`). The report shows
  `DRILL_STAGE_LABELS[r.stage]` where `r.stage = drillStageOf(table.stage)`. The repro gives:
  - header "Gần bubble", report "Bubble";
  - header "Bubble bàn cuối (còn 1 bàn + 1 người)", report "Bàn cuối (final table)".
- **History panel.** "Lịch sử" (`drillHistory` `byStage`, keyed by `r.stage`) still files random-table FT-bubble hands
  under "Bàn cuối". The session report now has a separate "Bubble bàn cuối" row, so the same hand is filed differently
  in two places.

Fix:
- In `stageKeyOf`/`recordStageLabel`, use `s.table.stage` for table records (map `ftBubble` to FT_BUBBLE_LABEL and
  `nearBubble` to its own group, or to `STAGE_LABELS`).
- Reuse `stageKeyOf` and `STAGE_GROUPS` in `drillHistory`'s `byStage`. `HistoryGroup<DrillStage>` has to widen to
  string keys, and the `DrillTab.tsx:691` label lookup changes with it.

## R-4 (minor): when the player picks the top-EV action, the verdict still names a different "best" and prints "EV mất 0.00bb" — CONFIRMED (by code)

`src/components/PreflopDrill.tsx:402`, `src/lib/drillPreflop.ts:493`

With chosen = top ≠ best, `lossBb` is 0 and the grade is 'best'. The chosen ≠ best branch still renders "Bạn chọn
All-in; tốt nhất là **Call** — EV mất 0.00bb (All-in có EV cao nhất bảng, hơn Call 0.02bb — …)". The note avoids
calling it wrong, but the line still reads as a correction under a "Chuẩn" badge. The spec says: "never tells a player
that a jam within 0.02bb is wrong".

Fix: when `ans.top === ans.chosen`, use the chosen = best wording ("All-in có EV cao nhất bảng; mô hình coi Call là
ngang nhau") and drop "EV mất 0.00bb".

## R-5 (minor): showing accuracy as an integer can display the promotion threshold without promoting — CONFIRMED (by reasoning)

`src/components/DrillLevelUi.tsx:48`, `src/components/DrillStatsLine.tsx:13`/`:21` (`toFixed(0)`), against
`drillLevel.ts:423` (`s.accuracy >= PROMOTE_ACC`, 90)

A window accuracy of 89.6 shows "Accuracy 90/100", next to the rule "Lên cấp khi … Accuracy ≥ 90", and the player is
not promoted. This already existed on the level line. CLR-1 spreads the same rounding to the session StatsLine and every
table, where 89.6 was visible before. goodPct vs `PROMOTE_GOOD` has the same issue.

Fix: show `Math.floor` (or `Math.floor(x * 10) / 10` if you keep integers only for "display ≥ threshold ⇒ passes")
wherever a value is compared with a promotion threshold, or at least in `LevelProgress`. Put it in `accText` so there
is one helper.

## R-6 (minor): the same ICM loss still has other formats on neighbouring screens — CONFIRMED

- `src/components/SessionReport.tsx:138`: the per-hand loss is still `(r.ev_loss_icm * 100).toFixed(4)% pool`, the
  4-decimal format B-107 removed from the verdict. The player sees "0.59bb" in the verdict and "0.0123% pool" for the
  same hand in its report.
- `src/components/TourneyRun.tsx:487,572,603`: the buy-in loss uses `toFixed(3)` and is not routed through
  `fmtBuyIns`, so it does not follow the B-96 convention (at most 2 decimals, or 3 significant digits below 0.01).

Fix: use `pctShare`/`fmtBuyIns` in all of these places.

## R-7 (minor): `fmtBuyIns` prints exponent notation below 1e-6; the feedback's `$EV` row lost the non-finite guard — CONFIRMED (helper) / PLAUSIBLE (input)

`src/lib/format.ts:34`, `src/components/DrillFeedback.tsx:43`

- `fmtBuyIns(1e-7)` returns `"1e-7"` and `fmtBuyIns(2.5e-8)` returns `"2.5e-8"`, because `String(Number(toPrecision(3)))`
  switches to exponent notation. A tiny aggregated ICM loss in `StatsLine` (`= {fmtBuyIns(buyIns)} buy-in`) can reach
  that range.
- `formatEv` returned "—" for a non-finite EV. The new inline `ev()` prints "NaN buy-in (NaN% pool)", or "NaNbb" for
  chipEV.

Fix:
- In `fmtBuyIns`, clamp: `|x| < 0.001` → `"<0.001"`, mirroring `pctShare`. Otherwise use
  `x.toLocaleString('en-US', { maximumSignificantDigits: 3 })`, which never gives an exponent at these sizes.
- Keep the `Number.isFinite` guard in `ev()`.

## R-8 (minor): B-95 implementation departs from the literal spec — CONFIRMED (needs a decision, not necessarily a bug)

`src/lib/drill.ts:208-231`, `src/lib/drillField.ts:134-135`

The AC says "Bubble bàn cuối" only when players left = seats + 1, and asks for a fix to the draw. The branch keeps the
draw (9 left at 8-max → tables of 5 and 4, `drillSeats`) and instead labels the table "bàn 5 người (giải 8-max)".

This matches a real tournament better than the literal AC, and the tests assert the new rule (`left = tableSize + 1`).
However, the AC text and `tests/clr1.test.ts` now disagree. Product-manager and poker-critic should confirm the reading
and update the AC wording in `docs/BACKLOG.md`.

---

## Checked, no issue

- **Number helpers.** `fmtInt`/`fmtNum`/`fmtBuyIns` are correct at every converted call site: `icm.ts`, `tournament.ts`
  (including `parsePayoutTable`'s `fmt` and `fieldLabel`), `preflopStudy.ts`, `MultiPushFold`, `EquityTab`,
  `SolverTab`, `StudyTab`, `PlayMini` (blinds are even, so `chips(big/2)` is never fractional), `TourneyRun` (Math.round
  replaced by Intl rounding; identical for non-negative values), `customDrill`, and `DrillRun`.
- **Grep guard.** The remaining `toLocaleString` calls are the date helper, `TournamentSettingsDrawer` (`en-US`, fine)
  and `IcmTab` (excluded on purpose, UX-3a).
- **B-94 tie rule.** `pfdTopNote` agrees with `preflopReport`'s tie rule (best ≠ top only within `BEST_TIE_BB` / 0.1 /
  0.2bb), so "mô hình coi là ngang nhau" is always true. The loss stays measured against best and the note says so.
- **Report groups.** `STAGE_GROUPS`/`stageKeyOf` in `sessionReport` are consistent with `policyAllows`/`isFtBubble`
  for random tables.
- **React.** No new effects or state. `PreflopStudy`'s `whyOpen: false` default and the move of `<details>` after
  `Results` are fine; `onToggle` still persists the state. The DrillFeedback row keys are unique. The duplicate
  `<Term id="ev-loss">` in StatsLine is fine (the id is not a DOM id).
- **Smoke.** The `smoke.cjs` updates match the new text. `replace(',', '')` handles stacks below 1,000,000.
