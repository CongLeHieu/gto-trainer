# Reviewer — P3-1a (B-42 preflop solver + Study "Preflop 15–60bb")

Scope: `git diff origin/main...HEAD -- src supabase` on `feat/P3-1-preflop-solver` (worktree `/home/user/wt-P3-1`).
No `supabase/` changes in this batch. Probe scripts: `qa/scripts/p3a-reviewer-probe.ts`, `qa/scripts/p3a-reviewer-cap.ts`
(run with `npx vite-node <file>`).

## Summary

The solver itself (`src/lib/preflop.ts`) looks correct. I traced the CFR+ updates, the reach weighting, the own-reach
averaging, the counterfactual scaling of the opener's later infosets, the BR-through-later-decisions exploitability and
the chip accounting, and found no defects. A sweep of 97 UI-reachable sub-games (9-max UTG and HU, every ante type
including the maximums `bb 2` and `classic 0.5`, stacks 10–100, open 2–5) gave: every solve converged below 0.002 bb,
every EV was finite, every strategy row summed to 1 (within 1e-9) with no negative entries, and chip conservation held
for all 10 terminal types × 4 outcomes (0 errors). The defects are in the Study UI's request handling (R-1 to R-3),
plus some worst-case solve times and fragile or duplicated code.

---

### R-1 — major — Huỷ does not stop a solve that is already running in the worker (no shared AbortController)
`src/components/PreflopStudy.tsx:79` (`const ctl = new AbortController();`)

StudyTab shares one controller between all requests in flight or queued (`StudyTab.tsx:118`,
`const ctl = st.running?.ctl ?? new AbortController();`, with the comment "Huỷ aborts them all in the worker").
PreflopStudy creates a new controller for every solve. `computeLatest` only passes a call's signal to the worker when
that call *runs*. A spot change queues the new spot behind the running solve, so the controller in `store.running` is
the one for the queued call.

Scenario (CONFIRMED by trace through `compute.ts:33-61`):
1. Study Preflop, 9-max 60bb UTG RFI. The solve starts (2–3 s).
2. The user picks "Gặp open raise", hero BB (opener BTN). `solve(BTN)` is queued behind UTG with controller ctl2, and
   `running = {BTN, ctl2}`.
3. The user clicks Huỷ. `ctl2.abort()` only removes the queued BTN call. The UTG solve keeps running to completion and
   blocks the shared interactive worker (Equity, ICM and the push/fold Study requests wait behind it).
4. Clicking Solve (or changing the stack) queues behind the same UTG solve again.

Fix: reuse the controller, as StudyTab does: `const ctl = st.running?.ctl ?? new AbortController();`.
Better: extract the solve/abort/auto-solve logic, which is now duplicated in StudyTab and PreflopStudy, into one hook
(see R-6) so the two cannot drift apart again.

### R-2 — major — Changing the hero resets the opener, so "switch hero, same opener" starts a new solve (AC 10)
`src/components/PreflopStudy.tsx:207` (`update({ heroFromBb: +e.target.value, openerFromBb: null })`)

Acceptance criterion 10 says that switching hero between responders of the same opener triggers no new solve. On a
facing node, the hero select resets `openerFromBb` to null. `defaultOpener(n, hero)` = hero − 1 then changes the opener,
so `preflopKey` changes.

Scenario (CONFIRMED, exact inputs): 8-max, "Gặp open raise", hero BB (`heroFromBb 0`), opener UTG (`openerFromBb 7`).
Switching hero to BTN (`heroFromBb 2`) gives `preflopNode` → hero 5, opener `defaultOpener(8,5)` = 4 (CO): key k=4, so a
new solve starts at 0 ms. The user then selects UTG again. That shows the cached UTG result from `recent`, but the CO solve
keeps running in the worker (see R-3 for the leftover "Đang giải…" status). The only way to view another responder's
answer to the same opener costs a full solve, plus a second click.

Fix: keep the opener when it is still before the new hero, e.g.
`update({ heroFromBb: v, openerFromBb: c.openerFromBb !== null && n - 1 - c.openerFromBb < n - 1 - v ? c.openerFromBb : null })`.
`preflopNode` already clamps the opener to `[0, hero − 1]`, so you can also keep it unconditionally. Add a p3-tester check:
vsRaise, opener UTG, switch hero HJ → BB → no "Đang giải".

### R-3 — minor — A cache hit from `recent` leaves another spot's solve visible and lets Huỷ cancel the wrong key
`src/components/PreflopStudy.tsx:91-93, 103-107, 135-140`

When the effect finds the key in `recent`, it shows that result. It does not touch `store.running`, which still belongs
to another key (still running or queued). Consequences (CONFIRMED by trace):
- On a fresh, solved view the status line shows "Đang giải… 340/2000 vòng lặp" and Huỷ. The progress comes from the other
  spot, which is still the channel's latest call.
- Huỷ runs `done({ cancelledKey: key })` with the key that is *displayed*, not `running.key`. The worker is restarted (the
  32-entry worker LRU is lost), and because `cancelledKey === key` the solved view now shows a "Solve" button. Clicking it
  sends a cold re-solve of a spot that is already in `recent`.
- A request still *queued* (not started) for a spot the user has left will still run later and use the worker for
  seconds.
- When a request is queued behind a stale solve, the status reads "Đang giải… " with no counter until the stale solve
  ends, because the stale solve's progress is dropped once it is not the latest call.

Fix:
- Use `cancelledKey: running.key` in `abort`.
- Render the status only for `running.key === key`, or label it "đang giải spot trước…".
- In `solve`, hold the cancel function that `computeLatest` returns, and on a `recent` hit call it for a call that is
  still queued.
- `solve()` could also check `recent` first.

