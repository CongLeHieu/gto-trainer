# DRILL-3 performance check (HEAD fee205f vs origin/main)

No source changes. The solver is unchanged: `pushfoldMulti.ts` is identical and the worker, study, icmWorker and pushfoldMulti worker chunks have the same hashes. Only the spots differ.
Host: 4 vCPU shared with other agents, 1-min load 2.6-9.9. Prefer iterations, states and hands to ms.

## Method
- `bench/drill3Buffer.probe.mts`: background solves (count 3) on both trees, interleaved in one process, CPU time. 12 solves per case and tree; 24 for satellite (2 seeds). GG 8-max defaults, both node types on.
- `bench/drill3Buffer.sim.mjs`: replays the buffer (6 hands, 2 jobs) over those rows, answer cadence + 0.3 s feedback. It is a model: no CPU contention, and it retries past the 4-attempt limit.
- `bench/drill3Cadence.app.cjs`: real builds, Chromium, 20 hands at 1 s, one run per cell, so indicative only. The "2 cores" cells only override `hardwareConcurrency`.
- `bench/drill3SatOpen.probe.mts`: 40 open-only satellite spots.

## Yield and cost per solve
| case | tree | hands/solve | zero-hand solves | iterations/hand | ICM states/hand | CPU/solve | hands/s, 1 thread | hands/s, 4 cores, lane 0 (model) |
|---|---|---|---|---|---|---|---|---|
| Cap 1, default PKO | main | 2.00 | 0/12 | 233 | 13.4M | 1,129 ms | 1.77 | 2.66 |
| | branch | 0.92 | 1/12 | 379 | 23.6M | 871 ms | 1.05 | 1.38 |
| Cap 1, freezeout | main | 2.00 | 0/12 | 232 | 13.7M | 1,220 ms | 1.64 | 2.48 |
| | branch | 1.00 | 0/12 | 481 | 26.2M | 1,143 ms | 0.87 | 1.29 |
| Cap 4 (branch: 3-8 seats) | main | 2.17 | 0/12 | 498 | ~0 | 490 ms | 4.42 | 4.42 |
| | branch | 1.58 | 0/12 | 415 | ~0 | 255 ms | 6.21 | 6.21 |
| Satellite | main | 1.83 | 2/24 | 1,671 | 0.1M | 2,956 ms | 0.62 | 0.62 |
| | branch | 1.00 | 10/24 | 1,793 | 0.1M | 1,750 ms | 0.57 | 0.57 |

Needed: 0.77 / 0.56 / 0.43 hands/s at a 1 / 1.5 / 2 s cadence. Satellite planned hands: 2.38 -> 1.42.

## Waits over 500 ms
Model, main -> branch. "Half speed" doubles every solve time.
| case | 1 s | 1.5 s | 2 s |
|---|---|---|---|
| Cap 1 and Cap 4, this host, 4 or 2 cores | 0 -> 0% | 0 -> 0% | 0 -> 0% |
| Cap 1 PKO, half speed, 4 cores | 0 -> 5% | 0 -> 0% | 0 -> 0% |
| Cap 1 PKO, half speed, 2 cores | 0.1 -> 40% | 0 -> 7% | 0 -> 0% |
| Cap 1 freezeout, half speed, 4 cores | 0 -> 15% | 0 -> 0% | 0 -> 0% |
| Cap 1 freezeout, half speed, 2 cores | 0 -> 92% | 0 -> 47% | 0 -> 0% |
| Satellite, this host, 4 cores (2 workers) | 0.3 -> 0.2% | 0 -> 0% | 0 -> 0% |
| Satellite, this host, 2 cores (1 worker) | 16 -> 18% | 4.0 -> 4.4% | 0.4 -> 0.4% |
| Satellite, half speed, 4 cores | 14 -> 16% | 4.5 -> 6.3% | 0.7 -> 1.0% |
| Satellite, half speed, 2 cores | 39 -> 35% | 32 -> 31% | 23 -> 24% |

