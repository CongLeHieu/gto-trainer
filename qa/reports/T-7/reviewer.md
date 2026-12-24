# T-7 reviewer report: tournament run mode

Scope: `git diff origin/main...HEAD` (commit 672ecab) in `src/lib/tourneyRun.ts`, `src/components/TourneyRun.tsx`, the worker's `'run'` request, compute.ts COOP and TrainerTab.
Repro scripts:
- `qa/scripts/t7-reviewer.mts`: chip conservation over 750 simulated runs, and parseRun fed corrupted input.
- `qa/scripts/t7-reviewer-fieldbust.mts`: chips leak when the whole field busts.

Run them with `npx vite-node <script>`.

What holds up well:
- The generation counter and `prepare` reuse (matched on the run object's identity) handle double "Thử lại" clicks, StrictMode double effects, tab switches mid-loop, and abandon/start during an await.
- `answer` is guarded against double answers.
- A reload re-deals the same hand.
- 750 simulated runs (all 5 starts, hyper speed) kept chips conserved, and `dealPlan` never threw on a valid state.

---

## R-1 (major): Abandon, new run and leaving the tab never cancel the worker solve, and the worker queue blocks behind it. CONFIRMED (code)

- `src/components/TourneyRun.tsx:78`: `compute<RunSolution>({ kind: 'run', ... })` is called with no `signal`.
- `abandon()` (`:156-161`) and `start()` (`:147-154`) only do `gen++; pre = null`.
- `src/lib/compute.ts:25` adds `'run'` to COOP, but nothing can trigger a cooperative cancel. The entry does nothing and suggests a cancel that does not exist.
- The worker runs `run`, `study`, `drill` and `pushfoldMulti` one at a time in order (`serial.ts cancellableQueue` → `serialQueue`).

Scenario:
1. The user plays an ICM run ("Luôn ICM", many players left; the UI's own loading text says "mỗi ván giải vài giây").
2. They answer a hand, so `answer()` prefetches the next solve. Or they click "Bỏ giải này" while a hand is solving.
3. They click "Bắt đầu giải" again.

The first solve of the new run waits until the dead solve finishes. The same happens if the user leaves for Drill or Study: their first request queues behind the run's prefetch.

Fix: keep an `AbortController` with `pre` (and one for the in-flight advance solve). Abort it in `abandon`, in `start`, and when `prepare` replaces a `pre` for a different run. Pass `{ signal }` to `compute`. Treat an AbortError as "dropped" in `advance`'s catch (the `g !== gen` check already returns first). Optionally abort the prefetch when the component unmounts and no run loop is waiting on it.

## R-2 (major): `parseRun` accepts corrupted or older stored runs that crash the render, and the crash repeats after every reload. CONFIRMED

`src/lib/tourneyRun.ts:531-539` checks seats, a few numbers and the config. It does not check `finish`, `trail`, the entries of `decisions` and `log`, `settings` fields other than `payouts`, `bb > 0`, or that `fieldCount` is a non-negative integer.

Output of `qa/scripts/t7-reviewer.mts`, all ACCEPTED: `finish: true`, `finish: {}`, `trail` missing, `decisions [{}]`, `log [null]`, `bb 0`, `bb -1`, `fieldCount -3`, `fieldCount 2.5`, only the hero seated, `settings.fieldSize` missing.

Render paths that then throw:
- `Finish` (`TourneyRun.tsx:395`): `f.place.toLocaleString` with `finish: true` or `{}`.
- `RunSide` (`:412`): `run.trail.map`.
- `RunSide` (`:421`): `d.ev_loss_bb.toFixed` with `decisions [{}]`.
- `RunHeader` (`:305`): `run.settings.fieldSize.toLocaleString`.

The run sits in the module store and in localStorage. The LazySlot's "Thử lại" renders the same state and crashes again. "Bỏ giải này" is inside the crashed tree, so the run view stays broken across reloads until localStorage is cleared by hand.

The most likely trigger is a later build that changes `RunState` but keeps `v: 1`. The states that pass but cannot be dealt (`fieldCount -3`, only the hero seated, `bb -1`) make `dealPlan` throw on every "Thử lại" (see R-5). The user can still abandon those.

Fix:
- Validate the whole shape:
  - `finish` is null, or an object with a finite `place` and `prize` and a boolean `won`.
  - `trail` is an array of finite numbers.
  - `decisions` and `log` entries have the fields the UI reads.
  - `bb > 0`.
  - `fieldCount` is an integer ≥ 0 and `fieldChips` ≥ 0.
  - Exactly one hero seat.
  - The occupied seat count plus `fieldCount` is ≥ 2 when the run is not finished.
  - `settings` passes the existing settings reader (`readStoredSettings` or its validator).
- Pass `close={{ label: 'Bỏ giải', onClick: abandon }}` (or an `onReset` that clears the run) to the TrainerTab `LazySlot` around `TourneyRun`, so a render crash can always be escaped.
- Add a regression test that feeds these variants to `parseRun`.

## R-3 (minor): Busts at other tables can remove the whole field, and the field's chips then vanish. CONFIRMED

`src/lib/tourneyRun.ts:422-431`: `k = Math.min(st.fieldCount, poisson(...))` lets every remaining field player bust. `fieldChips` is not touched, so `balance` (`:480`) then sets `fieldChips = 0`. Those chips leave the game, but `st.total` stays the same.

The last players elsewhere cannot all bust: someone has to win their chips. Repro (`qa/scripts/t7-reviewer-fieldbust.mts`, ftBubble, 9 left, table 5, field 4, short stacks):

```
rng 21418 field 4 -> 0; chips on table+field 56.91 vs total 135.00 ; summary avgBb 1.350 actual avg 0.569
{ no: 1, text: '4 người bị loại ở bàn khác (còn 5)' }
```

58% of the chips disappear. For the rest of the run, `runSummary.avgBb` (the header's "TB") is shown 2.4× too high. The event is rare (about 1 in 2·10⁴ hands at the maximum bust rate with 4 in the field), but it breaks the conservation invariant the code and docs claim.

Fix: `k = Math.min(st.fieldCount - 1, poisson(...))`, since at least one field player must keep the chips. Add a test that forces a large Poisson draw and asserts `sum(seats) + fieldChips === total`.

## R-4 (minor): The hero can bust or win without his hand ever being shown. CONFIRMED (code path)

`TourneyRun.tsx:103-107`: when `resolveHand` reaches no hero stop (the hero is a forced caller, e.g. BB with ≤ 1bb + ante behind facing a shove), the hand goes straight to `finishHand` and `continue`.

- If the hero busts, the loop top sees `run.finish` and returns with `cur = null`. The finish screen appears without the hand that ended the tournament, which is only in the side log.
- The same happens when such a forced all-in decides the tournament in the hero's favour.
- If the hero survives a forced all-in, the hand is never shown either, even though `isHeroIn` is true.

This gets more likely as blinds rise and the hero gets short (hyper speed).

Fix: in the `!first.stop` branch, if `isHeroIn(p.plan, first) || next.finish`, set `cur = { ..., node: null, auto: 'bắt buộc call (all-in từ blind)', res: first }` and return, as the auto-play branch does. HandView already handles `node: null`.

## R-5 (minor): A deterministic `dealPlan` error is unrecoverable, and is thrown uncaught from a click handler. PLAUSIBLE (reachable with R-2 states; no valid state threw in 750 simulated runs)

- `answer()` (`TourneyRun.tsx:144`) calls `prepare(next)` outside any try. `dealPlan` throws on `gameFromSettings` errors (`tourneyRun.ts:282`), and that exception escapes the onClick and keydown handlers as an uncaught error. The state was committed just before, so the UI stays consistent.
- `advance` catches the same throw and shows "Thử lại". But the deal is seeded, so every retry throws the same error. The user can only abandon, which the banner does not suggest.

Fix: wrap `prepare` in `answer` with try/catch, leaving the error to the next `advance`. In `advance`'s catch, when the error came from `dealPlan` (thrown synchronously, before any worker call), say that the stored run is invalid and offer "Bỏ giải" instead of "Thử lại".

## R-6 (minor): The setup view parses localStorage on every render and defeats its `useMemo`s. CONFIRMED (code)

`TourneyRun.tsx:173`: `const draft = st.draft ?? loadConfig(settings)`. `st.draft` stays null until the user edits a field, so every render (each `store.set` and each settings change) runs `JSON.parse` on localStorage and creates a new `draft` object. `errors` and `preview` (`:175-176`, `startSettings`/`withStage`) are then recomputed every render. This is cheap now, but the memos are misleading.

Fix: on first use, initialise `store.draft` from `loadConfig` (e.g. `useMemo(() => loadConfig(settings), [settings.speed])` and put it in the store), or memoise `loadConfig` on `settings.speed`.

## R-7 (minor, for performance-engineer): The worker builds a report for every possible hero node in each hand, but uses at most one. PLAUSIBLE

`src/lib/worker.ts` (`'run'` branch) builds a `studyReport` for the open node plus a call report against each earlier opener. For a BB hero at 9-handed that is 8 reports, each covering 169 classes. In ICM this adds chip-value work (`extrasOf`, ICM floors) to every hand, including the many hands where the hero folds out or never gets a decision.

Fix: return only the strategies, then request the one report that `resolveHand` reached. The solve stays in the `tier: 'probation'` cache, so the second request is cheap. Alternatively, pass the plan's draws to the worker so it can resolve the hand itself and report only the reached node. Benchmark before changing anything.

## Notes (no action needed)

- `worker.ts` `'run'` does not validate `msg.hero` (`0 ≤ hero < n`). Its only caller is internal, but `studyNodeErrors` would throw an unclear message for a bad value. A one-line guard would help.
- `finishHand` structuredClones the whole state, and `saveRun` stringifies it every hand. The log is unbounded but capped by MAX_HANDS (3000 hands, roughly 0.5 MB). That is fine within the localStorage quota, and `browserStore` drops writes it cannot store.
