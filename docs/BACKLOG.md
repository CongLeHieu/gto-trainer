# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next
### B-6 + T-1 (+ T-6) Tournament drills: shove/fold and call/fold by stage, scored by EV loss
- **Story:** As an MTT player I want to practise the short-stack decisions of my tournaments (by stage, table size, stack depth, PKO) one hand at a time and see how much EV each answer costs — in bb and, under ICM, in % of the prize pool and buy-ins — so I train the hands that matter, not trivial ones.
- **Acceptance criteria**
  1. Drill engine `src/lib/drill.ts` (pure, tested): spots generated from the tournament settings + a drill config — stage (early / bubble / ITM / final table via the settings' stage presets), table size, stack range (e.g. 5–20bb; everyone equal or per-seat random stacks), node types (open shove when folded to / call vs a shove from a position), PKO on/off. Hero hands dealt with a configurable share of non-trivial hands (near the EV-neutral line or on the band boundary of the grid).
  2. Scoring from the solved spot's per-hand EVs: EV loss = EV(best) − EV(chosen) in bb (chipEV; ICM: bb-equivalent) and, in ICM mode, in % prize pool and buy-ins; grades Best / Correct (EV-neutral band or mixed) / Inaccuracy / Mistake / Blunder with documented thresholds, tighter on the bubble. Session aggregates: EV-weighted accuracy score (0–100), total EV lost, bb lost per 100 decisions, grade counts.
  3. Spots solved in the worker on the Study path (same cache, action EVs); the next spot is pre-solved while the user answers; progress and graceful (retryable) errors.
  4. UI: new "Drill giải đấu" mode in the Trainer tab (the old RFI drill kept as "Preflop RFI (cash, cũ)"): config panel, table view (positions, stacks, ante, stage / payout summary, bounties), hero cards, Shove/Call/Fold buttons + keys S / C / F, feedback card (grade, EV of each action, EV loss, short why: break-even equity, ICM effect, bounty), mini 13×13 with the hand highlighted, Next (Space); session panel (accuracy, EV lost, grade counts). Vietnamese, mobile-friendly.
  5. Persistence: each decision saved to Supabase table `drill_decisions` (spot summary jsonb, hand, action, ev_loss_bb, ev_loss_icm, grade, created_at; RLS own rows, explicit grants to authenticated, idempotent migration); history summary (last sessions, accuracy by stage / node type) when signed in; local-only (localStorage) fallback when signed out.
  6. Tests for drill.ts (dealing weights, scoring / grades, aggregates, ICM units); smoke.cjs covers the mode; PARITY rows (EV-loss scoring, tournament spot drills); bench budget for spot generation + solve.
- **Out of scope:** difficulty ladder / adaptive promotion (T-2), timebank (T-3), full session report with worst mistakes (T-4), RNG mixed mode (T-5), deeper stacks / raise-fold trees (Phase 3).

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| T-2 | Trainer: difficulty levels 1–2 (pure hands → boundary hands), adaptive promotion | feature | user + docs/TRAINER.md | high | 2 |
| T-3 | Trainer: speed mode with timebank (timeout = worst action) | feature | user + docs/TRAINER.md | med | 2 |
| T-4 | Trainer: session report v1 (accuracy score, EV lost, worst mistakes, "drill these again") | feature | user + docs/TRAINER.md | high | 2 |
| T-5 | Trainer: RNG mode for mixed strategies (play at frequency) | feature | user + docs/TRAINER.md | med | 2 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills | feature | user + docs/TRAINER.md | med | 3 |
| B-16 | Custom payouts: clearing the paste box shows no error and Save keeps the old table (T-10, B-1 verify) | bug | QA B-1 | low | — |
| B-17 | Payout preview rounds tiny paid share to 0.00% (show <0.01%) (T-11) | polish | QA B-1 | low | — |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-19 | Nash chart: a locally stored computed chart overrides a later-shipped chart for the same setup (skip shipped setups in loadStoredCharts; rewrite storage tests) | bug | code-review B-4 | low | — |
| B-20 | Study: satellite where all remaining players have seats → ICM break-even/diff meaningless; warn 'ICM không áp dụng' and make reportDiff respect the EV-neutral band; settings should warn seats ≥ players left | bug | QA B-5 verify T-1 | low | — |
| B-21 | Study: call-node title shows hero stack instead of effective stack with per-seat stacks | polish | QA B-5 verify | low | — |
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
| B-4 | Nash chart view: max stack to shove / call per hand per position | PR #19 |
| B-5 | Study view: spot picker, shove/call grid, EV per hand, chipEV ↔ ICM and bounty comparisons | PR #21 |
