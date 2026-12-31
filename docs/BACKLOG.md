# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Defaults: GG table, 8-max, BB ante, freezeout (PKO until UX-3b). Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

_B-44 is split in two. **B-44a** shipped in PR #51 (docs/PREFLOP.md §9.1–9.4). **B-44b** (ICM preflop + chipEV ↔ ICM
comparison) is in PR #53; design, checks and cost are in docs/PREFLOP.md §9.5._

### Package B-44b: ICM preflop, chipEV ↔ ICM comparison (PR #53)

- **Built.** Generalized payoffs (called pots as per-seat lotteries; chipEV speed unchanged), ICM payoffs from the
  push/fold engine in bb-equivalents, the opener's fold value from the later openers' chipEV strategies evaluated under
  ICM (approximation, labelled), on-demand ICM request in the worker (grid settings and stacks), Study model switch with
  the comparison line, marks on moved classes and a chipEV column.
- **QA B-44b fixes (qa/reports/B-44b/fixer.md).** ICM single-raised pots carry stack risk (P-1), full backward ICM
  chain for the last two openers (P-2), per-table fold-value cache (R-3), lazy unused terminals (F-3), comparison
  copy and reach states (T-2, P-6, U-6), Study model fieldset / corner flag / situation line (U-1…U-13, R-1, R-2).
- **Deferred.** PKO preflop → with per-seat stacks (B-48; uniform stacks + PKO is off by product rule). ICM in the
  preflop drills (B-45).
- **B-44b deferred (QA round B-44b, qa/reports/B-44b/fixer.md):**
  - perf F-2: run the table's ICM evaluations on the icmPool helpers (or prefetch the table's ≈ 30 multisets when the
    model switches to ICM); then the full backward chain could become the default for every opener (P-2 rest).
  - perf F-6: cooperative cancel for ICM preflop requests (`check()` between chain openers) + chain progress.
  - perf F-7: warm start of the ICM CFR+ from the chipEV answer (needs a tolerance test).
  - ux U-10: Bubble notice as a one-tap "Xem theo ICM" action, stage and PKO notices split (PM: ICM default from
    nearBubble?). ux U-12: one comparison language for push/fold and preflop Study (radio name, diff toggle).
  - poker-critic ideas: break-even equity chipEV → ICM per calling spot; full-chain toggle for early openers; ICM cost
    of playing the chipEV strategy (feeds B-45); uneven stacks (B-48); stage presets strip with one-click swap.
  - P-1 rest: a calibrated SRP stack-off under ICM for ≥ 20bb (SPR ≥ 3 still carries no stack risk).
- **From QA B-44a (qa/reports/B-44a/fixer.md), still open:** F-3 rest (transferable equities, lazy after-raise kinds).
  Study UX leftovers U-4 (node fieldsets), U-9 (collapse "Vì sao xấp xỉ?"), U-10, U-11, P-4 ("EV gần bằng nhau"
  badge), villain default = BB on after-raise nodes (P-3). F-2 is moot for ICM (one solve per request, not a full
  backward chain). Not this package: F-6 (Phudu font inlined into first-paint CSS).

#### Order after B-44
1. **B-44b** (this spec), then **B-45** (drills for every preflop node, including the B-44a nodes).
2. **T-7** (shipped), **DRILL-3 realism II** (B-87…B-90, built: docs/TRAINER.md §8, qa/reports/DRILL-3/), then **T-9** (built: docs/TRAINER.md §9).
3. **UX-2** (B-73 + B-72, with the rest of B-75) shipped: docs/DESIGN-TOKENS.md Part 2, qa/reports/UX-2/. **B-79 / B-80** (Vite 8, Vitest 5, TypeScript 7, React 19) shipped: qa/reports/B-79/. **B-66e / B-81c** shipped: qa/reports/B-66e/. **B-66c / B-81a** shipped: qa/reports/B-66c/. **UX-3** (five sections, bottom bar on phones, start page, range picker in Equity, chip chop in ICM) shipped: qa/reports/UX-3/. Next: the open list below by score.

