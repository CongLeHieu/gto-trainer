# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### B-43 — P3-1b: shipped preflop grid, lazy loader, instant stack switching (Phase 3 batch 1b)
Full design: docs/PREFLOP.md §8 (decisions 8.1–8.7). Branch `feat/P3-1b-preflop-grid`. This is one developer cycle:
≈ 1,250 changed lines of code and tests, plus generated data (excluded from the count). No split needed.

**User story.** As a tournament player studying 15–60bb preflop, I open the Preflop view with my usual settings (8-max,
BB ante, open 2bb) and see the chart immediately, without waiting for a solve. I can flip between 15 / 20 / 25 / 30 /
40 / 50 / 60bb instantly. When I pick a stack or setting that is not precomputed, the app tells me and solves it on
demand.

**Decisions (summary of §8).**
- **Grid.** The standard game only (chipEV, default realization, BB-only flats).
  - Tables 9 / 8 / 7 / 6 / HU × ante {BB 1bb, classic 0.125, none} × open {2, 2.2, 2.5} × stack {15, 20, 25, 30, 40,
    50, 60}.
  - Canonical keys (perf F-7): with BB ante / no ante, an n ≥ 3 opener is keyed by the seats behind it, solved as the
    9-max opener and remapped.
  - **45 unique sub-games per (open, stack), 945 in total** (vs 1,701 without dedup), in **189 files**. Per (open,
    stack) there are 9: `ring` × 2 antes, `hu` × 3, classic `6max` / `7max` / `8max` / `9max`.
- **Format.** Versioned JSON in `public/preflop/<gridId>/pf-{ante}-{table}-o{open}-s{stack}.json`, served by the CDN
  (immutable cache, path is content-derived).
  - Strategies quantized to 1/200 with largest-remainder rounding (one byte per action − 1).
  - Action-major, reach-sparse: later-node rows only for classes whose quantized parent action is > 0.
  - Base64 per opener. No EVs.
  - Header: format, gridId, solver fingerprint, realization constants, flats, build target, quant, and per opener the
    iterations, exploitability and decoded exploitability.
- **Build.** `npm run build:preflop` (`scripts/build-preflop.ts` via vite-node, LPT-sharded over 4 child processes).
  - Target 0.001 bb, cap 4,000.
  - The decoded profile must be ≤ 0.002 bb (the on-demand target); otherwise the sub-game is re-solved at a tighter
    target.
  - Output is deterministic and byte-identical. Est. 3–5 min with 4 jobs. The output is committed.
  - CI (`npm test`) fails when the recomputed fingerprint / gridId ≠ `src/lib/preflopGridId.ts`.
- **Loader (worker).** Lookup order: worker LRU (canonical key) → shipped file (lazy fetch, `lru(32)` file cache,
  prefetch of the other 6 stacks of the family) → on-demand solve.
  - EVs are recomputed **per opener** (two evaluation passes; unreached rows filled with best responses; ≤ 30 ms).
  - A fetch failure or stale header falls back to a solve with a visible note.
- **Stack UX.** On grid settings the slider snaps to the 7 grid stacks (instant, 0 ms debounce). "Stack khác" input +
  **"Giải {S}bb"** button for any other 15–60 stack. Off-grid settings keep the 1a slider + auto-solve and get a notice.
- **Honest label.** Badge "Dữ liệu tính sẵn" vs "Giải trực tiếp"; status "Đang tải dữ liệu tính sẵn…" vs "Đang giải…".
  The grid footer shows the decoded exploitability.

**Acceptance criteria** (all testable; the test or smoke ID is in brackets).
1. `preflopGridRef(game, k)`:
   - returns a file ref exactly for the grid settings (n ∈ {2, 6, 7, 8, 9}; ante bb 1 / classic 0.125 / none; open ∈
     {2, 2.2, 2.5}; stack ∈ grid; no realization override; flats 'bb'; allowRaise true);
   - returns null for anything else (e.g. BB ante 1.25, classic 0.1, open 2.3, 27bb, `flats: 'all'`). [unit]
