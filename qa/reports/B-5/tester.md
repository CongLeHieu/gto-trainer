# B-5 tester report — Study tab (branch feat/B-5-study, worktree /home/user/wt-B-5)

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (with the new tests) | pass: 22 files, 390 tests |
| `npm run build` | pass (StudyTab chunk 19.5 kB, 7.45 kB gzip) |
| `qa/scripts/smoke.cjs` (includes the Study steps) | pass, 108/108 |
| `qa/scripts/b3-tester.cjs` (multiway Push/Fold regression) | pass, 75/75 |
| `qa/scripts/b4-tester.cjs` (Nash chart regression) | pass, 68/68 |
| `qa/scripts/b5-tester.cjs` (new, Study tab) | pass, 61/61 (this run skips the T-1 state; see below) |
| Spot picker: open shove from every 8-max position (UTG→SB widens 16.7% → 74.1%), facing shove vs every opener, "middle folded" titles, hero/opener clamping, HU, 6 and 9-max | pass |
| Uniform stacks and slider (1 to 20bb), debounce (15→6→3 in quick succession solves only 3bb and shows the stale warning in between), per-seat stacks (positions, effective stack, slider hidden), 60bb seat | pass |
| Antes none / classic / BB | pass |
| chipEV / ICM single; ICM with players left < table size shows an error, no Solve button, old result marked stale | pass |
| chipEV↔ICM compare: 3 grids, diff summary, BF/RP table (one row per responder), ICM % pool / buy-in detail, 2 borderline lists, EV-model select disabled | pass |
| PKO/KO: bounty checkbox, with/without-bounty compare, fallback to one solve when the event switches to freezeout, KO + ICM compare labels "+ bounty" | pass, except T-1 |
| Grid detail: hover, click/tap selection that stays after the pointer leaves, keyboard focus, Tab, Enter; aria-labels | pass |
| Filters (13/78/78/20/24/169), borderline list (filtered, sorted by abs(EV diff), link selects the hand), villain range grid | pass |
| Forced call (BB at 1bb): "Bắt buộc call", no borderline list, detail shows "bắt buộc" / "—" | pass |
| Huỷ: stops the solve, keeps the previous result marked stale, does not restart on its own, manual Solve works | pass |
| Worker chunk load blocked: Vietnamese error, no retry loop, Solve recovers once the network is back | pass |
| Leaving the tab during a solve and coming back: the result arrives | pass |
| Mobile 390px: no page overflow (single and compare; the detail table scrolls in its box), tapping a cell shows its detail | pass |
| pageerror / console errors (all scripts) | none |

## Failures

### T-1 (major): after per-seat stacks are removed, the Study picker shows a stale state and the bounty checkbox does nothing
Repro (`node qa/scripts/b5-tester-probe-pko.cjs`, default GG PKO settings):
1. Open the Thiết lập giải drawer and set "Stack từng ghế" = `8, 30, 12, 6, 15, 10`. Save.
2. Study → select "Stack từng ghế (thiết lập giải)". The title reads "… 8bb — chipEV + bounty" and "Tính bounty PKO" is checked.
3. In the drawer, clear "Stack từng ghế". Save.

Expected: "Mọi người cùng stack" is selected, and the "Tính bounty PKO" checkbox matches the solve and controls it.
Actual (reproduced): **neither stack radio is checked**, "Tính bounty PKO" **stays checked**, but the title is "… 10bb — chipEV" (no bounty). Unchecking and re-checking the box changes nothing (title stays "chipEV"). Bounty only works again after the user clicks "Mọi người cùng stack".
Cause: `choice.stackSource` stays `'settings'`, and `effectiveChoice` (src/lib/pushfoldMulti.ts:793) silently forces `pko: false`. The UI still renders the raw `choice` instead: src/components/StudyTab.tsx:131 (uniform radio `checked={choice.stackSource === 'uniform'}`) and :151 (checkbox `checked={choice.pko}`). Suggested fix: drive the radios and the checkbox from `effectiveChoice(settings, choice)`, or reset `stackSource` / `pko` when `hasStacks` turns false. Regression test (lib level): see `studyGames … per-seat stacks chosen but none in the settings` in tests/b5-study-edge.test.ts, which documents the fallback. The UI half needs a browser check.

### Observations (not bugs, for the poker-critic)
- Uniform 10bb on the default GG PKO (bounty ≈ 15bb by `bountyBb`) with the bounty checked: the BTN open goes from 43.6% to 100%. The tab already warns that uniform stacks exaggerate the bounty effect.
- Switching Open → Facing keeps the chosen hero seat (e.g. SB call vs BTN). It only defaults to BB when the hero is "Theo thiết lập". This looks intended.
- The heading says "push/fold ≤ 20bb", but per-seat stacks up to 100bb are accepted without a warning (a 60bb seat solves).

## New tests / scripts
- `tests/b5-study-edge.test.ts` (23 tests, all pass):
  - HU nodes
  - rounding and clamping of fractional, negative and huge positions
  - validation of fractional or unknown nodes
  - settings hero not at a short per-seat table (falls back to BTN; HU falls back to SB)
  - ICM players-left error, which also applies to the compare
  - per-seat fallback ignoring pko, while the bounty compare keeps it
  - `vsRange`: empty range, full range, card removal (AA vs AA = 1/1225), NaN or negative weights ignored
  - reach: 1 for UTG and below 1 later, plus the call-node bound
  - monotonicity of the HU BB call range and the 3-handed SB open range as stacks shrink
  - range of P(called) and when equity is NaN
  - determinism
  - BFs: chipEV has none, ICM call has 1, invalid payouts don't throw, winner-take-all gives BF ≈ 1
  - summary thresholds and all-fold / all-play summaries
  - filter partition (T9 is not broadway, AA is not Ax)
  - borderline tie-break / limit 0 / NaN / an empty filter
  - strategyDiff at 0.5 and with identical strategies
  - formatting of the sign, the Unicode minus and "—"
- `qa/scripts/b5-tester.cjs`: full browser run of the Study tab (log: `qa/reports/B-5/tester-b5-run.log`; screenshots go to `$SHOTS`).
- `qa/scripts/b5-tester-probe-pko.cjs`: reproduces T-1.
- `qa/scripts/b5-tester-probe-error.cjs`: worker load error, then recovery.

No `src/` changes, nothing committed. The preview server on :4173 is stopped. The b3-tester run overwrote `qa/reports/B-3/tester-mobile-390.png`, and I restored it with `git checkout`.