_Earlier "Next" specs (DRILL-2, DRILL-1, FIX-3, FIX-2, FIX-1, "Bàn của tôi", UX-1, B-43, …) are in git history._

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-44 | P3-2: **B-44a shipped** (PR #51: 4-bet to size + 5-bet jam, stack-off at low SPR, Study nodes after a raise, grid format 3). **B-44b in PR:** ICM preflop on demand + chipEV ↔ ICM comparison (PREFLOP.md §9.5); PKO preflop deferred to B-48 | feature | user plan Phase 3 batch 2 (+ dogfood U-15 "no ICM / bounty at 15–60bb", U-4 "BB vs BTN 25bb 3-bet 0%" = known P3-1a P-5) | high | 3 |
| B-45 | P3-3: Trainer drills for every preflop node (Fold / Call / Raise / 3-bet / 4-bet / All-in). **Built** (docs/TRAINER.md §6): Trainer → "Preflop 15–60bb", every node kind, chipEV or ICM, session stats in memory | feature | user plan Phase 3 batch 3 (+ dogfood U-15: the grinder's #2 request) | high | 3 |
| B-45c | Preflop drill leftovers after B-45b (levels, RNG / timebank, history, report, "Drill lại", Study link shipped: docs/TRAINER.md §6.1): F-4 several hands per ICM sub-game, F-5 ICM cache, F-6 smaller answers, P-4 frequency-weighted spots, U-5 chosen-action text mark, U-9/U-10/U-12/U-14–U-16 (qa/reports/B-45/fixer.md); QA B-45b: smoother Cấp 1 → 2 step, push/fold local history lost between two tabs (T-1, fixed for preflop only), push/fold vs preflop timeout rule; code clean-up in qa/reports/B-45b/skills.md | feature | B-45b | med | 3 |
| B-46b | SB limp leftovers (the bots and the heads-up mini-tournament limp: done, docs/BOTS.md): grade the limper's second decision in hand histories, a BvB summary by stack (docs/PREFLOP.md §10) | feature | QA B-46 | med | 3 |
| ~~B-47~~ | **Shipped 2026-12-26** (PREFLOP.md §11): cold calls from every seat, squeeze, BB overcall, small 4-bets from 40bb. Left (B-47b): overcalls by other seats, cold calls and small 4-bets against a 3-bet, limps before the SB. — Preflop: multiway (cold call + squeeze, BB overcall) beyond the one-responder model | feature | PM P3-1 (+ dogfood U-4 "SB vs BTN 40bb all-in 16%" = known P3-1a P-2, BB-only flats) | med | 3 |
| ~~B-48~~ | **Shipped 2026-12-26** (PREFLOP.md §12): the stacks of the settings seat by seat in the preflop solver and Study (chipEV, ICM, PKO / KO bounties; tables of 3–5 too), and imported hands: an error is checked again at the hand's real stacks. Left (B-48b): preflop drills with uneven stacks and bounties, bounties in imported hands (the seats' bounties are in PokerStars histories), a measured stack-off rate with a bounty in the pot. — Preflop: per-seat stacks (final table), then PKO preflop | feature | PM P3-1 | med | 3 |
| ~~B-49~~ | **Shipped 2026-12-26** (PREFLOP.md §2.1): called pots valued from our own postflop solves, by who raised last. Left (B-49b): 15–25bb stacks still jam more than published charts (the value of a call does not know that the caller's range is capped; PREFLOP.md §2.1 Limits); three-way pots are an estimate. — Preflop: calibrate the equity-realization factors against our own postflop solver, then replace them by postflop sub-solves | feature | PM P3-1 | med | 4 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV). **Built** (docs/TRAINER.md §7): Trainer → "Chơi cả giải", push/fold from a stage preset to the end, table balancing, field busts, place + prize, EV lost in bb and buy-ins, run kept in localStorage | feature | user + docs/TRAINER.md | med | 3 |
| R-1 | **Realism review 1** (qa/reports/realism-1/, owner 2026-12-25: every gap with a real table gets fixed). Round 1 shipped: tournament run asks every turn, side pots, real blind schedule. Round 2 (qa/reports/realism-2/): drills (pot + price line, no push/fold spots or grades where real players raise small / limp, tolerated hands where the model's error is larger than the difference: `modelDoubt`, ITM), hand import (3-bets, no grade off the solution), run (every unscored turn listed with its price), range syntax, glossary. Round 3 shipped (docs/BOTS.md, last section): Đấu bot (own bet size after the flop, board street by street, dealer button, deciding kicker, whole chips, choice at 2bb, no repeated flops). Still open: satellite $EV in seats (realism-2 lookup R-9) | feature | owner | high | 5 |
| R-4 | Resteal drill (12–25bb shove over an open), as a preset of the preflop drill: every seat's 3-bet shove, after the cold-call release (B-47). Done 2026-12-31: a turn behind a shove and a call is graded in the tournament run (`overcall.ts`). Left: the same spots in the push/fold drill, call against all-in over the top; with a 2bb SB in between the BTN "shoves" 98% at 15bb (QA B-48 R3-1; the preflop solver with own stacks has the cure: `vsJam` in preflop.ts) | feature | realism 2 (critic D-14), 4 | high | 3 |
| ~~R-2~~ | **Shipped 2026-12-26** with B-47 / B-49 (new grid and flops; `modelDoubt` reduced to one 0.1bb band). — Preflop model: calls of an open from every seat (B-47) and called pots valued by the postflop solver (B-49): AA flat in the BB "costs 6.57bb", BTN folds 87s–65s at 50bb, BB folds too much. When it ships, re-check or drop the hand lists and bands of `modelDoubt`. Needs a new preflop grid and flop rebuild | feature | realism 1: U-3, U-6, X-1, X-2 | high | 4 |
| R-3 | Tournament run with small raises and postflop play: use the bot engine heads-up, then for two-player pots; side-pot betting after an all-in is called ; needs the preflop solves with a stack per seat (B-48) | feature | realism 1: U-5, verify-run R-3 | high | 5 |
| R-10 | Bot flaws, with the next flop rebuild after B-47: the calling station calls all-ins on the turn and river without a pair or draw (K2 high for 12bb); hands a bot adds before the flop (light 3-bet caller) bluff at the solver's rate when checked to, so slow-playing is the best exploit against it more often than against a real light caller; flop data for hands the player opens a little too wide (54s BTN), now not graded | realism | realism 4 (P-1, P-3, P-5) | high | 4 |
| R-11 | From the bot QA of the cold-call release (`qa/reports/cold-calls/*-bots.md`): the BB's flats (pairs, suited aces) are missing from the flop solves, so a call with 55 has no flop grade (add with `EXTRA_WEIGHT` at the next rebuild; cure is B-49b); raises over an SB limp are not graded because the model raises trash (72o) and checks K9o: measure raised limped pots for weak hands; A3o cold call in the SB at 20bb looks loose; "Cỡ khác" below the fold at 1280x800; a link from a bot decision to the lookup with the same setup. |
| T-7b | Tournament run rest: bounties (PKO heads / cash), deeper stacks via preflop nodes, save runs to history / account + run report, calibrate the bust-rate and blind models | feature | T-7 scope cut | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan. **Built** (docs/TRAINER.md §10): Trainer → "Kế hoạch luyện" | feature | user + docs/TRAINER.md | high | 6 |
| T-8b | Training plan rest: imported hand histories in the leak profile, a trend per leak group, streak / goals, custom length of the plan, drill of one position; B-30's same-run re-queue; QA leftovers (P-12, F-3, F-4, bench budgets: qa/reports/T-8/skills.md) | feature | T-8 scope cut | low | 6 |
| T-9b | Custom drills rest: statistics per drill (`spot.drill`), preflop 15–60bb nodes in the builder, "Kiểm tra tình huống" (solve before saving), `A2+` / `Ax` hand syntax, range preview, a "Chép link" button, drill count on the entry button, same drill id in two accounts on one device | feature | T-9 scope cut + qa/reports/T-9 | low | 3 |
| T-9 | Trainer: custom saved/shareable drills; spot builder (pick position, stacks, action, then drill). **Built** (docs/TRAINER.md §9) | feature | user + docs/TRAINER.md (+ dogfood U-15) | med | 3 |
| T-11 | Practice vs bot: GTO bot + exploitable opponents, graded vs GTO and vs the best exploit; solver only, no Claude API. Design and steps T-11a…d: docs/BOTS.md. The flop solver (P4-2), per-action EV, real suits and preflop ranges (P4-3) are in; T-11a (GTO bot) and T-11b (five bots with a weakness, second grade against the best exploit) and T-11c (unnamed opponent) and T-11d (mini-tournament: heads-up knockout) shipped; rest in T-11e | feature | user 2026-12-25 | high | 5 |
| T-11e | Drop the flop raise of a 3-bet pot that leaves under a third of the stack (same decision as the all-in, QA donk P-5), second size in limp pots, at the next flop rebuild; GTO bot rest: save hands to the account and feed the leak profile (T-8), more spots and flops, ICM, hand replay link; preflop realization of middle pairs in the BB (99 "loses" 1.3bb by flatting, QA T-11a P-3); tag river bluffs by equity against the hands that continue (P-5); push/fold flaws for the bots, an unnamed opponent in the mini-tournament (T-11d) | feature | T-11a | med | 5 |
| B-24 | Closed as measured in DRILL-2 (PR #47): modulepreload for the drill chunk was measured and not shipped. Retention shipped in DRILL-1 (PR #42); compact `spot` dropped | perf | QA B-6 perf | — | — |
| B-26 | Trainer: sync the difficulty level + adaptive window to Supabase (v1 keeps it in localStorage per user/device) | feature | PM T-A | low | — |
| B-27 | Session report: filters (stage/stack/position/grade) and export/share a hand (TRAINER.md §5) | feature | PM T-A | low | 6 |
| B-29 | Session report: per-node weakness map ("too loose / too tight" per hand class) and a leak summary splitting EV lost into played −EV vs folded +EV hands | feature | QA T-A poker-critic ideas | med | 6 |
| B-30 | "Drill lại" spaced repetition: re-queue a replayed spot still answered wrong a few hands later, retire it after two correct answers (with T-8) | feature | QA T-A poker-critic ideas | med | 6 |
| B-31 | Trainer: separate adaptive level per node type (open vs call; ICM bubble calls are much harder than opens) | feature | QA T-A poker-critic ideas | low | 2 |
| B-32 | Rest after DRILL-2 (debounced writes shipped in PR #47; the policy object in PR #42): running aggregates for the session panel instead of recomputing over every record per answer; a replay queue instead of the replay run's cursor + `left` set | chore | simplify T-A | low | 2 |
| B-33 | Drill RNG: mixed status stability-aware (QA T-B P-1 option c): the solver reports a class's frequency at an intermediate CFR+ checkpoint (e.g. the average over the last half of the iterations) next to the final one, and a class is mixed only when both are in 10–90% and agree within 0.10; needs a snapshot in `solveMultiPushFold`, a new result field through the worker, study reports and caches. Until then RNG grading is EV only and "Đúng tần suất" is informational | feature | QA T-B poker-critic P-1 / fixer | med | 2 |
| B-34 | Drill: frequency-answer mode ("bao nhiêu % shove?" on borderline hands, scored by the distance to the solver frequency, same convergence caveat), paired with the B-6 range-paint mode | feature | QA T-B poker-critic ideas | low | 6 |
| B-35 | Study: stability-tagged charts (solver frequency ± the last-half vs full average), so students see which cells are noise (with B-33) | feature | QA T-B poker-critic ideas | low | 2 |
| B-36 | Drill speed analytics: decision-time distribution per node type and per grade ("slow but correct" vs "fast and wrong"), flag wrong answers in < 1 s (autopilot leaks), per-hand time column in the session report | feature | QA T-B poker-critic ideas | low | 6 |
| B-37 | Drill: progressive timebank (15 → 10 → 8 → 5 s as the speed stats improve) instead of Cấp 4's fixed 10 s | feature | QA T-B poker-critic ideas | low | 2 |
| B-38 | Drill Cấp 4: bias dealing toward bubble / ITM call nodes (ICM pressure at speed; with B-31) | feature | QA T-B poker-critic ideas | low | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-73a | Design system rest after UX-2: colour-blind safe diverging scale for the diff grids, extract `SegmentedControl` / `StatTable` / `SeatTile` / `Drawer` / `StatusLine`, move old paddings to the space scale | ux | B-73 rest | 1 (2×2÷4) | — |
| B-73b | UX-2 QA deferrals: Study results far below the settings on a phone (collapse the settings), lab legend and side-by-side layout, touch drag paint on Ranges, warmer `--act-fold` (design choice of the owner), grid cells as `div` with own Enter/Space, one `useHand()` for hover / selected / fixed mark | ux | UX-2 QA | 1 | — |
| B-75a | Paste the login email templates (`supabase/templates/`) into the Supabase dashboard: needs the owner, the Management API token is not valid | chore | B-75 rest | — | — |
| B-68b | FGS rest: 2 hands at 6+ players (needs a faster value solve), FGS drills for 2–5bb stacks in the first two seats, ICM and FGS fold values side by side | feature | QA B-18-B-68 | low | 2 |
| B-76 | Push/Fold + Study: one-click "Bàn PKO mẫu" (realistic mixed-stack table drawn like the drill: log-normal around the average, bounties from `drawBounties`) — writes to the saved settings, needs a UX decision (confirm / undo) | feature | dogfood PC §B-61 rec. 1 | 3 (3×2÷2) | 2 |
| B-77 | PKO "cover map" in drill / Study feedback: who covers whom, each seat's bounty in bb | feature | dogfood PC idea 2 | 3 (3×2÷2) | 2 |
| B-78 | Drill "AA fold" challenge pack: ~20 curated satellite / FT-bubble spots where premiums fold, mixed with "call AA vs a tiny stack" counter-examples (needs T-9 saved drills) | feature | dogfood PC idea 4 | 2 (2×2÷2) | 6 |
| UX-3c | Rest of the UX-3 review: "Lời giải" and "Bảng push/fold" overlap (D-6), small ones of P-5; check by hand on a real phone | ux | qa/reports/UX-3/ | low | — |
| B-81b | Ranges import: make "Study → Preflop 15–60bb" in the approximation note a real link (needs tab routing, e.g. a hash/route per tab) | feature | B-81 poker-critic P-7 | low | — |
| **DRILL-1 QA round leftovers** (qa/reports/DRILL-1/; worker / bench items R-5, R-6, F-2, F-6, F-8 are in DRILL-2) | | | | | |
| B-91 | ICM helper pool sizing (perf F-3): measure on a real 8-core device; if scaling holds, allow `min(5, cores − 2)` helpers | perf | QA DRILL-1 perf F-3 | 2 (2×1÷1) | — |
| B-92 | Satellite bubble scenario on evenly split tables (11 left on 8-max = 6 + 5; today a full table, `satSeats`): its hero buckets and the "safe vs medium" lesson need re-checking short-handed | feature | DRILL-3 (D-2 rest) | 1 (2×1÷2) | 2 |
| B-66d | Bench: `app.firstLoad.session.prod` (preview of `bench/results/dist-prod`, Supabase faked by `page.route`, CDP Fast 3G, nav start → `.hdr-user`), budget ≈ origin/main + 10% (~2,100 ms), so a startup waterfall that only exists with env (B-66a perf F-1) is caught by `npm run bench` | chore | QA B-66a perf F-3 | low | — |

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
  + 10%. → FIX-2 QA perf round (with B-58 F-8).
- **Perf F-8 (headroom):** `preflop.grid.file.max.gzip` and `preflop.grid.total.raw` sit at 92–93% of budget; the next
  model changes (B-44 / B-47 / B-49) may cross them. Fallbacks in PREFLOP.md §8.2 (1/100 rows for late nodes, split
  `ring`); a binary payload would be −23% gz (771 vs 1,005 KB) but loses CDN JSON compression — last resort.
- **Tester T-5:** `qa/scripts/tb-tester.cjs` "timeout shows as hết giờ in the worst list" is flaky (random drill spots);
  assert on a deterministic spot. → **in FIX-2** (with B-65(c)).
- **Poker-critic P-6 polish:** the footer's "/ lượt tới BTN" would read better as "khi fold tới BTN" (1a copy, shared
  by the on-demand footer and tests). → shipped in FIX-1.

### Deferred from the B-58 QA round (fixer, 2026-12-10; reports in qa/reports/B-58/)
Triage 2026-12-11 (FIX-2): R-5 → B-25; F-3 → FIX-2 (developer); F-7 and F-8 → FIX-2 QA perf round (bench only).
- **Reviewer R-5 (rotation cache loss on abort):** with Xoay button, "Chia lại" / "Áp dụng & chia lại" / "Huỷ" during
  the prefetch terminates the worker (`stopRun` → `ctl.abort()`), and every table solve already cached (LRU 24) is lost,
  so the next rotation re-solves each button position (seconds each with ICM 8–9-max). Options: in table mode let the
  in-flight prefetch finish and drop its result (same game set, useful for the cache), or a cooperative "cancel" message
  the solver checks between iterations instead of terminating the worker.
- **Perf F-3 (lazy drillTable import):** DrillRun imports `lib/drillTable` statically, so every random-drill user
  downloads its 1.3 KB gz chunk. Load it in `prepareTable` with `memoImport(() => import('../lib/drillTable'))`, like
  the satellite chunk. Bytes only (DrillRun is prefetched on mount).
- **Perf F-7 (satellite next-hand bench):** satellite spots return fewer than 3 drillable reports in ~40% of solves, so
  the next hand needs a new solve more often (cold solve median 2.5 s, p90 3.7 s). Add `app.drill.satellite.next`
  (budget 500 ms, like `app.drill.next.icm`) in the next perf round.
- **Perf F-8 (bench method):** `host.cpu.control` (single-thread loop) reads normal under multi-agent contention that
  slows unchanged code up to 2×. Until the control measures contention (a 4-thread worker loop, or the load average
  recorded with each run), confirm drill / app deltas with an interleaved origin/main A/B. (Related: P3-1b perf F-6.)

### Dogfood 2026-12-10: finding → backlog map (PM, 2026-12-10)
Every finding is mapped. Report IDs: player U-1…U-16, ux-critic D-1…D-13.

**Player findings**
- U-1 → B-58 (drill on the settings' table) and B-56 (UI note + drawer copy, UX-1).
- U-2 → B-61 (PC).
- U-3 → B-60 (PC).
- U-4 → split by cause; see "U-4 cross-check" below.
- U-5 → B-51.
- U-6 → B-50 (a, b), B-53 (c, d) and B-70 (e).
- U-7 → B-70.
- U-8 → B-59 (PC), plus the bounty part in B-61 and the FT bounties in B-58.
- U-9 (slow bubble deals) → B-22 (existing perf item, updated).
- U-10 (ICM field groups) → B-64. The hand-off called this "U-9"; in the report it is U-10.
- U-11 (Equity errors in English) → B-9 (existing, now UX-1). The hand-off called this "U-10"; in the report it is
  U-11.
- U-12 → B-65.
- U-13 → B-52 (landing, UX-1) and B-66 (beginner mode).
- U-14 → B-67.
- U-15 → existing items: B-45 (15–60bb drills), B-44 (preflop ICM / PKO), T-9 (spot builder), B-58 ("play my FT"),
  B-46 (SB limp), T-8 / Phase 6 (leak tracking), Phase 7 (HH import), Phase 4 (postflop). New: B-68 (FGS).
- U-16 → B-69.

**UX-critic findings**
- D-1 → B-55 (tokens and non-preflop grids, UX-1) and B-73 (rest, Nash ramp).
- D-2 → B-52.
- D-3 → B-70.
- D-4 → B-50.
- D-5 → B-54 (UX-1) and B-73 (Preflop labels); the disabled buttons go to B-52 / B-74.
- D-6 → B-51.
- D-7 → B-71 (copy), B-66 (jargon) and B-67 (legacy cash).
- D-8 → B-56 (UI) and B-59 (mid stage).
- D-9 → B-57 (UX-1) and B-73 (field groups).
- D-10 → B-73.
- D-11 → B-54 (UX-1) and B-72.
- D-12 → B-74.
- D-13 → B-75.

**U-4 cross-check against the P3-1a labelled limits**
The labelled limits are: BB-only flats, no squeeze, chipEV, the realization model, and the fold / call / jam truncation
after a 3-bet.
- **"SB vs BTN 40bb all-in 16%":** explained by BB-only flats. The SB cannot flat, so it continues by jamming
  (P3-1a P-2, PREFLOP.md §1.3). This is labelled, so it goes to B-47 with no new item.
- **"BB vs BTN 25bb: T7s jams 98%, 3-bet 0.0%":** explained by P3-1a P-5 (small 3-bets are rare at 20–30bb in this
  model) plus the truncation after a 3-bet. This is labelled and goes to B-44, with no new item.
- **"BTN RFI 25bb folds 98s–54s, T7s, T9o but opens K2o, K3o, Q8o, Q5s, J9o; 22 jams 100%":** the labelled limits do
  **not** explain this hand-class ordering. It is a genuine open question and goes to **B-62** for the poker-critic.
  - Likely suspects: the realization model gives no playability credit to suited connectors (B-49), and reshove-heavy
    defence favours blocker / high-card hands at 25bb.
  - Ranges are not changed until the report.
- **Default nodes:** a UX issue, B-63 (after B-43, because it touches `PreflopStudy.tsx`).

**Needs poker-critic input before any change**
- B-60 (satellite scenarios and the bb equivalent).
- B-61 (PKO default: model or default?).
- B-62 (BTN 25bb ordering).
- B-59 (mid-stage model).
- Light checks, which can run alongside the implementation: B-58 (nodes of a fixed table), B-64 (display rule), and
  B-65 part (a).

Done: the poker-critic preflight is in `qa/reports/dogfood-2026-12-10/poker-critic.md` (verdicts for B-58…B-65(a) and the
new P-1, fixed in B-43).

**Queue (updated 2026-12-10 after B-43 and UX-1 shipped; PC preflight done)**
1. Package "Bàn của tôi": B-58 + B-60 + B-61 + B-65(a) (spec under "## Next").
2. B-59 (mid stage, realistic field, level progression; schema change).
3. B-63, then B-70.

Updated 2026-12-22: B-82 (PR #36) and B-86 (PR #37) shipped. DRILL-1 (B-59 + B-22, with B-24, B-25, B-32 and B-83) is in progress on `claude/project-thread-oh2mth`; Parts 3–4 become DRILL-2 if they do not fit (superseded by the next line).

Updated 2026-12-22 (PM, after PR #42): DRILL-1 shipped (B-59, B-22, B-83, the B-24 retention part and the B-32 policy object; see Done). DRILL-2 (B-25 + the rest of B-32 + B-24 modulepreload + DRILL-1 QA worker / bench leftovers) is in progress on `claude/project-thread-oh2mth` (worktree `/home/user/wt-drill2`); B-44 follows in its own thread. DRILL-1 QA poker leftovers P-4…P-7 → B-87…B-90, perf F-3 → B-91 (see "Order after DRILL-2").

## Done
| ID | Title | PR/commit |
|---|---|---|
| — | QA round 1 fixes, exact equity matrix, QA + improvement agents | merge 33ad6cd |
| B-18 | ICM: exact Malmuth–Harville for any field size (race integral, `icmField.ts`), so no field is simplified any more; the subset DP of B-12 and its helper pool are gone | QA B-18-B-68 (qa/reports/B-18-B-68/) |
| B-68 | FGS: ICM after 1–3 more push/fold hands of this table (Study, Push/Fold; "So sánh ICM ↔ FGS"), labelled limits | QA B-18-B-68 |
| B-66c | Drill results answered while a stored session is still being restored (or its load failed until "Thử lại") move to the account once it is known; a failed save keeps them on the device. Both drills | QA B-66c (qa/reports/B-66c/) |
| B-81a | Ranges import: a result for old settings is dropped with the usual note also when it finishes with the Ranges tab closed | QA B-66c |
| B-66e | Expired / used sign-in link: message in Vietnamese in the open sign-in popover, error removed from the URL, a stored session is kept. Popover messages wrap ("Đã gửi link…" was off-screen on phones) | QA B-66e (qa/reports/B-66e/) |
| B-81c | qa/scripts/verify-round1-extra.cjs: the 3 failing checks were stale (B-74 "—" placeholder; the drill now starts with "Bắt đầu drill"), no regression; script updated | QA B-66e |
| B-79, B-80 | Majors: Vite 8, Vitest 5, plugin-react 6, TypeScript 7, React 19, Vercel analytics / speed-insights 2; `npm audit` 0; same browser targets as before; lazy panels without Suspense (React 19 holds a fallback for 300 ms) | QA B-79 (qa/reports/B-79/) |
| UX-3a | Phone and Back: Back closes the settings and the glossary and returns to the scroll position; the plan bar stays while its step is unfinished; drill settings fold into one line while a hand is shown; bigger touch targets, titles on every lookup view, same wording and form rows, ICM table fades where it goes on | UX-3 ux-critic D-3, D-4, D-6, D-9–D-12, P-4, tester T-6 |
| UX-3b | A new visitor starts on a freezeout instead of a PKO (`defaultSettings`); saved settings and the GGPoker site preset are unchanged | UX-3 ux-critic D-5 |
| B-72, B-73, B-75 | UX-2: one hand grid with arrow keys, legends, Nash ramp, scales, touch targets; Vietnamese grades and badges, share image, icons, login email templates | UX-2 PR |
| B-1 | Tournament settings model + settings panel | PR #12 |
| B-2 | ICM engine + bubble factors + ICM calculator tab | PR #14 |
| B-3 | Multiway push/fold solver (≤ 20bb): shove + call-off from every seat, antes, chipEV / ICM / PKO | PR #17 |
| B-4 | Nash chart view: max stack to shove / call per hand per position | PR #19 |
| B-5 | Study view: spot picker, shove/call grid, EV per hand, chipEV ↔ ICM and bounty comparisons | PR #21 |
| B-6 + T-1 | Tournament drills (shove/call/fold by stage, EV-loss grades, history) | PR #22 |
| T-2 + T-4 | Difficulty levels 1–2 with adaptive gates, session report + "Drill lại" (package T-A; spec in git history) | PR #24 |
| T-5 + T-3 | RNG mode + timebank, drill levels 3–4 (package T-B; spec in git history) | PR #26 |
| B-42 | P3-1a: tournament preflop solver + Study "Preflop 15–60bb" (chipEV, logit realization model; spec in git history + docs/PREFLOP.md) | feat/P3-1-preflop-solver |
| UX-1 (B-50..B-57, B-9) | Dogfood quick wins: mobile overflow, drill landing/focus/marking, touch, contrast + focus ring, action-colour tokens, stage note, sticky drawer footer, Vietnamese errors | PR #29 |
| B-43 | P3-1b: shipped preflop grid (189 files, content-hash dir), lazy loader, instant stack switching, P-1 off-path EV fix | PR #30 |
| B-62 | BTN 25bb RFI ordering: PC report (not a solver bug; one-responder reshove pressure + no playability term); labelled in "Vì sao xấp xỉ?" in B-43. Root-cause fix tracked in B-44 / B-47 / B-49 | PR #30 |
| B-28 | `drill_decisions_session_idx` index | T-A code-review (schema.sql) |
| B-40 | `bundle.display.js` budget: verified on main (0.35 KB raw / 0.3 KB gz in bench/budgets.json; measured 0.29 / 0.25 KB 2026-12-10) | closed in FIX-1 triage (already on main) |
| B-39 | Bench noise note (hover.max / tableField near budget on a slow host): closed, no code change; re-open only if both fail with a normal `host.cpu.control` (perf F-6 tooling note stays) | closed in FIX-1 triage (not a bug) |
| FIX-1 (B-7, B-8, B-11, B-19, B-63, B-70, B-74a) | Range round-trip + strict frequencies, dead-worker restart, shipped Nash charts win, Preflop Study defaults, header/nav redesign, empty states | PR #31 |
| FIX-2 (B-16, B-17, B-20, B-21, B-23, B-10, B-64, B-65, B-67, B-69, B-74) | Cash content removed (B-67), all-seated rule (ICM/drill), effective-stack titles, merged ICM field row, worst-list threshold, paste-box errors, `<0.01%`, shared GridPlaceholder, tests typechecked in CI | PR #33 |
| FIX-3 (B-71) | Copy pass: one Vietnamese name per spot ("Open shove", "Gặp shove", "Gặp open shove"), "Solve" → "Giải", tab "Push/Fold", one "xấp xỉ" disclosure per view (Preflop on the first screen), session report "fold → shove" | PR #35 |
| B-85 | Stale QA scripts fixed (no real app bugs found): p3a-tester-stacks / -explore / -probe-stale (P3-1b snapping grid slider, "Stack khác", title badge; superseded-solve latency now info-only), fix1-tester-explore (99:1.00 → 99 accepted, third round trip must be identical), b5-tester (PKO needs per-seat stacks, B-61), ta-tester-explore (only `.scroll-x` / `header nav` may overflow), fix2-tester-explore ("min-cash" is a tournament term; payout fixture sums to 100%), b3-fixer-ui (B-61 bounty copy), ux1-tester-explore (skip `.nc-placeholder` grids) | PR fix/b85-qa-scripts |
| B-81 | Ranges: "Nạp range giải đấu" — one-click import from Preflop 15–60bb (shipped grid first, live solve otherwise; effective-stack default, honest names such as "3-bet/shove", SB-limp / ICM / model notes) and from the Nash chart (push / call at 1–20bb, edge hands listed); confirm before replacing a painted range. Spec docs/specs/B-81.md | PR feat/b81-range-import |
| B-66 | Beginner mode: 27-term Vietnamese glossary (poker-checked, tied to the scoring constants by tests), click/tap/keyboard <Term> popovers, one short intro per tab, header "?" → "Thuật ngữ" dialog with search; default ON on a fresh device, OFF for existing users; prefs per device + account (Supabase user metadata, validated, no schema change); drill timebank pauses while the glossary is open. Spec docs/specs/B-66.md | PR feat/b66-beginner |
| B-58 + B-60 + B-61 + B-65a | "Bàn của tôi" drill on the settings table (rotating button, plan preview), satellite scenarios incl. safe-vs-medium fold-AA spots and "% một ghế", PKO defaults (bountyMean, ratio warnings, PKO off for uniform stacks), call verdict copy | feat/B-58-my-table |
| B-66a | Perf: @supabase/supabase-js is a lazy chunk (getSupabase accessor; loaded at startup only for a stored session / auth callback URL, else on sign-in or data use); production-env index.js 123.1 → 64.8 KB gz (spec docs/specs/B-66a.md) | feat/b66a-lazy-supabase |
| B-66b | Bench: dummy-Supabase-env build records bundle.index.js.prod.* and bundle.supabaseClient.js.prod.* with budgets | feat/b66a-lazy-supabase |
| B-84 | Dropped the unused cash `drill_results` table and `drill_stats` view from `supabase/schema.sql` (idempotent `drop … if exists`; fresh encrypted DB backup taken first; migration dry-run on production in a rolled-back transaction) | chore/b84-drop-drill-results |
| B-82 | Ranges keeps the painted range across tab switches (`rangesWork` module store) | PR #36 |
| B-86 | Equity keeps its inputs and result across tab switches (`equityWork` module store) | PR #37 |
| B-59 | Drill realism: `mid` stage (ICM, "gần chipEV"), realistic `field` table stacks (drillField.ts, no 20bb cap off the drilled confrontation), levels mid → bubble → ITM / FT bubble → FT (+ PKO / satellite), `drill_decisions_stage_check` with 'mid' (package DRILL-1 Part 1) | PR #42 |
| B-22 | Drill speed: ICM payoff pool in nested helper workers (icmPool.ts / icmWorker.ts, bit-identical), sub-game solves for the drilled nodes (drillSolvePlan), FIFO solve queue, hand buffer (3 / 6 hands, up to 2 jobs), second solver for satellite runs; 1 s-cadence budgets (package DRILL-1 Part 2) | PR #42 |
| B-83 | Satellite drill at fast answers: the hand buffer starts the next solve at once when a job gives fewer hands than expected (needsPrefetch, DEEP_BUFFER_HANDS, dualSolver) | PR #42 |
| B-24 (retention) | `drill_decisions` retention: keep the newest 5,000 decisions per user (`drill_decisions_trim` trigger, security invoker, `search_path = ''`, EXECUTE revoked; `DRILL_DB_KEEP`). Compact `spot` dropped (PM decision). modulepreload part stays open (DRILL-2) | PR #42 |
| B-32 (policy) | Drill level policy object (`LEVEL_POLICY`, `levelSpotConfig`, `policyAllows`): levels choose stage / stacks / model / PKO; stale queued spots dropped after a level change. Aggregates / replay queue / debounced writes stay open (DRILL-2) | PR #42 |
| B-25 | Worker cooperative cancel instead of terminating the worker (keeps caches on Huỷ / Chia lại), two-tier solve cache (solveCache.ts) instead of the caller `cache` flag, one solve path; debounced drill writes (B-32 part), helper cap by deviceMemory (package DRILL-2) | PR #47 |
| B-87…B-90 | DRILL-3 realism II: open / call hands balanced, players left drawn per stage (3-handed and up final tables), final-table stacks sum to the chips in play, split tables on the final-table bubble, Cấp 1 at 8–13bb with real folds | branch claude/project-thread-88name |
| B-45b + B-41 | Preflop drill 15–60bb: levels 1–4, RNG with several actions, timebank, history (`preflop_decisions`), session report, "Drill lại", "Xem trong Study"; practice toggles kept per device in both drills | branch claude/project-thread-uoa73g |
| B-46 | Preflop: SB limp-or-raise tree honouring `open.sb` (docs/PREFLOP.md §10): solver, ICM, shipped grid format 4, Study, drill, range import, hand-history grading | branch claude/project-thread-54tsqe |
- Note (FIX-2): qa/scripts/b2-verify.cjs fails at `fill("NaN")` on a number input in the ICM tab (Playwright refuses it) on main too — fix the script. → in FIX-2 (QA-1; cause: `.panel.first()` no longer holds the "(N entry" text).