2. Canonical remap: for BB ante and none, the 6-max and 8-max results served from a `ring` file equal a direct
   (non-canonical) n-max solve: frequencies within 0.005, EVs within 0.05bb (unit, sampled). Classic and HU are never
   canonicalized. [unit]
3. The worker LRU uses the canonical key: after solving or loading 9-max LJ, a 6-max UTG request (same ante / open /
   stack) is a cache hit. [unit on the key function + worker test or bench probe]
4. Format:
   - every committed file parses against the schema, carries `format 1` and `gridId === PREFLOP_GRID_ID`, and has
     exactly one opener entry per k of its solved game;
   - every opener has `exploitability ≤ 0.001`, `decodedExploitability ≤ 0.002` and `iterations < 4000`;
   - decoding each opener consumes its `data` exactly (no leftover or missing bytes), and every row sums to 1 exactly
     (units = 200);
   - `public/preflop/` holds exactly one directory with the 189 expected names. [unit, all files, no solving]
5. Staleness: the test recomputes `preflopFingerprint` + `gridIdOf` and they equal `PREFLOP_GRID_ID`. A doctored
   header (wrong gridId / format / data length) makes the loader reject the file, and the worker path solves with
   `gridNote: 'stale'`. [unit]
6. Determinism: building the three HU files of one (open, stack) in-process twice gives identical strings, equal byte
   for byte to the committed files. [unit]
7. Shipped ≡ fresh solve, on ≥ 4 sampled keys:
   - 6-max BB ante 25bb open 2 UTG (via ring);
   - 9-max none 15bb open 2 UTG (ring b = 8);
   - 8-max classic 60bb open 2.2 BTN;
   - HU none 40bb open 2.5.

   For each, the fresh solve runs at the build target with the build cap, and:
   - |freq_decoded − freq_fresh| ≤ 0.005 on every stored row;
   - |ΔEV| ≤ 0.05bb at the Study nodes (open / vsRaise / vsJam) for actions with fresh freq ≥ 0.05;
   - decoded exploitability ≤ 0.002. [unit, ≤ ~8 s total]
8. Reach-sparse best-response fill:
   - no unstored row changes the EV of any action with own reach > 0 (compare against a fill with pure fold: EVs of
     reached actions identical to 1e-9);
   - a filled row is pure (one action = 1);
   - an untaken action's EV is ≥ its EV under the fold fill. [unit]
9. Solver refactor (`preflopSubgame` shared by `solvePreflopOpener` and `evaluatePreflopProfile`):
   - `tests/p3-fix.test.ts` golden comparison and every existing P3 test pass unchanged;
   - `evaluatePreflopProfile` on an unrounded solved profile reproduces the solver's EVs to 1e-9 and its exploitability
     to 1e-12. [unit]
10. Loader behaviour:
    - a grid answer has `source: 'grid'`, with `iterations` from the header and the decoded exploitability;
    - a fetch failure (mocked 404 / network error) falls back to a solve with `gridNote: 'fetch'`, and the failed fetch
      is not cached (the next request fetches again);
    - prefetch requests the other 6 stacks of the family and is skipped when `saveData` is set. [unit with a mocked
      fetch]
11. UI on grid settings:
    - the stack slider only takes the 7 grid stacks;
    - switching stack after the first view shows the new chart without a progress status;
    - the badge `.pf-source` reads "Dữ liệu tính sẵn" and the footer reads "Dữ liệu tính sẵn · exploitability … (sau
      làm tròn) · giải trước N vòng lặp";
    - "Giải {S}bb" is disabled for grid stacks / invalid input, and for 27 it solves on demand with progress + Huỷ,
      badge "Giải trực tiếp", and stack label "27 bb (giải trực tiếp)". [smoke]
12. UI off grid (e.g. open 2.3): 1a slider (15–60 step 1, debounced auto-solve), badge "Giải trực tiếp", the "không có
    dữ liệu tính sẵn" notice listing the grid. [smoke or component test]
