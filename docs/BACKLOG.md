# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### B-42 (P3-1a) — Tournament preflop solver + Study "Preflop 15–60bb" for RFI / facing open (chipEV, approximate postflop)

Design note with all formulas, numbers and data shapes: **docs/PREFLOP.md** (§ references below). Phase 3 batch 1 is
split: 1a (this package, ~1,500 lines incl. tests) and 1b (B-43: shipped precomputed grid). Branch
`feat/P3-1-preflop-solver`. No drills (batch 3), no ICM / bounty (batch 2).

**User story.** As an MTT player with 15–60bb I open the Study tab, pick "Preflop 15–60bb", my position and stack, and
see — for my tournament's table size, antes and open size — which hands to fold / raise / jam first in, and which to
fold / call / 3-bet / jam facing an open from any earlier position, with the EV of every action per hand, clearly
labelled as an approximation of postflop play.

**Decisions (see PREFLOP.md).**
- Tree per opener k (§1.3): k fold / raise o_k / all-in; responders in order fold / call / 3-bet x / all-in; opener vs
  3-bet fold / call / 4-bet jam; 3-bettor vs jam call / fold; opener vs jam call / fold; responders vs open-jam call /
  fold. One responder at most (first non-fold ends the action). Sizes §1.2: open = setting, SB open = setting + 1
  (raise-only), HU SB open = setting; 3-bet 3× IP / 4× OOP, only when ≤ 1/3 of the effective stack (15bb: jam only).
- Uniform stacks 15–60bb (validator 10–100), table sizes 2 / 6 / 7 / 8 / 9, antes from settings, **chipEV only**.
- Called pots (§2.1): normalized realized share `e·rA / (e·rA + (1−e)·rB)`, R_IP 1.05, R_OOP 0.88, δ pair +0.02 /
  suited +0.04 / offsuit −0.03, scaled to 0 between SPR 6 and SPR 1. Our own assumptions; sources validation-only.
  All-in terminals exact (shipped win / tie tables, `posts` / `showdownStacks` / `tieStacks`).
- Solver (§3.1): CFR+ per opener sub-game (chipEV sub-games are independent, §1.5), 169 classes, opener ↔ responder
  card removal, own-reach-weighted linear averaging, exploitability every 10 iterations, target 0.002 bb per reach of
  k, cap 2,000. On demand in the interactive worker, worker LRU of 32 sub-games; no shipped JSON in 1a.

**Acceptance criteria.**
1. `src/lib/preflop.ts` exports the API of PREFLOP.md §6; `preflopGameErrors` returns Vietnamese messages for n ∉
   {2,6,7,8,9}, stack ∉ [10, 100], open ∉ [2, 5], bad ante; `solvePreflopOpener` throws them.
2. Sizes follow §1.2 exactly (open / SB open / HU open / 3-bet IP vs OOP / availability rule / all-in), unit-tested at
   15, 20, 25, 60bb, open 2 / 2.2 / 2.5, 8-max and HU.
3. Chip conservation and share identities of §5.2 hold for all 10 terminal types (1e-9).
4. `allowRaise: false` reproduces `solveMultiPushFold` chipEV (§5.1 tolerances) for 8-max 15bb BB ante and 6-max 12bb no
   ante, every opener.
5. Symmetry (§5.3): 9-max LJ ≡ 6-max UTG and 9-max CO ≡ 6-max CO with BB ante and no ante; two solves identical.
6. Sanity bands of §5.4 pass; solver checks of §5.5 pass (converged within the cap for 8-max 25bb UTG + BTN, 9-max
   60bb UTG, HU 40bb).
7. Study tab: switch "Push/fold ≤ 20bb" | "Preflop 15–60bb (xấp xỉ)"; the push/fold view is unchanged (all existing
   smoke checks pass). Preflop view per §4: settings line, stack slider 15–60 + quick buttons, node radio (Mở bài (RFI)
   / Gặp open raise / Gặp open all-in), hero / opener selects (default hero from settings, 25bb, RFI), 169-cell
   action-mix grid with the 4 action colours and a legend of the actions present, hand filters, detail (frequency +
   EV vs fold per action, best action, equity vs opener range on facing nodes), range summary, exploitability footer,
   rare-node message, progress + Huỷ.
