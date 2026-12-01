# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first, then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next
### B-1 Tournament settings model + settings panel
- **Story:** As an MTT player I pick my tournament format once and every tool (ICM, solver, study, drills) uses it.
- **Acceptance criteria**
  1. `src/lib/tournament.ts`: typed `TournamentSettings` (tableSize 2|6|7|8|9, ante: 'bb'|'classic'|'none' + amount, eventType: 'freezeout'|'reentry'|'pko'|'ko'|'satellite'|'sng', speed, fieldSize, payouts: number[] (fractions summing to 1) or seats for satellite, stage, bounty settings for PKO/KO, open size).
  2. Site presets (GG, PokerStars, WPT/ACR, Live) + payout presets (top 10/12.5/15/20%, winner-heavy/flat, satellite seats, custom paste). Default = GG, 8-max, BB ante 1bb, PKO.
  3. Validation (payouts sum to 1 ±1e-6, table size vs stacks, bounty ≥ 0) with Vietnamese error messages.
  4. Settings panel UI (header button/drawer) — persists to localStorage; when logged in also to Supabase table `tournament_settings` (one row per user, RLS own-row, idempotent migration appended to schema.sql).
  5. Unit tests for presets, validation, serialization round-trip.
- **Out of scope:** using the settings in solvers (next items).

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-2 | ICM engine (Malmuth–Harville exact for ≤ 10 players with memoised subsets; Monte Carlo/approx for big fields) + bubble factors + ICM calculator tab | feature | roadmap | high | 2 |
| B-3 | 8/9-max push/fold solver with antes: first-in shove + call-off from every seat, chipEV and ICM modes, PKO bounty EV; per-seat stacks | feature | roadmap | high | 2 |
| B-4 | Nash chart view: max stack (bb) to shove/call per hand per position | feature | roadmap | med | 2 |
| B-5 | Study view: settings + position + stack → shove/call grid, range %, EV per hand, chipEV vs ICM side by side | feature | roadmap | high | 2 |
| B-6 | Tournament drills: shove/fold and call/fold by stage, scored by EV loss (bb and ICM $), boundary-weighted dealing, saved history | feature | roadmap | high | 2 |
| B-7 | rangeToString exports freq < 0.005 as 0.00 (lost on re-import) | bug | QA r1 O-1 | low | — |
| B-8 | parseFreq accepts 0x1 / 0b1 / 1e0 | bug | QA r1 O-2 | low | — |
| B-9 | Range-parse and equity errors are in English | polish | QA r1 O-3 | low | — |
| B-10 | Typecheck tests/ (tsconfig includes only src) | chore | QA r1 | low | — |
| B-11 | Requests to a dead worker never settle (restart worker on failure) | bug | code-review r1 | low | — |

## Done
| ID | Title | PR/commit |
|---|---|---|
| — | QA round 1 fixes, exact equity matrix, QA + improvement agents | merge 33ad6cd |