13. Fallback notices show the §8.5 copy for `gridNote` fetch / stale. [unit on the text helper]
14. Sanity dashboard: `npm run build:preflop -- --check` prints the §8.6 tables and trend checks for all files without
    solving, in ≤ 30 s, and exits non-zero on a §5.4 band failure (BB ante 1bb, open 2, 8-max-equivalent, 25 / 40bb).
    [run in the PR, output pasted]
15. Universal invariants over **all** shipped files (test, decoding `open` / `vsRaise` rows only, no EVs):
    - AA and KK RFI (raise + jam) ≥ 99% from every position;
    - 72o UTG RFI ≤ 1%;
    - RFI non-decreasing UTG → BTN (1 pt tolerance);
    - the §5.4 bands hold for BB ante 1bb open 2 at 25 / 40bb (8-max-equivalent openers). [unit]
16. Budgets (§8.7):
    - largest file ≤ 12 KB gz; total ≤ 1,500 KB gz and ≤ 4,000 KB raw;
    - `preflop.grid.decode.ring.b8` ≤ 30 ms;
    - `app.study.preflop.first` ≤ 500 ms (TBT ≤ 50);
    - `app.study.preflop.switchStack` ≤ 150 ms;
    - `app.study.preflop.offGrid` ≤ 4,000 ms;
    - main-thread `bundle.PreflopStudy.js` growth ≤ 1 KB gz;
    - build ≤ 20 min with 4 jobs (measured value in the PR).
17. Deployment:
    - `vercel.json` sets `Cache-Control: public, max-age=31536000, immutable` on `/preflop/(.*)`;
    - after deploy, one production file answers 200 with `content-encoding` br or gzip and the immutable header
      (post-deploy smoke check).

**UI notes.**
- Badge `.pf-source` uses the `.pf-approx` styling in a neutral colour (not green: it is not "better", only faster).
- The "Stack khác" input + button sit on the same row as the quick buttons and wrap below them on mobile (≤ 400 px).
- The busy status for grid loads has no Huỷ, because Huỷ restarts the worker and drops every cache (F-4).
- No layout shift when the badge text changes: reserve its width with `min-width` or the same font size.
- Vietnamese copy exactly as in §8.5.

**Poker / maths notes and assumptions.**
- Canonical equivalence holds only in chipEV. Batch 2 (ICM) breaks it and will need its own grid, keyed with the
  stage / payouts. Classic antes are never merged.
- Quantization: 0.5% steps. The build guarantees the decoded profile is ≤ 0.002 bb exploitable (the on-demand target),
  so the grid is never less accurate than a live solve, even though its displayed frequencies are rounded.
- Best-response fill of unreached rows: an action a class never takes now shows "this action + best continuation". The
  noise of untrained later nodes no longer appears there. On-demand solves still show the 1a average-strategy
  continuation; that difference is accepted and noted in a code comment, and only affects untaken actions.
- HU classic uses 0.125 per player like the other tables (the push/fold HU 0.1 chart is unrelated).
- The fingerprint uses fixed-iteration probe solves rounded to 1e-6 (robust to last-bit float noise on Node 22; CI and
  the builder both use Node 22).

**Test plan.**
- New `tests/p3-grid.test.ts`: ACs 1, 2, 4–10, 13, 15. Mocked `fetch` reads from `public/preflop/<gridId>/` via `fs`.
- Existing tests: `p3-fix` / `p3-preflop` / `p3-edge` / `p3-simplify` / `p3-preflop-study` unchanged and green.
- `bench/core.bench.ts`: `preflop.grid.decode.ring.b8`.
- `bench/app.bench.mjs`:
  - `app.study.preflop.first` now measures the grid path;
  - new `app.study.preflop.switchStack` and `app.study.preflop.offGrid`;
  - size cases `preflop.grid.file.max.gzip` / `total.gzip` / `total.raw` read from `dist/preflop/`.
