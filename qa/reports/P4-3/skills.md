# P4-3 — fixes and skills

Agents run: reviewer, poker-critic. The first launch of all five agents was cut by a usage limit; to stay inside it, only these two
were launched again.
Skipped agents:
- `tester`: cut after writing `tests/p4-3-tester.test.ts` (whole-grid preflop spots, suit maps on random boards, EVs across a chance
  node); the orchestrator finished and ran it, plus the browser smoke and the full suites.
- `performance-engineer`: solver loops are unchanged; the orchestrator ran the affected benchmarks (below).
- `ux-critic`: lab page only; the orchestrator checked it at 1100 and 390 px (no overflow, keyboard selection, no console errors).
- `fixer`: the orchestrator, who wrote the code, applied the fixes; the verify run is the full suites and the smoke test.

## Findings
- Fixed, major: R-1 (losses compared on class averages: now per combo, in the suits shown), P-1 (EVs on lines the opponent rarely
  takes are far less precise: reach shown, warning below 5 %, rule for the bots), P-2 (preflop lines that are almost never played looked
  like normal ranges: `shares`, warning below 0.5 %).
- Fixed, minor: R-2 (board typed while loading was lost), R-3 (board typed without spaces was replaced), R-4 (stale river solution,
  worker errors shown), P-3 (SB opens 1 bb more), P-4 (advice to pick a deeper stack that does not exist), P-5 (says that sizes are reset).
- Deferred: P-5, richer sizes for 60 bb pots (the bots choose their own tree, T-11a).

## Performance (shared 4 vCPU container)
- Solve times: river sample 10 ms, turn 418 ms, flop narrow 2.1 s, flop sample 30.1 s / 278 MB: all within budget.
- Action EVs: 324 ms at the root of the flop sample, 17 ms narrow flop, 2.6 ms turn, 0.25 ms river.
- `openerRanges` in every preflop answer: 1.3 ms, 9-max UTG.
- Bundles: LabPage re-based (budgets.json `_doc_p43`), solver.wasm 154.7 / 57.6 KB, index.js unchanged.

## /code-review --fix
Low effort, on the diff after the fixes above: no findings.

## /simplify
Done inline by the orchestrator, without sub-agents. Applied: `unmapCard` replaces two hand-written inverse suit maps in the lab.
Skipped: `openerRanges` runs twice per preflop answer (1.3 ms, sharing it would tie the equities to the service's result shape).

## /security-review
Done inline by the orchestrator, without sub-agents: no findings. No new network, storage, dependency, workflow or database surface;
the panel's picks come from fixed lists, text is React-escaped, and `pf_action_ev` checks node and reach (length, finite, not negative).
