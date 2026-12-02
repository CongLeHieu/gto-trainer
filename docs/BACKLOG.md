# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next
### B-4 Nash chart view: max stack (bb) to shove / call per hand per position
- **Story:** As an MTT player I want the classic "Nash chart" for my table: for each position and hand, the largest stack (bb) at which the hand is a shove when folded to, and the largest stack at which the BB calls a shove from a given opener — readable at a glance, without running a solve for each stack.
- **Acceptance criteria**
  1. `src/lib/nashChart.ts` (pure, tested): for a setup (seat count, ante, chipEV; ICM optional only if cheap) solve the multiway game (`solveMultiPushFold`) on a uniform-stack grid 1..20bb step 0.5; per opener and class the largest grid stack with shove frequency ≥ 0.5 (opener chart) and the largest with BB call frequency ≥ 0.5 vs that opener (call chart). Monotonicity assumption documented; non-monotone classes report the max stack and are flagged; "20+" when shoved/called at every grid point.
  2. Precomputed charts (qa/scripts/gen-nash-charts.ts) for 9-max and 8-max × no ante / BB ante 1bb / classic 12.5%, chipEV, shipped as a small lazily loaded static JSON (169 values per position, quantised to 0.5bb). Other settings: computed on demand in the worker with progress, cancelable (AbortSignal), cached.
  3. UI: third view "Nash chart" in the Push/Fold tab: table size / ante (default from tournament settings), opener chart or "Call vs <opener>", 13×13 grid with the bb value per cell, colour scale by stack, legend, hover / tap shows the hand's value. Vietnamese, mobile friendly.
  4. Tests: chart values consistent with direct solves at sample stacks (value ≥ S ⇔ freq ≥ 0.5 at S, grid tolerance); AA = "20+" for all positions; HU chart matches the HU solver.
  5. Bench budgets for on-demand chart generation; qa/scripts/smoke.cjs covers the view; docs/PARITY.md push/fold Nash chart row.
- **Out of scope:** ICM / PKO charts (payout-dependent, not cheap: use the solver view), callers other than the BB, non-uniform stacks.

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-5 | Study view: settings + position + stack → shove/call grid, range %, EV per hand, chipEV vs ICM side by side | feature | roadmap | high | 2 |
| B-6 | Tournament drills: shove/fold and call/fold by stage, scored by EV loss (bb and ICM $), boundary-weighted dealing, saved history | feature | roadmap | high | 2 |
| T-1 | Trainer: EV-loss scoring (bb + grade Best/Correct/Inaccuracy/Mistake/Blunder), using push/fold solver EVs | feature | user + docs/TRAINER.md | high | 2 |
| T-2 | Trainer: difficulty levels 1–2 (pure hands → boundary hands), adaptive promotion | feature | user + docs/TRAINER.md | high | 2 |
| T-3 | Trainer: speed mode with timebank (timeout = worst action) | feature | user + docs/TRAINER.md | med | 2 |
| T-4 | Trainer: session report v1 (accuracy score, EV lost, worst mistakes, "drill these again") | feature | user + docs/TRAINER.md | high | 2 |
| T-5 | Trainer: RNG mode for mixed strategies (play at frequency) | feature | user + docs/TRAINER.md | med | 2 |
| T-6 | Trainer: tournament spot drills by stage/ICM/PKO (needs B-2, B-3) | feature | user + docs/TRAINER.md | high | 2 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills | feature | user + docs/TRAINER.md | med | 3 |
| B-16 | Custom payouts: clearing the paste box shows no error and Save keeps the old table (T-10, B-1 verify) | bug | QA B-1 | low | — |
| B-17 | Payout preview rounds tiny paid share to 0.00% (show <0.01%) (T-11) | polish | QA B-1 | low | — |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-19 | Nash chart: a locally stored computed chart overrides a later-shipped chart for the same setup (skip shipped setups in loadStoredCharts; rewrite storage tests) | bug | code-review B-4 | low | — |
| B-7 | rangeToString exports freq < 0.005 as 0.00 (lost on re-import) | bug | QA r1 O-1 | low | — |
| B-8 | parseFreq accepts 0x1 / 0b1 / 1e0 | bug | QA r1 O-2 | low | — |
| B-9 | Range-parse and equity errors are in English | polish | QA r1 O-3 | low | — |
| B-10 | Typecheck tests/ (tsconfig includes only src) | chore | QA r1 | low | — |
| B-11 | Requests to a dead worker never settle (restart worker on failure) | bug | code-review r1 | low | — |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |

## Done
| ID | Title | PR/commit |
|---|---|---|
| — | QA round 1 fixes, exact equity matrix, QA + improvement agents | merge 33ad6cd |
| B-1 | Tournament settings model + settings panel | PR #12 |
| B-2 | ICM engine + bubble factors + ICM calculator tab | PR #14 |
| B-3 | Multiway push/fold solver (≤ 20bb): shove + call-off from every seat, antes, chipEV / ICM / PKO | PR #17 |