- `bench/budgets.json`: values from §8.7 with a `_doc` reason.
- `qa/scripts/smoke.cjs` (keep in sync):
  - after the switch to "Preflop 15–60bb (xấp xỉ)", expect `.pf-source` "Dữ liệu tính sẵn" and a 169-cell grid within
    10 s (was 60 s);
  - the "15" quick button → title 15bb **without** a `.pf-status` "Đang giải" appearing, badge still "Dữ liệu tính
    sẵn";
  - "Stack khác" 27 + "Giải 27bb" → title 27bb, badge "Giải trực tiếp" (60 s timeout);
  - every existing preflop check unchanged.
- `qa/scripts/post-deploy` smoke: add the AC 17 header check on one file.
- QA round: tester (all of the above + mobile), poker-critic (§8.6 validation report → `qa/reports/P3-1b/poker-critic.md`),
  performance-engineer (§8.7 + build time, verifies the size estimate and the fallback if needed), reviewer.

**Estimated size.**

| Area | Lines |
|---|---|
| `preflop.ts` refactor + `evaluatePreflopProfile` | ~150 |
| `preflopGrid.ts` | ~220 |
| `preflopGridBuild.ts` | ~150 |
| `build-preflop.ts` + dashboard | ~220 |
| worker / loader | ~80 |
| `PreflopStudy.tsx` / `preflopStudy.ts` / css | ~130 |
| tests | ~300 |
| bench / smoke / config | ~100 |
| **Total** | **≈ 1,350** |

**Out of scope.**
- ICM / PKO grids and the chipEV ↔ ICM comparison (B-44); vs-3-bet / vs-4-bet Study nodes (B-44).
- Other ante amounts or open sizes in the grid (on-demand only), per-seat stacks (B-48), interpolation between grid
  stacks.
- Service-worker / offline caching of the grid.
- Cooperative cancellation (perf F-4 / F-5).
- Grid-backed Trainer drills (B-45).
- Changing the realization model or the §5.4 bands; poker-critic findings feed B-47 / B-49.
- The B-19-style precedence question does not arise: there is no local store for preflop.

**Risks.**
- The `ring` files may land at 10–11 KB gz against the 12 KB budget (perf measured 10.8 KB masked at 25bb). The §8.2
  fallbacks are ordered and cheap.
- Quantization may push some sub-games' decoded exploitability above 0.002. The builder then re-solves tighter, so the
  build gets slower (bounded at target 0.00025, else it fails loudly).
- Fingerprint false alarms after a Node / V8 upgrade (Math.pow last-bit changes). Rounding to 1e-6 mitigates this; the
  fix is a regeneration.
