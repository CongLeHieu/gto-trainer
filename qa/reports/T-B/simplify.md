# T-B /simplify — cleanups applied

Branch `feat/T-B-rng-timebank`, worktree `/home/user/gto-trainer`. These are quality changes only and are meant to leave behaviour unchanged. Nothing was committed by the fixer.

**About the commit on the branch:** while the fixer was paused, someone else made a WIP commit `cf31223` ("wip(T-B): simplify cleanups in progress"). It holds items 2–3 and 5–12 (except the DrillRun call sites) and the lib/DrillModes half of item 1. The DrillRun changes (items 1, 2, 4 and 9 call sites), all test updates and the QA script are uncommitted on top of it. The full simplify diff is `git diff 73a9153 -- src tests qa/scripts`.

## Applied

| # | Cleanup | Files |
|---|---------|-------|
| 1 | The `pauses` set in DrillModes is now the only place pause state lives. `Countdown` is reduced to `{ total, used, since }`, and `setRunning(c, running, now)` replaces `setPause`. clockShow and clockPause call it directly with `pauses.size === 0`. `applyPauses` and the reason array are gone, and `startCountdown(total, now, running = true)` takes a boolean. | `src/lib/drillTimebank.ts`, `src/components/DrillModes.tsx` |
| 2 | `scoreModes(r, cls, action, roll)` calls `scoreDecision` itself, so the callback is gone. | `src/lib/drillTimebank.ts`, `src/components/DrillRun.tsx` |
| 3 | `rngScore` became `rngInfo(r, cls, roll, s, timeout)`, which returns `RngInfo`. The `{ score: s, rng }` pass-through wrapper is gone. | `src/lib/drillRng.ts` |
| 4 | `dealModes` is deleted. `show()` has two branches: replay (the replayed class, plus a roll in RNG mode, never `dealRng`) and level (only this branch wraps the deal in `dealRng`). `timerStore` gets its `left`/`total` when clockShow creates a timed clock. | `src/components/DrillRun.tsx`, `src/components/DrillModes.tsx` |
| 5 | `windowStats` is one loop over `WindowEntry` that returns a typed `WindowStats` with only what levelGate and LevelProgress read (`n`, `goodPct`, `accuracy`, `hardN`/`hardGood`/`hardGoodPct`, `timeouts`, `mixedN`/`mixedFollowed`, `msN`/`medianMs`). The followed-roll override is a single explicit line, `ok = isGood(e.g) \|\| e.f === true`, documented in the doc comment. It no longer builds fake spot objects or grades for `drillStats`, and `drillLevel.ts` no longer imports `drillStats`. | `src/lib/drillLevel.ts` |
| 6 | Added `memoImport(load)`. lazyRetry's `get` and DrillTab's `runReady` both use it. | `src/components/lazyRetry.tsx`, `src/components/DrillTab.tsx` |
| 7 | Added `fmtSecs(ms)` in `lib/format.ts`, re-exported from `display.ts`. It is used in modesText, LevelProgress and TimerBar. | `src/lib/format.ts`, `src/components/display.ts`, `DrillStatsLine.tsx`, `DrillTab.tsx`, `DrillModes.tsx` |
| 8 | levelBanner is built from per-level data: a `DOWN_NOTE` record, an `upNote` map and one template. The LevelProgress text is built from parts arrays (stats joined with " · ", up / down rules) instead of chained ternaries. | `src/lib/drillLevel.ts`, `src/components/DrillTab.tsx` |
| 9 | Whether the clock is timed comes from `Number.isFinite(clock.c.total)`, so the `timed` field is gone. `clockShow(p, live, onTimeout)` reads `p.modes.timebank`. | `src/components/DrillModes.tsx`, `DrillRun.tsx` |
| 10 | `modesText(s)` is computed once per StatsLine render. | `src/components/DrillStatsLine.tsx` |
| 11 | Took the first option (simpler): `DrillStats` keeps sums and counts (`msSum`, `timedMsSum` replace `avgMs`, `timedAvgMs`), and modesText divides at display time. `timedN = isNum(sp.tb)`. | `src/lib/drill.ts`, `DrillStatsLine.tsx` |
| 12 | Added `actName(a, word)` in `drill.ts`, used in DrillFeedback (×2) and rngLine. Removed the `rng: { ...rng }` copy in `drillRecord`. clockStop replaces the clock's `live` and `onTimeout` with no-ops. | `src/lib/drill.ts`, `src/lib/drillRng.ts`, `DrillFeedback.tsx`, `DrillModes.tsx` |