### R-4 — minor — Worst-case on-demand solve is 6.5 s; iteration counts jump with the stack
`src/lib/preflop.ts:643-666` (simultaneous CFR+, check every 10 iterations)

CONFIRMED by `qa/scripts/p3a-reviewer-cap.ts`, 9-max UTG, classic ante 0.5bb (the settings' maximum), open 2:
- 18bb: 570 iterations, 1.6 s.
- 19bb: **1,800 iterations, 6.5 s**.
- 21bb: 800 iterations.
- 9-max HJ at 22bb: 1,430 iterations; at 23bb, open 2.5: 1,500 iterations.

With BB ante 2bb: 15bb takes 700–830 iterations, 60bb takes 760. No spot hit the 2,000 cap, but the exploitability
oscillates around the target, so solve time is unpredictable. The worst case is above the 6,000 ms budget of the slowest
benched spot, and a stack-slider drag can run into it.

Fix (any of):
- Alternating updates instead of simultaneous ones (usually 2–3× fewer iterations for CFR+).
- Discounted CFR or delayed averaging (skip the first ~10% of iterations in the average).
- Add one of these spots (`9max classic 0.5 19bb UTG`) to the `bench/` budgets so that regressions are visible.

### R-5 — minor — Opener-side `sums` reads an empty share table when the call column is non-zero (silent NaN)
`src/lib/preflop.ts:468` (`sums(vr[R_CALL], [w, b.wS], tmp)`) with `b.wS = new Float64Array(0)` for non-flatting
responders (`:402`)

This is safe today only because `vr[R_CALL]` is exactly 0 for responders who cannot flat (`cur` is 0 there, the average
sum is 0, and the `cur` fallback is 0). Any future change that makes it positive will read `tab[row+x]`, which is
`undefined`. That turns every opener raise EV and the exploitability into NaN. The solve then runs to the cap and
reports `converged: false` with no error. The responder side already guards this case (`:576`
`if (wS.length) …`). PLAUSIBLE (no current trigger).

Fix: `if (b.wS.length) sums(…) else { tmp[0].fill(0); tmp[1].fill(0); }`, or put the guard inside `sums` (throw when
`tab.length < N*N`).

### R-6 — minor (maintainability) — Duplicated code instead of reuse
- `src/lib/preflopStudy.ts:118-157`: `foldThrough` re-implements `study.ts callProb` (`Σ w·fold · invRowW`) and
  `equityVs` re-implements `study.ts vsRange`. The spec (BACKLOG UI notes) asks to reuse `vsRange`. Fix: call
  `callProb(m, h, fold)` / `vsRange(m, h, range)[1]`.
- `src/components/PreflopStudy.tsx:33-112` copies StudyTab's module store, `solve` / `abort` / debounced auto-solve
  effect and `done`. It already differs from StudyTab in the controller handling (R-1). Fix: one
  `useLatestSolve({ store, channel, key, request, errors, debounceMs })` hook in `src/components`, used by both views.
- `preflop.ts` re-implements the sparse `nz` sum, the regret-matching and CFR+ update that `pushfoldMulti.solveSubgame`
  has inline. Do not refactor this now, because pushfoldMulti's version is specialised to two actions. Keep it in mind
  for batch 2, when ICM terminals land in both.

### R-7 — minor — "Mở Study push/fold" from "Gặp open raise" opens a different spot (call vs shove)
`src/components/PreflopStudy.tsx:129-131` (`action: node.kind === 'rfi' ? 'open' : 'call'`)

PREFLOP.md §4.5 only defines two mappings: RFI → open shove, and facing all-in → call vs the same opener. From
"Gặp open raise" at 15–20bb, the button switches to "call vs shove", but the user was looking at a min-raise. CONFIRMED by
reading the code.

Fix: for `vsRaise`, either hide the button, or make the label say what the target spot is, e.g. "Mở Study push/fold
15bb (call vs all-in)".

---

## Checked, no finding
- CFR+:
  - The regret update uses `cur` before `regretMatch`.
  - The average is accumulated with the strategy actually played at iteration t.
  - Own reach is applied correctly: none for the root, the responder's vs raise and vs jam; the raise probability for vs
    3-bet and vs responder jam; the 3-bet probability for vs 4-bet.
- The cfvs of the opener's later infosets are scaled by the opponents' reach `RR·invRowW`. The output EVs divide by that
  same scale × `n3` / `nRJ`.
- Exploitability: the opener's best response goes through vs 3-bet and vs responder jam, and the responder's through vs
  4-bet. The units match: Σ_x w(h,x) / PAIRS = combos(h) / 1326. The value is ≥ 0 by construction.
- Termination: `iterations` is correct on a break and at the cap. `maxIterations < 1` is handled. A NaN exploitability
  runs to the cap and reports `converged: false`.
- `terminalStacks`: dead money, blinds and antes, and returning the winner's own investment are all right. Conservation
  holds in the probe across all ante types.
- Worker: `preflopKey` covers n, S, ante, open, the realization model, `allowRaise`, `flats` and k. Validation errors
  propagate as Vietnamese messages. Equities are computed once per cached entry, outside the timed region. Memory is
  about 0.3 MB per entry × 32, and about 3.6 MB of share tables per 9-max solve.
- Chunk loading: the `PreflopStudy` chunk contains only `preflopGameErrors` / `preflopKey` (tree-shaken), and the solver
  stays in the worker-only `preflop` chunk.
- The main-thread `recent` cache plus `wantedKey` correctly prevents a late result from replacing the view the user moved
  to.
- Settings ranges (`ANTE_MAX` bb 2 / classic 0.5, open 2–5, table sizes) all pass `preflopGameErrors`, so the UI never
  hits the validation error path.