- Repo growth ≈ 3 MB per regeneration (only on solver / model changes).
- The solver refactor could change outputs. This is guarded by the bit-identical golden test (AC 9).

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-43 | P3-1b: shipped preflop grid (tables × antes × open 2/2.2/2.5 × 15–60bb) via scripts/build-preflop.mjs, lazy JSON loader, instant stack switching, poker-critic validation report (PREFLOP.md §8) | feature | PM P3-1 split | high | 3 |
| B-44 | P3-2: 4-bet to size + 5-bet jam branches, Study nodes vs 3-bet / vs 4-bet / vs 5-bet jam, ICM + PKO terminal payoffs (pot lottery through ICM, PREFLOP.md §2.4), chipEV ↔ ICM comparison | feature | user plan Phase 3 batch 2 | high | 3 |
| B-45 | P3-3: Trainer drills for every preflop node (Fold / Call / Raise / 3-bet / 4-bet / All-in) | feature | user plan Phase 3 batch 3 | high | 3 |
| B-46 | Preflop: SB limp-or-raise tree (BB vs limp check / iso / jam; SB vs iso fold / call / jam), honours `open.sb` | feature | PM P3-1 (ROADMAP "SB complete") | med | 3 |
| B-47 | Preflop: multiway (cold call + squeeze, BB overcall) beyond the one-responder model | feature | PM P3-1 | med | 3 |
| B-48 | Preflop: per-seat stacks (final table) in the preflop solver | feature | PM P3-1 | med | 3 |
| B-49 | Preflop: calibrate the equity-realization factors against our own postflop solver, then replace them by postflop sub-solves | feature | PM P3-1 | med | 4 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills | feature | user + docs/TRAINER.md | med | 3 |
| B-16 | Custom payouts: clearing the paste box shows no error and Save keeps the old table (T-10, B-1 verify) | bug | QA B-1 | low | — |
| B-17 | Payout preview rounds tiny paid share to 0.00% (show <0.01%) (T-11) | polish | QA B-1 | low | — |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-19 | Nash chart: a locally stored computed chart overrides a later-shipped chart for the same setup (skip shipped setups in loadStoredCharts; rewrite storage tests) | bug | code-review B-4 | low | — |
| B-20 | Study: satellite where all remaining players have seats → ICM break-even/diff meaningless; warn 'ICM không áp dụng' and make reportDiff respect the EV-neutral band; settings should warn seats ≥ players left | bug | QA B-5 verify T-1 | low | — |
| B-21 | Study: call-node title shows hero stack instead of effective stack with per-seat stacks | polish | QA B-5 verify | low | — |
| B-22 | Drill: first ICM bubble/ITM spot p90 ~9–10 s (> 8 s budget); parallel ICM payoffs across workers (perf F-1 opt 3) or runtime spot pool in IndexedDB | perf | QA B-6 perf | med | 2 |
| B-23 | Drill: satellite stage where everyone left has a seat teaches nothing — block/warn (with B-20) | bug | code-review B-6 | low | 2 |
| B-24 | drill_decisions retention (keep newest ~5k/user) + compact `spot` (perf F-4); modulepreload for the drill chunk (F-5) | perf | QA B-6 perf | low | — |
| B-25 | Worker: shared-cache admission policy instead of caller `cache` flag; merge drill/study worker branches | chore | simplify B-6 | low | — |
| B-26 | Trainer: sync the difficulty level + adaptive window to Supabase (v1 keeps it in localStorage per user/device) | feature | PM T-A | low | — |
| B-27 | Session report: filters (stage/stack/position/grade) and export/share a hand (TRAINER.md §5) | feature | PM T-A | low | 6 |
| B-28 | DB: `create index if not exists drill_decisions_session_idx on public.drill_decisions(user_id, session_id, created_at)` — a past-session report now walks every row of the user (no DDL allowed in T-A; the client caches the last 5 loaded sessions) | perf | QA T-A perf F-6 | low | 2 | (done in T-A code-review: drill_decisions_session_idx)
| B-29 | Session report: per-node weakness map ("too loose / too tight" per hand class) and a leak summary splitting EV lost into played −EV vs folded +EV hands | feature | QA T-A poker-critic ideas | med | 6 |
| B-30 | "Drill lại" spaced repetition: re-queue a replayed spot still answered wrong a few hands later, retire it after two correct answers (with T-8) | feature | QA T-A poker-critic ideas | med | 6 |
| B-31 | Trainer: separate adaptive level per node type (open vs call; ICM bubble calls are much harder than opens) | feature | QA T-A poker-critic ideas | low | 2 |
| B-32 | Drill code structure (deferred from the T-A simplify): running aggregates for the session report and session panel instead of recomputing over every record per answer; a per-level policy object (node types, dealing, gate, copy) replacing the level special cases, which also drops stale queued call spots after a demotion to Cấp 1; a replay queue instead of the replay run's cursor + `left` set; debounced localStorage writes (level state, local history) | chore | simplify T-A | low | 2 |
| B-33 | Drill RNG: mixed status stability-aware (QA T-B P-1 option c): the solver reports a class's frequency at an intermediate CFR+ checkpoint (e.g. the average over the last half of the iterations) next to the final one, and a class is mixed only when both are in 10–90% and agree within 0.10; needs a snapshot in `solveMultiPushFold`, a new result field through the worker, study reports and caches. Until then RNG grading is EV only and "Đúng tần suất" is informational | feature | QA T-B poker-critic P-1 / fixer | med | 2 |
| B-34 | Drill: frequency-answer mode ("bao nhiêu % shove?" on borderline hands, scored by the distance to the solver frequency, same convergence caveat), paired with the B-6 range-paint mode | feature | QA T-B poker-critic ideas | low | 6 |
| B-35 | Study: stability-tagged charts (solver frequency ± the last-half vs full average), so students see which cells are noise (with B-33) | feature | QA T-B poker-critic ideas | low | 2 |
| B-36 | Drill speed analytics: decision-time distribution per node type and per grade ("slow but correct" vs "fast and wrong"), flag wrong answers in < 1 s (autopilot leaks), per-hand time column in the session report | feature | QA T-B poker-critic ideas | low | 6 |
| B-37 | Drill: progressive timebank (15 → 10 → 8 → 5 s as the speed stats improve) instead of Cấp 4's fixed 10 s | feature | QA T-B poker-critic ideas | low | 2 |
| B-38 | Drill Cấp 4: bias dealing toward bubble / ITM call nodes (ICM pressure at speed; with B-31) | feature | QA T-B poker-critic ideas | low | 2 |
| B-39 | Bench: `app.nashChart.hover.max` and `icm.tableField.N9.left5000` sit at 95–99.6% of budget on a slow host with unchanged code; re-run when they fail together with a slow `host.cpu.control` before acting, and consider widening with a written reason | perf note | QA T-B perf F-7 | low | — |
| B-40 | Bench: `bundle.display.js` (0.21 KB shared chunk: rgba helper + dateText) has no budget; add 0.3 / 0.3 KB or let `manualChunks` merge it into `index` (one request fewer) | perf | QA T-B perf F-8 | low | — |
| B-41 | Drill: persist the Tự chọn RNG / speed toggles and timebank seconds (localStorage per user, like the level state; in memory only since T-B) | feature | QA T-B tester note / fixer | low | 2 |
| B-7 | rangeToString exports freq < 0.005 as 0.00 (lost on re-import) | bug | QA r1 O-1 | low | — |
| B-8 | parseFreq accepts 0x1 / 0b1 / 1e0 | bug | QA r1 O-2 | low | — |
| B-9 | Range-parse and equity errors are in English | polish | QA r1 O-3 | low | — |
| B-10 | Typecheck tests/ (tsconfig includes only src) | chore | QA r1 | low | — |
| B-11 | Requests to a dead worker never settle (restart worker on failure) | bug | code-review r1 | low | — |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |

### Deferred from the P3-1a QA round (fixer, 2026-12-04; reports in qa/reports/P3-1a/)
- **B-43 (1b grid):**
  - Perf F-7: canonical sub-game keys. With a BB ante or no ante, opener k's sub-game depends only on the seats behind
    it, so 9-max LJ ≡ 6-max UTG (tested, PREFLOP.md §5.3). Key on `[behind = n − 1 − k, HU flag, ante, S, open, model…]`
    and remap seats when serving. This saves re-solves on a table-size change and cuts the grid by ×0.58 (not for
    classic antes).
  - Perf F-8: the §8 format (all infosets, base64) is 9.0 MB raw, over the 4 MB budget, and 8- / 9-max files exceed
    12 KB gz. Decide: (1) mask unreached classes to a canonical action before quantizing; (2) F-7 dedup; (3) reach-sparse
    rows or binary assets; or restate the budget as total gz (≈ 1.9 MB gz unmasked, no dedup).
  - Perf F-9: recompute EVs on load lazily per requested opener (a whole 9-max file costs ≈ 30–40 ms, over the 20 ms of
    §8; one opener ≤ 6 ms), in the worker. Build-time estimate ≈ 27 min single-thread before the P3-1a alternating-update
    speedup, which needs 1.3–2.5× fewer iterations (re-measure).
  - Poker-critic idea 4: a fast sanity dashboard script (RFI per position, BB defence per opener, reshove share at 20 / 25
    / 40 / 60bb) to check the grid against the §5.4 bands before files are generated.
