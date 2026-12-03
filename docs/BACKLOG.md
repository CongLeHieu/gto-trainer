# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### Package T-B (T-5 RNG mode + T-3 speed / timebank, completing levels 3–4)
This is spec'd now so that T-A's records and report are forward compatible. Re-check sizing before starting.
- **Levels:**
  - Cấp 3 — Nâng cao = Cấp 2 + RNG mode + `hardShare` 0.9;
  - Cấp 4 — Chuyên gia = Cấp 3 + timebank 8 s.
  - `MAX_LEVEL` = 4, `parseLevelState` accepts 3–4, and the adaptive thresholds are unchanged.
  - Under Tự chọn, RNG and timebank are independent toggles: "Chế độ RNG (tay hỗn hợp chơi theo tần suất)" and "Chế độ tốc độ" with a 5 / 8 / 10 / 15 s select, default 8.
- **RNG (T-5):**
  - A roll 0–99 (uniform, drawn when the hand is shown) is displayed for **every** hand ("RNG: 37"), so its presence does not reveal which hands are mixed.
  - A hand is **mixed** iff 0.10 ≤ solver `freq[cls]` ≤ 0.90 **and** |`heroDiffBb`| < 0.30bb (`GRADE_LIMITS.inaccuracy`). This guards against non-converged frequencies on hands that have a real EV gap.
  - Threshold T = round(100·freq). The indicated action is shove/call iff roll < T.
  - **Mixed hand grading:**
    - following the roll → Best;
    - against the roll → the EV grade, but at least Inaccuracy, with the feedback "Sai tần suất: RNG {roll} → nên {action} (solver {action} {T}%)".
    - `ev_loss_bb` stays the true EV loss (tiny), so EV accuracy is unaffected.
    - "Đúng tần suất x/y tay hỗn hợp" is a separate stat.
  - **Pure hands:** graded exactly as today, with the line "Tay thuần — RNG không đổi hành động".
  - In RNG mode, 25% of deals come from mixed classes when the node has any; otherwise level dealing as usual.
  - Record: `spot.rng = { roll, t, mixed, followed }`.
  - Honest note (shown with the toggle): "Push/fold Nash gần như thuần: mỗi node chỉ vài tay sát ngưỡng là hỗn hợp, EV hai hành động ở đó chênh < 0.05bb, và tần suất solver có sai số hội tụ. RNG ở đây để luyện kỷ luật tần suất, không phải để kiếm thêm EV." The B-6 poker-critic found all 33 mixed classes in 8,000 decisions had |diff| < 0.05bb.
- **Timebank (T-3):**
  - The countdown starts when the hero cards render, not while solving. It pauses while `document.hidden` or the settings dialog is open.
  - The bar has `role="timer"` and no per-second aria-live.
  - **Timeout:**
    - the recorded action is the **worse-EV action** (on an exact EV tie: fold);
    - loss = its EV loss;
    - grade = `gradeOf(loss)` but **at least Inaccuracy**, so a timeout is never Best or Correct;
    - `spot.timeout = true`;
    - the `action` column holds that action (shove / call / fold), so no schema change is needed.
  - Feedback: "Hết giờ — tính như hành động tệ nhất ({action})."
  - Race: an answer and the timeout in the same tick → whichever is recorded first wins. The store's `answer` guard already blocks the second.
  - `spot.ms` (decision time, integer ms, capped at 600,000) is recorded for every answer. The report then adds "Thời gian TB" and "Hết giờ: n".
  - Timeouts count in the adaptive window.
- **Persistence:** still none beyond the jsonb keys.
- **Perf:** the timer must re-render only the timer bar (its own store, like `Progress`). `app.drill.next` stays ≤ 500 ms.

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| T-5 | Trainer: RNG mode for mixed strategies (roll 0–99, mixed = 10–90% and < 0.3bb gap); becomes level 3 — **in Next (package T-B)** | feature | user + docs/TRAINER.md | med | 2 |
| T-3 | Trainer: speed mode with timebank (timeout = worse-EV action, at least Inaccuracy); becomes level 4 — **in Next (package T-B)** | feature | user + docs/TRAINER.md | med | 2 |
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
| T-2 + T-4 | Difficulty levels 1–2 with adaptive gates, session report + "Drill lại" (package T-A; spec in git history) | feat/T-trainer-phase2 |
