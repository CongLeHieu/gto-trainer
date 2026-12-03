# B-6 /simplify cleanups

Scope: `git diff origin/main...HEAD -- src supabase` on `feat/B-6-tournament-drills`. These are quality changes and are not meant to change behaviour. The exceptions are listed under "Behaviour notes".

## Applied

| Item | Change | Files |
|---|---|---|
| A1 noise floor at the source | `heroChipValue` now returns NaN when the value is below `HERO_CHIP_MIN` (1e-6) × the table's average chip value. The average is taken from the +d ICM evaluation, so no extra ICM call is needed. `heroUnit` becomes `icm && isFinite(hc) && hc > 0 ? hc : chipValue`. `formatDiff` treats NaN, ±Infinity and undefined as absent, which also fixes the Study tab. | src/lib/study.ts, src/lib/drill.ts |
| A2 mirrored 1000bb limit | `RECORD_MAX_BB` clamp kept. A comment in drill.ts and schema.sql says both places hold the limit. | src/lib/drill.ts, supabase/schema.sql |
| A3 one error form | `workerErrorMessage` uses one form for every caller: `… Bấm "<label>".` (load failure: `… rồi bấm "<label>"; nếu vẫn lỗi, tải lại trang.`). The `/thử lại/` test on the label is gone. | src/lib/workerError.ts, tests/b3-fix, b4-fix, b6-fix, qa/scripts/b3-fixer-ui.cjs |
| pickDrillNodes moved | Moved from study.ts to drill.ts. `drillableNode` is inlined, and `pickDrillNode` and the re-export are deleted. The worker lazy-imports `./drill`; the built `drill-*.js` worker chunk imports only lib chunks (study, pushfoldMulti, icm, worker). The candidates comment was fixed. | src/lib/study.ts, src/lib/drill.ts, src/lib/worker.ts |
| DrillSolution | Now `type DrillSolution = StudySolution`. | src/lib/worker.ts |
| scoreDecision | The unused `_stage` parameter is removed, and every caller is updated (tests and qa/scripts). | src/lib/drill.ts, DrillTab, tests, qa/scripts/*B6* |
| GRADE_LIMITS | Now one const `{ correct: EV_TIE_BB, inaccuracy: 0.3, mistake: 1 }`; `gradeLimits()` is removed. | src/lib/drill.ts, DrillTab, tests/b6-fix |
| DrillScore | Only `lossShare` is stored. % pool (×100) and buy-ins (×pool) are computed in `lossText` and in the session sum. | src/lib/drill.ts, DrillTab, tests |
| format reuse | `fmtBb`, `pct`, `fmtBf` and `BF_LOCKED` moved to the new `src/lib/format.ts` and are re-exported from display.ts. drill.ts uses them instead of `pctText`, `bbText` and the inline `'∞'`. | src/lib/format.ts, src/components/display.ts, src/lib/drill.ts |
| num helpers | `isNum` replaces `isFiniteNum`. `isObject` moved to num.ts and is used by tournament.ts and drill.ts (`isObj` removed). | src/lib/num.ts, tournament.ts, drill.ts |
| paidCount | Exported from tournament.ts and used by DrillTab (the local `paidPlaces` is removed). | src/lib/tournament.ts, DrillTab |
| effectiveStack | Used in DrillTab `SpotView` and in `openShoveOk`. | DrillTab, src/lib/drill.ts |
| plays(shown) | `playsShown` is replaced by `plays(r.shown[h])`. This is equivalent because `shown = bandFreq(band, freq)`. The synthetic test reports gained `shown`. | src/lib/drill.ts, tests |
| Card | Shared `src/components/Card.tsx`, used by TrainerTab and DrillTab. | src/components/Card.tsx, TrainerTab, DrillTab |
| hardClasses / dealHand dedup | `hardClasses` uses `trainer.isNearBoundary` on a 0/1 shown array, which replaces the hand-written neighbour scan. The new `trainer.dealWeighted(classes, share, rand)` holds the weighted deal. `dealCards` (RFI) and `dealHand` (drill) both call it, with the same RNG use as before. `DealtHand = Dealt`. | src/lib/trainer.ts, src/lib/drill.ts |
| heroUnit once | `heroScale(r)` (chipValue / heroUnit) is computed once per call in `heroDiffBb` and `hardClasses`. | src/lib/drill.ts |
| historySummary | start and last are computed in the grouping pass. Only the shown sessions run `drillStats`. Sorting uses `localeCompare` (ISO). The unused `total` is dropped, and the tests were updated. | src/lib/drill.ts, tests/drill, b6-drill-edge |
| stopRun | One helper used by `newGen` and `cancel`. | DrillTab |
| err | `err: { msg, retry } \| null` replaces `err` + `errRetry`. | DrillTab |
| draft memo | `draft = useMemo(() => st.draft ?? defaultDrillConfig(settings), [st.draft, settings])`. The `drillConfigErrors` and `drillStageSettings` memos now hit. | DrillTab |
| no abort on leave | `suspend`/`resume`/`resumeWith` removed. Leaving the view aborts nothing, so the pre-solve finishes into `nextJob`. Huỷ, Chia lại and Áp dụng still abort (R-2). | DrillTab |
| progress store | `progressStore` plus a `<Progress>` component: progress ticks re-render only the status text. `SpotView` and `MiniGrid` are wrapped in `React.memo`, and `act` is a `useCallback` on uid. | DrillTab |
| history cache | Module `historyStore` keyed by uid ('' when signed out), loaded once per key. After a failed load the key is reset, so the next visit retries. A signed-in save prepends the saved row; rows saved during a load are still merged (R-4). When signed out, an answer appends to the in-memory list, which was validated once at load, and writes it back without re-reading localStorage. | DrillTab |
| saveDrillDecision | Signature is now `saveDrillDecision(userId, r)` and the `currentUserId()` pre-check is gone. The insert sends `user_id`. Auth failures (42501 = anon/RLS, PGRST301/303 = bad or expired JWT) throw `SessionExpiredError`, so DrillTab still shows "phiên đăng nhập đã hết hạn" (R-4). | src/lib/db.ts, DrillTab |

## Skipped

- **formatDiff for the drill EV-diff row**: rejected. In ICM, formatDiff starts with % pool and gives two bb figures. The drill row shows the single figure the grade uses (bb of the hero's own chips), and b6-tester checks its "bb tương đương" wording. The chipEV output would have been the same.
- **Worker cache admission redesign / merging the 'drill' and 'study' worker branches**: deferred as instructed.
- **schema.sql DO-loop**: kept, because the table may already exist on preview DBs.

## Behaviour notes

- Leaving the view while the *first* spot is still being solved no longer aborts that solve either. It finishes into the module store, for the same reason as the pre-solve: an abort restarts the shared worker and loses the Study caches. Before, it was aborted and solved again on return.
- The bubble factor in the ICM "why" line now uses the app-wide `fmtBf`. Values between 100 and 1e4 read "> 100" instead of the exact number; "∞" is unchanged.
- The worker error text quotes the button label, e.g. `Lỗi khi giải: boom. Bấm "Solve".`.
- An unrelated 42501 (e.g. a missing grant) would also show the "session expired" text.
- tests/b6-fix: the `heroUnit(1e-18) → table value` assertion now uses NaN (the threshold moved to `heroChipValue`). New regressions: `heroChipValue` is NaN for equal-prize / 1e-12-noise ICM games and finite for a real one, and `formatDiff` ignores NaN/Infinity/undefined hero chip values.

## Checks

- `npx tsc -p .`: pass
- `npm test`: 29 files, 488 tests passed
- `npm run build`: pass (worker `drill-*.js` chunk: lib imports only)
- `npx vite preview --port 4177`, then `node qa/scripts/smoke.cjs http://localhost:4177/`: 125/125 passed
- `node qa/scripts/b6-tester.cjs http://localhost:4177/`: 78/78 passed