- **B-44 (4-bet to size, ICM):**
  - Poker-critic P-5: small 3-bets are rare at 20–30bb (BTN vs CO 0.8%, BB vs BTN 0.1% at 25bb). Consider IP 3-bets of
    2.5× at ≤ 40bb (modern MTT ≈ 2.2–2.7×) once 4-bets to size exist. Measured with IP 2.5×: 1.9 / 1.8 / 2.6%, so the
    sizing is not the main cause (the flat rule and the post-3-bet truncation are). Until then the UI could say "3-bet
    nhỏ hiếm ở 20–30bb trong mô hình này; phần lớn là all-in". Knife-edge worth a comment: at 25bb with a 1bb BB ante the
    BB's small 3-bet exists only by equality (8 ≤ 24/3); a 1.25bb ante removes it.
  - Poker-critic P-3 remainder: at 40bb the BB still jams 14.4% over a BTN open (small 3-bet 0.7%), and the BTN 4-bet-jams
    16% of its range over an 8bb 3-bet. This comes from the fold / call / jam truncation after a 3-bet (labelled in the
    UI). Re-check it with 4-bet to size.
  - Perf F-4: Huỷ terminates the worker and drops every cache (push/fold, Study, preflop). Use cooperative cancellation
    (a SharedArrayBuffer flag checked in onProgress; needs COOP / COEP) or keep the caches in a long-lived second worker.
    Once that exists, also abort a superseded solve that is < 50% done (F-5; today it finishes and lands in the cache).
- **B-46 (SB limp):** poker-critic P-6: the SB is raise-or-fold, so the BB-vs-SB node is the least representative one.
  Add to the SB notice "BB vs SB cũng dựa trên SB chỉ raise".
- **B-47 (multiway):**
  - Poker-critic P-2: BB-only flats make the IP jams / 3-bets of the responders before the BB too wide (deviation
    recorded in PREFLOP.md §1.3).
  - Poker-critic idea 5: IP flats with a realization penalty per player left to act (e.g. −0.05 per seat behind) as a
    cheap step before real multiway trees.
  - Poker-critic P-6: with the P-1 fix, UTG at 40–60bb is 19–19.5%, about 1–3 points wider than the references, because
    there are no IP flats or squeezes. It is labelled; no change.