8. Honest labelling (§4.6): "xấp xỉ" badge on every title, "Vì sao xấp xỉ?" panel with the realization / one-caller /
   chipEV text, ICM / bounty notice when the stage is not early / mid or the event has bounties, SB-limp notice when the
   setting is "Limp hoặc raise".
9. 15–20bb (§4.5): note + "Mở Study push/fold {S}bb" button that switches to the push/fold view on the matching node
   and stack; push/fold view's > 20bb warning has "Xem Preflop 15–60bb".
10. Switching hero between responders of the same opener, or vs raise ↔ vs all-in, triggers no new solve.
11. Budgets of PREFLOP.md §3.3 added to `bench/budgets.json` (with `_doc` text) and met; `bundle.StudyTab.js` stays within
    its current budget.
12. `npx tsc -p .`, `npm test`, `npm run build`, `qa/scripts/smoke.cjs` pass.

**UI notes.** New lazy component `src/components/PreflopStudy.tsx` (own chunk), pure node logic in
`src/lib/preflopStudy.ts`, colours in `display.ts` (Fold #2b3642, Call #009E73, Raise/3-bet #E69F00, All-in #CC79A7),
CSS classes `.pf-grid .pf-cell .pf-legend .pf-detail .pf-summary .pf-approx h3.pf-title`. Reuse `RangeGrid` layout
helpers, `HAND_FILTERS`, `vsRange`, the focus-store hover pattern and `computeLatest` from StudyTab. All copy
Vietnamese (strings in §4).

**Poker / maths notes and assumptions.** All in PREFLOP.md §1–§2: realization numbers are our assumptions (labelled),
one-caller bias (cold calls too wide), batch-1 truncation after 3-bets (opener: fold / call / jam only), SB raise-only,
chipEV only (ICM mapping decided for batch 2: two-outcome pot lottery through ICM, §2.4), card removal opener ↔
responder only.

**Test plan.** `tests/p3-preflop.test.ts` (sizes, errors, accounting, share identities, push/fold parity, symmetry,
determinism, convergence, own-reach averaging helper, sanity bands) and `tests/p3-preflop-study.test.ts` (node
clamping from settings for every table size, report: freq rows sum to 1, EV vs fold = 0 for fold, best action, summary
combos sum to 1326, rare flag, equity vs opener range in [0, 1]). Bench: `bench/core.bench.ts` preflop.* cases,
`bench/app.bench.mjs` app.study.preflop.*. Smoke (`qa/scripts/smoke.cjs`, after the push/fold Study block): click
"Preflop 15–60bb (xấp xỉ)" → `.pf-grid .pf-cell` count 169 within 60 s, title matches `/mở bài — 25bb — chipEV/` and
`.pf-approx` has "xấp xỉ"; summary matches `/Raise [\d.]+% \([\d.]+\/1326 combo\)/`; "Gặp open raise", hero BB, opener
BTN → title `/^BB vs BTN open 2bb — 25bb/`, legend has Call, 3-bet and All-in; hover AA → detail has a `%` and a
`[+−-][\d.]+bb` per action and "Equity vs range open"; stack quick button 15 → legend has no "3-bet" and the
"Mở Study push/fold 15bb" button exists; no console errors.

**Out of scope.** Drills; Study nodes vs 3-bet / vs 4-bet and 4-bet-to-size (B-44); ICM, PKO, chipEV ↔ ICM (B-44);
shipped grid (B-43); SB limp (B-46); multiway / squeeze (B-47); per-seat stacks (B-48); realization calibration
(B-49); Ranges-tab comparison.

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-42 | P3-1a: tournament preflop solver (chipEV, realization-factor postflop, exact all-ins) + Study "Preflop 15–60bb" for RFI / facing open raise / facing open all-in, on demand (spec in Next, docs/PREFLOP.md) | feature | user plan Phase 3 batch 1 | next | 3 |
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
| T-5 + T-3 | RNG mode + timebank, drill levels 3–4 (package T-B; spec in git history) | feat/T-B-rng-timebank |
