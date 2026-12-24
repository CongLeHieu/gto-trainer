# DRILL-3 code review (reviewer)

Diff `origin/main...HEAD` at fee205f. **Do not ship before R-1 is fixed.** 1 major, 3 minor.
Not run: full test suite, browser. R-1 numbers come from real solves in a throwaway script (not committed).

## R-1 (major, CONFIRMED): satellite drills lose most of their hands, and can stop with "Không tìm được tình huống"
`src/components/DrillRun.tsx:196` and `:199`; `src/lib/drillSatellite.ts:142` (`rest`).

`prepare` narrows `cfg.nodes` to one type for every generator. `satelliteSpot` also uses `c.nodes` to build its extra
candidates (the same hero's other nodes). An open spot has no other open node for that hero, so it is left with 1 candidate;
before, it also had the hero's call nodes. If that open is any-two (`skipDegenerate`), the solve gives nothing.

Cấp 2, GG preset as a satellite, both node types on, same seed:

| | main (both types) | branch (one type) |
|---|---|---|
| planned hands per solve (3,000 spots) | 2.44 | 1.35 |
| solves planned with a single hand | 16% | 78% |
| hands per solve (60 solves) | 2.15 | 0.85 |
| solves with no hand | 1 / 60 | 25 / 60 |

- **Error:** at 25/60 empty solves, 4 in a row (`ATTEMPTS`) is about 3% of `prepare` calls if independent. It throws `NO_SPOT`, a
  `DrillSetupError`, which is not retried in the background, so the run stops at "Thử lại" once the queue is empty.
- **Self-reinforcing:** empty opens add nothing to `given`, so open stays the lagging type and is drawn 75% of the time.
- **Waiting:** satellite solves were already the slow case (median about 3 s, `DEEP_BUFFER_HANDS` comment).
- The design review assumed "satellite spots mix both types in one solve"; the code no longer does that.

**Fix:** keep both types for the extras. Pass `base` to `satelliteSpot`, or pass the balanced type only for the designated node and
build `rest` from `base.nodes`. The call share then stays high in satellites (73% planned on main); say so in docs/TRAINER.md §8.
Add a regression test on candidates per satellite open spot.

## R-2 (minor, CONFIRMED by reading): wrong table note under a level
`src/components/DrillTab.tsx:516-518`. The new final-table note is limited to `!locked`, but the fallback note is not. With tournament
settings at the final table (`draft.stage = finalTable`) and any level on, `left` is now 3, so the panel says "Giai đoạn này có thể chỉ
còn 3 người trong giải: drill chơi bàn 3 người" while Cấp 1 deals mid-stage 8-handed tables. On main `left` was 8, so no note showed.

**Fix:** put `!locked &&` on both branches.

## R-3 (minor, CONFIRMED by reading): the same note is wrong for split tables
Same lines. `seats` is computed from the fewest players only. When a mid range starts at 9 left on 8-max, the note says "drill chơi bàn 5
người", but 16 left deals 8-handed. The design review asked to keep the note to `left < tableSize`.

**Fix:** use that condition, or give a seat range.

## R-4 (minor): stale comment and unused rule
- `prepare`'s doc comment in `DrillRun.tsx` still says Cấp 1 skips nodes "with only hard hands". It now skips every spot without a clear
  hand of both answers.
- `clearClasses` (`src/lib/drillLevel.ts:249`) is no longer called in `src/`; only tests and QA scripts use it. `clearSides` repeats its
  rule, so the tests on `clearClasses` no longer guard what Cấp 1 deals. Build one from the other, or remove it.

## Checked, no finding
- **`level1Dealable` vs `ATTEMPTS`** (40 spots each): no usable hand in PKO 8-max 5, 6-max 2, HU 3; freezeout 8-max 0, 6-max 0, HU 5. At the
  worst rate (12.5%) 4 in a row is about 0.02%.
- **`rescaleStacks`:** sum, bounds, fixed seats and equal-stack rounding hold; the fallback BTN open still passes the node rule.
- **`playersLeftRange` / `drillSeats`:** heads-up tables, empty ranges, satellites and the final-table bubble are consistent with
  `isFtBubble` and `policyAllows`. `drillConfigErrors` still checks the preset players left.
- **`given`:** counted after the level filter and only for the current generation, reset by `stopRun`, not touched by replays or "Bàn của
  tôi". Two jobs in flight can draw from the same counts, and hands dropped by a level change stay counted; both only shift the balance a
  little.
- **Replay / stored history:** 3- to 5-handed records replay with table size 6, but their own seats, stacks and players left. The
  "settings changed" fingerprint does not include the table size. Old 8-handed records with 9 left are still the final-table bubble.
- **Bundles:** `balancedNodes` is in the lazy DrillRun chunk, rescaling in the field chunk; the config panel needs the range and seat
  helpers in `drill.ts`.