### Checks that behaviour is unchanged
- **Item 8, rendered text.** A temporary vitest compared the old and new code for LevelProgress (levels 1–4, empty window and a full window) and levelBanner (up/down × levels 1–4 × three node sets). All 32 cases gave identical strings. The browser scripts also check these strings: "Lên cấp nếu ≥ 75% sau 20 tay khó.", "thời gian trung vị … s. Lên cấp nếu …", "≤ 6.0 s.", and the up/down banners for Cấp 1–4. They all pass.
- **Item 11, `timedN = isNum(sp.tb)`.** The old rule was `tb || timeout`. A timeout only happens on a hand that has a timebank: clockStop only reports `expired` for a finite total, and `onTimeout` only fires on timed clocks. `answerSpot` stores `tb` whenever `modes.timebank` is set. So every timeout record also has `tb`, and the displayed numbers are the same. Means are the same sum ÷ count, divided later.
- **Item 5, override semantics.** These are the same as the old grade rewrite to 'correct': goodPct and hardGood count `isGood || f`, and accuracy uses the real loss. The tests for this (`tb-fix` code-review case, now checked through `accuracy`) and the P-4 gate tests pass unchanged.
- **Item 4, timer bar initial state.** The bar is now reset in SpotView's effect instead of during `show()`. `moduleStore` uses `useSyncExternalStore`, so these renders are synchronous and React flushes the passive effect before paint. No stale frame shows up, and the tb-tester timer checks pass.
- **Item 12, clearing callbacks in clockStop.** An answered hand already had `live() === false` through the store, and remounting the same hand sets the callbacks again. A new test, "an answered hand never times out afterwards", covers it.

### Test updates (same coverage, new APIs)
- `tests/tb-timebank.test.ts` and `tests/tb-edge.test.ts`: the countdown tests use `setRunning` and `startCountdown(…, false)`. The stats tests read `msSum / msN`.
- `tests/tb-rng.test.ts`: the tag checks go through `rngInfo`. The "grade unchanged" check goes through `scoreModes(...)` and equals `{ score: scoreDecision(...), rng }`.
- `tests/tb-fix.test.ts`: the P-1 check runs `scoreModes(r, h, a, roll)` for every roll and both actions and expects score = `scoreDecision`. The clock tests use hand objects `{ modes: { timebank } }` as keys. Added the clockStop callback test.
- `tests/tb-edge.test.ts`: the T-1 replay regression now tests `DrillRun.show` directly (exported for tests; DrillRun imports fine under vitest). An RNG replay with `Math.random = 0.1` deals the replayed class with roll 10, while a level-3 hand under the same mock deals the mixed class.
- `qa/scripts/pc-TB-mixed.ts`: switched from `rngScore` to `scoreModes` so it still compiles.

## Skipped
None of the 12 items were skipped.

## Results
- `npx tsc -p .`: passes. The changed test files also typecheck when compiled on their own; the only errors are vite's `import.meta.env` typing in `db.ts`, which happens only in that standalone compile.
- `npm test`: 39 files, 650 tests, all pass.
- `npm run build`: passes.
- Bundle sizes, measured the way the bench size step does it (a `vite build` into `bench/results/dist`, raw / gzip KB). `bench/results/app.json` was not overwritten.

  | Chunk | Before (T-B fix) | Now | Budget |
  |---|---|---|---|
  | DrillTab | 31.37 / 12.32 | 31.60 / 12.38 | 37.1 / 14.4 |
  | DrillRun | 11.12 / 4.94 | 10.89 / 4.84 | 12.8 / 5.7 |
  | drillTimebank | 2.47 / 1.37 | 2.38 / 1.35 | 2.85 / 1.6 |
  | DrillFeedback | 4.59 / 2.19 | 4.67 / 2.23 | 4.85 / 2.35 |

  All four are within budget.
- Browser scripts, run against `npx vite preview --port 4177` with the base URL as the first argument:

  | Script | Result |
  |---|---|
  | smoke.cjs | 131/131 |
  | b6-tester.cjs | 78/78 |
  | ta-tester.cjs | 42/42 |
  | ta-tester-explore.cjs | 46/46 |
  | tb-tester.cjs | 56/56 |
  | tb-tester-explore.cjs | 43/43 |

  None of the scripts had console or page errors. The scripts overwrote `qa/reports/B-6/tester-mobile.png`, which was restored with `git checkout`. The preview server was stopped.