- **B-49 (calibration):**
  - Poker-critic idea 3: `gamma` and the SPR ramp are in `REALIZATION` (P3-1a P-1), ready to fit per role and hand bucket
    against our postflop solver.
  - Poker-critic idea 1: show the break-even share next to the equity on facing nodes ("Cần 18.2% pot share để call; tay
    này nhận ≈ 14% sau hiện thực hoá").
  - Poker-critic idea 2: a "realization off" teaching toggle (gamma = ip = oop = 1).
  - With no ante the BB defence vs BTN at 25bb is 44.8% (a little tight, right direction).
  - EVs of actions a class never takes depend on barely trained later nodes. Up to ≈ 1bb apart between two
    0.002-equilibria, e.g. J2s UTG raise, while fold is clearly best in both. Consider showing "—" for an action whose
    EV rests on unreached nodes.

### Deferred from the P3-1b QA round (fixer, 2026-12-10; reports in qa/reports/P3-1b/)
- **B-49 (calibration):**
  - Poker-critic P-1 (suited connectors): at every stack the BTN folds 87s–54s while it opens K2o / Q7o / J8o (8-max BB
    ante, open 2: 87s–54s 0–2% at 20–60bb; K2o 99%, Q7o 99%, J8o 84–98% at 40–60bb). At 40–60bb the reshove share is
    in or below the references, so the cause there is the realization model: suited gets one flat +4% and there is no
    connectedness / playability term. Add a per-class playability term and fit it against our postflop solver. Add a
    dashboard band with it: BTN 40bb (8-max BB ante, open 2) opens ≥ 4 of {98s, 87s, 76s, 65s, 54s} at ≥ 50%; the grid
    must then be regenerated. The "Vì sao xấp xỉ?" copy already names the cause (fixed in the QA round).
  - Poker-critic P-2 (open size): BB defence vs the BTN drops 21 points from a 2bb to a 2.5bb open (25bb BB ante 65.7 →
    44.8; 40bb 70.2 → 48.9; vs UTG 25bb 38.8 → 20.6) where the references show ≈ 8–12 points. A block of BB hands sits
    on the 18.2% → 23.1% pot-share threshold after γ = 2.3 stretching and OOP ×0.88. Calibrate the slope of the BB's
    realization near a 20% share (γ per role, the OOP factor of SRP calls). Magnitude band for the dashboard (warns
    today): BB defence vs BTN 2.5bb ≥ vs 2bb − 14 points at 25 / 40bb with a BB ante.
  - Poker-critic P-3 residue: the shown EVs below 2% own reach now use best-response continuations (PREFLOP_DISPLAY_EPS).
    Rows above 2% can still read up to ≈ 0.1bb below their best-continuation EV (counts in qa/reports/P3-1b/fixer.md).
    The clean fix is in the solver: discount the early uniform iterates in the average (weights t² or delayed
    averaging).
  - Poker-critic P-9 / idea 3: deep-stack open-jam nodes below 2% (SB 40bb 1.2%, BTN 25bb 0.8%) are indifference noise
    between raise and jam; consider folding them into "tình huống hiếm" with an explanation.
- **Perf F-5 (repo growth):** policy written in PREFLOP.md §8.9 (one data commit per PR, built last; revisit at
  ~25 MB packed history or a > 5 MB raw generation, then move the data out of git).
- **Perf F-6 (bench tooling):** `host.cpu.control` (integer ALU loop) does not see allocation / GC / memory-bandwidth
  noise (equity.2way −31%, icm.report +60%, drill.report +127% on unchanged code). Add an allocation-heavy second control,
  raise app `RUNS` 3 → 5 (or min-of-medians over two passes), and flag a regression only beyond the controls' delta
  + 10%.
- **Perf F-8 (headroom):** `preflop.grid.file.max.gzip` and `preflop.grid.total.raw` sit at 92–93% of budget; the next
  model changes (B-44 / B-47 / B-49) may cross them. Fallbacks in PREFLOP.md §8.2 (1/100 rows for late nodes, split
  `ring`); a binary payload would be −23% gz (771 vs 1,005 KB) but loses CDN JSON compression — last resort.
- **Tester T-5:** `qa/scripts/tb-tester.cjs` "timeout shows as hết giờ in the worst list" is flaky (random drill spots);
  assert on a deterministic spot.
- **Poker-critic P-6 polish:** the footer's "/ lượt tới BTN" would read better as "khi fold tới BTN" (1a copy, shared
  by the on-demand footer and tests).

## Done
| ID | Title | PR/commit |
|---|---|---|
| — | QA round 1 fixes, exact equity matrix, QA + improvement agents | merge 33ad6cd |
| B-1 | Tournament settings model + settings panel | PR #12 |
| B-2 | ICM engine + bubble factors + ICM calculator tab | PR #14 |
| B-3 | Multiway push/fold solver (≤ 20bb): shove + call-off from every seat, antes, chipEV / ICM / PKO | PR #17 |
| B-4 | Nash chart view: max stack to shove / call per hand per position | PR #19 |
| B-5 | Study view: spot picker, shove/call grid, EV per hand, chipEV ↔ ICM and bounty comparisons | PR #21 |
| B-6 + T-1 | Tournament drills (shove/call/fold by stage, EV-loss grades, history) | PR #22 |
| T-2 + T-4 | Difficulty levels 1–2 with adaptive gates, session report + "Drill lại" (package T-A; spec in git history) | PR #24 |
| T-5 + T-3 | RNG mode + timebank, drill levels 3–4 (package T-B; spec in git history) | PR #26 |
| B-42 | P3-1a: tournament preflop solver + Study "Preflop 15–60bb" (chipEV, logit realization model; spec in git history + docs/PREFLOP.md) | feat/P3-1-preflop-solver |
