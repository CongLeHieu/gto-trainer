# B-45 QA fix round

The fixer agent stopped part way (API limit); the orchestrator checked and finished its work. Status per finding:

## Fixed
- **P-1 (critical)** narrow villain ranges: `usableReport` skips `r.narrow` nodes; `stableClass` / `dealable` never deal a class
  where an action the solver plays ≥ 25% loses ≥ 0.3bb; `scorePreflop` never grades such an action worse than Inaccuracy (safety net).
- **R-1 / P-3 / F-3** configs that could not deal: draws come from (stack, node) pairs that exist in the tree (`pfdUnits`,
  `nodeInTree`), pairs found unusable are remembered per settings + model and never asked again, other kinds of the fetched
  sub-game are taken after 2 misses, and when no pair is left the error is a config error (`PFD_NO_SPOT`, no "Thử lại").
  Kinds missing at the chosen stacks are warned before Start ("có từ 50bb"); Start is disabled when every kind is missing.
- **R-2** error copy names "Thử lại"; config problems have no solver prefix.
- **F-2 / R-3** one drill request in flight; queued requests of an older drill are never sent; a plain "Chia lại" with the same
  config and settings keeps the hand being prepared; a second click while dealing does nothing.
- **P-2** close decisions: mixed or within `PFD_HARD_BB` = 0.15bb (was 0.5bb).
- **T-1** ICM off with off-grid settings names the real cause (`pfdIcmOffText`) and is shown before Start.
- **T-2 / R-4** stored hard share snapped to the select's choices.
- **R-5 / P-8** session rows carry stack and model; a note when a session mixes chipEV and ICM.
- **U-1** new hand scrolls into view on phone (as DrillRun) and the old hand stays, dimmed, while the next loads.
- **U-2** description hidden once a drill runs. **U-3** Trainer intro follows the view. **U-4** right column wrapped (no 16px offset).
- **U-6** session table: title split from stack / model, nowrap headers, stacked cards ≤ 560px (`dr-worst`).
- **U-7** config fieldsets styled, nowrap items, 40px touch rows. **U-8** loading text says it is solving when not instant.
- **U-11 / P-7** seats show the live stack after the ante (= the all-in size), with a one-line note.
- **U-13** table group role; live region only on the verdict line.
- **P-5** notes built from the node's actual actions; SB / HU button no-limp note; "players behind fold" note on vs open;
  HU prompts without "những người khác fold"; vs 4-bet note speaks to the hero. **P-6** "Chia bài" / "Đang chia bài…".
- **F-1** bundle budgets re-based with a written reason (bench/budgets.json `_doc_b45_fix`); `drillPreflop.bench.ts` added
  to `npm run bench`.

## Deferred (docs/BACKLOG.md B-45b)
F-4 several hands per ICM sub-game, F-5 separate ICM cache / more payoff tables, F-6 smaller answers (no chipEV copy for the
drill), P-4 frequency-weighted spot mode, U-5 chosen-action text mark (both drills), U-9 / U-10 / U-12 / U-14 / U-15 / U-16,
R-6 run engine module + tests, poker-critic ideas (pot odds line, Study link, position-pair filters).

## Verification
`npx tsc -p .`, `npm run typecheck:tests`, `npm test` (110 files, 1703 tests), `npm run build`, smoke 167/167 (no console
errors). Bench: new B-45 budgets pass after re-base; bundle.index.css and app.nashChart.onDemand / app.drill.satellite
timings fail on origin/main already (not B-45).
