# B-45 reviewer — preflop drill 15–60bb

Scope: `git diff origin/main...HEAD` (src/lib/drillPreflop.ts, src/components/PreflopDrill.tsx, src/components/TrainerTab.tsx, CSS, tests, smoke).
Probe: `qa/scripts/b45-reviewer-usable.test.ts` (run with `npx vitest run qa/scripts/b45-reviewer-usable.test.ts --dir .`, ~11 s).

The run engine (generation counter, `pending` prefetch, stale drop, retry) holds up. I traced start → showNext → then/queue, retry after a rejected prefetch, restart while a request is in flight, a tab or view switch while loading (the module store keeps state and the keydown listener is removed on unmount; App unmounts tabs), and a settings or config change while running (the `active` snapshot plus the `changed` banner). None of these left a stale hand on screen, double-applied a result, or got stuck loading. The problems are in what the engine does when a config cannot produce a hand, in how errors are worded, and in how much worker work piles up.

## R-1 — major — Valid configs that can never (or often fail to) deal a hand: up to 8 worker solves per attempt, then an error whose retry cannot help
`src/components/PreflopDrill.tsx:63-96` (ATTEMPTS loop), `src/lib/drillPreflop.ts:46-53` (`pfdConfigErrors`), `drawNode`/`drawStack` (`drillPreflop.ts:84-89`).

`pfdConfigErrors` only checks that each list is non-empty. Many kinds simply do not exist at some stacks. The probe uses the 6-max game, BB ante 1bb, open 2bb, solved with the test matrix. Each cell shows nodes that `usableReport` accepts / nodes of that kind:

```
15bb  vsJam 15/15  vs3bet 0/15   vs4bet 0/15  vs4betJam 0/15   vs5bet 0/15
30bb  vsJam 1/15   vs3bet 15/15  vs4bet 0/15  vs4betJam 15/15  vs5bet 0/15
50bb  vsJam 0/15   vs3bet 15/15  vs4bet 9/15  vs4betJam 15/15  vs5bet 6/15
60bb  vsJam 0/15   vs3bet 15/15  vs4bet 14/15 vs4betJam 15/15  vs5bet 11/15
kinds=[vsJam]  all stacks: P(attempt ok)=0.248  P(8 attempts fail)=0.103  E[requests per hand]=4.0
kinds=[vs4bet] all stacks: same, 0.248 / 0.103 / 4.0
kinds=[vs5bet] all stacks: same, 0.248 / 0.103 / 4.0
```

Failure scenarios (CONFIRMED with the probe):
- Kinds = {vs5bet} or {vs4bet} with stacks 15–40: the config passes validation, "Bắt đầu drill" is enabled, and every attempt fails. The user waits through 8 worker requests and then sees the error. Off the shipped grid, or with ICM, each request is a fresh solve of a few seconds, so the spinner can run for tens of seconds. "Thử lại" runs the same 8 failing requests again.
- Kinds = {vsJam} with all stacks (a natural "practise facing shoves" setup): 1 hand in 10 ends in the error, and on average there are 4 worker requests per hand. On ICM or off-grid settings that is a multi-second wait per hand, and the prefetch does not keep up.
- With all kinds enabled nothing fails, because `candidateNodes` falls back to other kinds. But the dealt kind mix then leans toward rfi/vsRaise and away from what was drawn. This is acceptable, though the docs could say so.

Fix:
- Inside one `prepare`, remember (stack, kind, opener) draws that failed and exclude them from the next draws, or draw the stack from the stacks not yet tried.
- Better, add a cheap feasibility table. vsJam needs an opener that shoves, so it only exists at shallow stacks. vs4bet and vs5bet need a 4-bet size, so they only exist at deep stacks. Use it in `pfdConfigErrors` and warn in the UI when no enabled (kind, stack) pair can exist ("vs 5-bet shove chỉ có từ 50bb"), or drop impossible pairs from the draw.
- Show the "no usable situation" message as a config error with no "Thử lại" (DrillTab uses `retry: false` for this case), not as a worker error (see R-2).

## R-2 — minor — The error text tells the user to press a "Giải" button that does not exist
`src/components/PreflopDrill.tsx:120`: `workerErrorMessage(e.message)` uses the default label `'Giải'`. The view shows only "Thử lại" (line 214). For the R-1 failure the text becomes:
`Lỗi khi giải: Không tìm được tình huống có quyết định thật với cấu hình này — chọn thêm loại tình huống hoặc mức stack. Bấm "Giải".`
This message has a "Lỗi khi giải" prefix even though it is a config problem, and it names a button that is not there. DrillTab (`DrillTab.tsx:85`) and DrillRun (`DrillRun.tsx:360`) pass `'Thử lại'`. CONFIRMED (code read; exact string derived from `workerErrorMessage`).
Fix: `workerErrorMessage(e.message, 'Thử lại')` for worker failures. For the config failure and `preflopGameErrors`, throw a tagged error (e.g. `{ config: true }`), show its message as-is, and hide "Thử lại".