Browser, 1 s cadence, load 5.6-9.9:
| case | main p90 / max / >500 ms | branch p90 / max / >500 ms |
|---|---|---|
| Cap 1, 4 cores | 89 / 183 ms / 0 of 20 | 126 / 628 ms / 1 of 20 |
| Cap 1, "2 cores" | 64 / 427 ms / 0 of 20 | 62 / 154 ms / 0 of 20 |
| Cap 4, 4 cores | 63 / 117 ms / 0 of 20 | 39 / 90 ms / 0 of 20 |
| Satellite, 4 cores | 82 / 3,824 ms / 2 of 20 | 1,009 / 3,171 ms / 4 of 20 |
| Satellite, "2 cores" | 1,653 / 2,890 ms / 5 of 20 | 1,929 / 3,367 ms / 3 of 20 |

## Bundles (KB raw / gzip)
| chunk | branch | origin/main | budget | status |
|---|---|---|---|---|
| drillField.js | 2.25 / 1.27 | 1.82 / 1.04 | 2.15 / 1.25 | OVER; re-based to 2.6 / 1.46 |
| DrillTab.js | 28.06 / 10.49 | 27.78 / 10.43 | 41.6 / 15.7 | ok, budget stale (F-4) |
| DrillRun.js | 16.36 / 7.05 | 16.08 / 6.94 | 17.9 / 7.75 | ok |
| drill.js (shared) | 12.17 / 5.59 | 11.82 / 5.46 | none | F-4 |
| drillSatellite.js | 2.53 / 1.35 | 2.53 / 1.35 | 2.9 / 1.6 | ok |
| index.js | 194.61 / 65.10 | 194.60 / 65.11 | 200 / 65.5 | ok |

## Findings
### F-1 (High): satellite runs can end in "Không tìm được tình huống"; narrowing causes it
- `src/components/DrillRun.tsx:192-216` (`prepare`), with `balancedNodes`.
- 24 of 40 open-only satellite spots gave no hand, all degenerate (any-two shove): 20 at the SB, 4 at the BTN. In the mixed probe, 10 of 17 open spots and 0 of 7 call spots gave none. On main the other node types in the solve rescued most of them (2/24).
- An empty solve does not change `given`, and calls give 2.43 hands per solve vs 0.41 for opens. Opens therefore keep lagging and are drawn 75% of the time.
- Estimate: 0.75 x 0.6 = 45% per attempt, so 0.45^4 = 4% of jobs use up all 4 attempts, vs under 0.01% on main. This is a DrillSetupError, which is not retried: the buffer stops, and the user sees the error when the queue runs dry unless another job in flight delivers first. Computed, not seen in the 40 branch satellite hands played in the browser.
- It also defeats B-87 here: 7 open vs 17 call hands in the probe.
- Fix: narrow only the first attempt, `nodes: i === 0 ? balancedNodes(base.nodes, given) : base.nodes`. Estimated failure: 0.45 x 0.08^3 = 0.02%. Regression test: a stub solve that returns no hands for open-only candidates must not raise NO_SPOT.
- Runs with only "Open shove" on have the same problem on main (0.6^4 = 13% per job). Follow-up: redraw safe BTN / SB opens whose shove is any-two, with poker-critic.

### F-2 (Low): Cap 1 costs about twice as much per hand
- Yield halves (2.00 -> about 1), because the other blind is now a field seat. It keeps up on this host at every cadence, with 1.7x headroom on 4 cores and 1.1-1.4x on one thread at 1 s. It falls behind only on devices about half as fast at 1-1.5 s.
- No change needed to ship. If slow devices matter, let the draw accept the other blind in 8-13bb more often (poker-critic), rather than adding a second worker that competes with the ICM helpers.

### F-3 (Low, already on main): one solving worker cannot sustain a 1 s satellite cadence
- About 0.6 hands/s vs 0.77 needed. Narrowing hardly changes it (0.62 -> 0.57, within sample noise): fewer hands, but cheaper solves. Two workers on 4+ cores keep up in the model; the loaded browser runs had waits on both builds.
- Option: `dualSolver` from 3 cores (`cores >= 3`). Leave 2-core devices on one worker.

### F-4 (Info): budgets
- drillField re-based at 1.15x with a written reason (`_doc_drill3`).
- `bundle.DrillTab.js` has a third of its budget unused since drill.js was split out, and `drill.js` has none. Propose 32.3 / 12.1 for DrillTab and 14.0 / 6.45 for drill.js.
- The `app.drill.next.mid.1s.p90` note in `bench/app.bench.mjs:902` still says 2 nodes per solve.

## Limits
Small random samples; the full `npm run bench` was not run. Cap 2, Cap 3 and Tu chon were not measured. No optimizations done.
