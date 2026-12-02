# Reviewer — round B-3 (feat/B-3-pushfold-multiway)

Scope: `git diff origin/main...HEAD` (pushfoldMulti.ts, worker.ts, MultiPushFold.tsx, SolverTab.tsx, App.tsx, tests, bench).
Probes: `qa/scripts/reviewer-B3-probe.mts`, `qa/scripts/reviewer-B3-probe2.mts` (run with `npx vite-node`).

## Verdict
No critical or major bugs found. The solver core is sound:
- **CFR+:** regret-matching+ is correct. Shover regrets need no weighting because the opener is reached with probability 1. Responder regrets are weighted by the counterfactual reach `Σ_h push·R·w(h,x)`. The linear average is correct because each player has a single decision per sub-game, so his own reach is 1. `iterations = min(t, maxIt)` is right on both the break exit and the cap exit.
- **Exploitability:** the per-player best-response gain is normalised correctly. `Σ w = 1326·1225 = PAIRS` and `Σ COMBOS = 1326`.
- **Backward induction:** it is valid because later sub-games do not depend on earlier players' hands (card removal of folded players is ignored, as documented). Opener fold = `Vnext[k]`. Responder fold = the continuation value with later callers in the same sub-game.
- **Chip accounting:** chips are conserved and side pots are handled through effective stacks.
- **ICM:** a busted player gets the last place (`payouts[total-1]`).
- **PKO:** bounty cash is paid only when the loser is covered.
- **Worker cache:** the LRU logic is correct.
- **React state:** the stale-result banner and the opener/caller clamping are correct.

Convergence and timing (Node, 9-max): every stars/gg ICM stage converged, both uniform 10bb and uneven stacks `[3,25,8,14,6,40,11,2,18]`. Total exploitability was 0.004–0.008 bb per hand, with each seat ≤ 0.002. Solve times:

| Case | Time |
|---|---|
| chipEV, uneven stacks | 0.45 s |
| ICM | 0.14–0.52 s (one 1.65 s outlier: gg early, uneven) |
| PKO + ICM | 0.36 s |

All are well inside the 3 s / 8 s budgets.

## Findings

### R-1 (minor) Ties pay the bounty and count as a bust (chipEV PKO and ICM) — PLAUSIBLE (reasoning)
`pushfoldMulti.ts:195-197`, `:360`, `:381`. Each all-in result is weighted with `B = P(k wins) + P(tie)/2`. The `kw` payoff (loser busted, plus bounty cash when he is covered) is then applied to that half of the ties. A tie actually splits the pot: nobody busts and no bounty is paid. The header (lines 17-18) admits this for ICM but not for the bounty.
- Scenario: in PKO, AKo shoves and is called by AKo (about 90% ties). The covering player is credited about 0.45 × bounty cash that he can never win.
- The overall effect is small, because tie rates across ranges are a few percent. It is largest for dominated-pair confrontations at high bounty-to-stack ratios.
- Fix: add a third outcome (a split pot giving `showdownStacks` with half each, no bounty) using `P(tie)`. That needs a win/tie split in the matrix. Otherwise, state it in the Assumptions list.

### R-2 (minor) Already-all-in posters are modelled as having a fold option; steal value is overstated — CONFIRMED
`pushfoldMulti.ts:141-156`.
- `stealStacks` gives the shover every blind, even when his live stack is smaller than a blind. Example: UTG with 0.5bb is credited 2.0bb; really, the BB's excess is returned and the BB has no decision.
- A player whose live stack equals his blind (for example BB with 1bb, or SB with ≤ 0.5bb) is given a call/fold decision he does not have.
- Probe: the solver self-corrects in practice. Those players "call" 99.8–99.9% (chipEV and ICM), so the values barely move. But the UI shows them as 99.9% call ranges, not as forced/automatic.
- Reachable with settings stacks < ~1.2bb. The uniform slider minimum is 1bb, which makes the BB all-in on the blind.
- Fix: when `live[j] <= blind[j]`, or when the shover's live stack is ≤ the BB's blind, treat the confrontation as forced (call = 1) and label it in the UI.

### R-3 (minor) The responder's fold value ignores card removal, while its call EV uses it — PLAUSIBLE
`pushfoldMulti.ts:315-333` vs `:372-382`.
- `foldV[c]` is a single number per responder. It is averaged over the shover's range with `COMBOS[h]`, not `w(h,x)`.
- `evCall[c][x]` conditions the shover's range on x.
- So the call/fold regret for blocker-heavy hands (Ax, pairs) is slightly biased.
- Small effect; an acceptable approximation, but the Assumptions text does not mention it.
- Fix: weight the fold value per x by `push[h]·R[c,h]·w(h,x)`. Same O(N²) cost as `evCall`.

### R-4 (minor) Worker cache key contains the full payout table — PLAUSIBLE (reasoning)
`worker.ts:38`, `pushfoldMulti.ts:552`.
- The key is `JSON.stringify(msg.game)`, which includes `payouts` (the whole table, about 20k entries for a 100k field) and the field groups.
- With up to 24 entries this keeps several MB of key strings in memory.
- Every request stringifies the payouts and clones them through postMessage again.
- Fix: in `gameFromSettings`, slice the payouts to `playersLeft` (only places ≤ n + others matter). Or key the cache on a hash.

### R-5 (minor) A cache hit reports the original solve time — CONFIRMED (reading)
`worker.ts:39-49`. A cached `result` keeps the cold-solve `ms`, so the summary says "… 1650 ms" for an instant answer. Fix: set `ms: 0` (or add a `cached` flag) on a hit.

### R-6 (minor) An in-flight solve is lost when switching tabs or the HU/multi toggle — CONFIRMED (reading)
`MultiPushFold.tsx:34`, `SolverTab.tsx:26`.
- Unmounting cancels the `computeLatest` callback. The worker still finishes (and caches) the solve, but `saved.solved` is never updated.
- After returning, the user sees the old result with no "busy" state and must click Solve again. That second solve is instant from the cache.
- HuSolver's state (`res`) is discarded on every toggle.
- Fix: store the pending request and the result in the module-level `saved` from the callback, even after unmount. Or keep both views mounted and hide one.

## Not issues (checked)
- `showdownStacks`: chips are conserved and the loser busts if and only if `live[loser] <= live[winner]`.
- The ICM busted place is right after ITM, including when `payouts.length > playersLeft`.
- `chipValue` conversion of the target and the reported exploitability: both correct.
- `seatOrder` / button index (`n-3`, heads-up `0`): correct.
- Validation rejects NaN, ≤ 0 and > 100bb stacks, bad antes, bad bounty units, and ICM without payouts. The worker's try/catch surfaces errors through `computeLatest`.
- Worker LRU (`delete` + `set`, evict the first key): correct.
- `Results` clamps opener/caller when `n` changes.
- No security surface: no DB or schema change, no HTML injection.