## R-3 — minor — Repeated "Chia lại" / "Áp dụng & chia lại" queues one solve per click on the shared worker
`src/components/PreflopDrill.tsx:66-83, 124-129, 205`. `start()` bumps `gen` and immediately sends a new `compute`. Older prepares check `gen` only between attempts, so each request already sent still runs to completion. Preflop requests cannot be aborted without restarting the worker. The start button stays enabled while loading. Five quick clicks with ICM or off-grid settings put about 5 multi-second solves, plus the previous hand's prefetch, in front of the hand the user wants. Every other tab's compute on the interactive worker (Equity, ICM, Preflop Study) waits behind them too. CONFIRMED by reasoning (serial worker, no abort); the size of the delay is PLAUSIBLE (not timed).
Fix: allow at most one drill request in flight. Keep a module-level `inflight` promise, and have `prepare` `await inflight.catch(noop)` and then re-check `gen` before calling `compute`. The worker's sub-game cache often makes the stale result reusable anyway. Optionally disable the start button for a few hundred ms after a click.

## R-4 — minor — `parsePfdConfig` accepts any `hardShare` in [0,1], but the `<select>` only has 0 / 0.6 / 1
`src/lib/drillPreflop.ts:64`, `src/components/PreflopDrill.tsx:150, 276`. If a stored `{"hardShare":0.3}` comes from an older or hand-edited value, deals use 30% while the select shows "Tự nhiên" (the browser picks the first option when no option matches). The UI then misreports the active setting. CONFIRMED by reading (React renders `value` 0.3 with no matching option).
Fix: snap the parsed value to the nearest `HARD_CHOICES` value. Moving `HARD_CHOICES` (values only) into the lib lets the parser share it.

## R-5 — minor — Sessions that mix chipEV and ICM hands add bb and "bb-equivalent" losses into one accuracy
`src/components/PreflopDrill.tsx:136-140`. ICM hands record `ev_loss_bb` = bb-equivalent loss and `ev_loss_icm: null`. `drillStats` adds them to chipEV losses and stakes. If the user switches model mid-session ("Áp dụng & chia lại" keeps the session), the one accuracy figure mixes two units, and the session table has no model column. PLAUSIBLE impact (it misleads rather than crashes).
Fix: store `model` on `PfdRecord` and show it in the table (e.g. "ICM" in the title, which `nodeTitle(cur.r, cur.model)` may already include; verify), or clear the session or show separate stats when the model changes.

## R-6 — minor (maintainability) — The run engine lives in the component and has no tests
`src/components/PreflopDrill.tsx:62-141`. `prepare` / `queue` / `showNext` / `start` / `answer` and the `gen` / `pending` globals are the most stateful code in this diff. No unit test covers them: the B-45 tests cover only the pure lib, and the smoke test covers only the happy path with 6 hands. Generation drop, retry after a rejected prefetch, restart during a solve, and the R-1 exhaustion are all untested. Per CLAUDE.md conventions ("keep logic in src/lib … regression test"), move the engine into a small module with an injectable `compute` and `rand`, for example `src/lib/drillPreflopRun.ts` or a component-free `PreflopDrillRun.ts`. Then add tests for: a stale resolve after `start()` is dropped; a rejected prefetch shows on Next and Retry re-queues; an exhausted config gives a non-retryable error.

## Not findings (checked)
- **Keyboard:** the listener is registered once, reads `store.get()` and `blockedRef`, and is removed when the view switches to push/fold or the tab changes (App unmounts tabs). So there is no double handling with DrillTab's listener.
  - `TEXT_ENTRY` covers the hard-share `<select>`.
  - Space/Enter on the focused "Tiếp" button relies on native activation, which avoids a double `showNext`.
  - `e.repeat` is ignored.
- **Stale results:** every `then` checks `g !== gen`. `pending.catch(()=>{})` prevents unhandled rejections. `prepare` throws `'stale'` only for an old gen, and that result is dropped.
- **localStorage:** `loadConfig` uses try/catch plus a validating parser. `gto.trainerView` is whitelisted.
- **`changed` banner:** compares references. `useTournamentSettings` returns `useState` state, so it is stable.
