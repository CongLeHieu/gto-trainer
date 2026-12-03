# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### Package T-A: T-2 difficulty levels 1–2 + adaptive promotion, and T-4 session report v1 with "drill these again"
Branch `feat/T-trainer-phase2`. Builds on the B-6 drill (`src/lib/drill.ts`, `src/components/DrillTab.tsx`). Do not re-implement generation, solving, scoring, history or persistence. Only add a level layer in front of dealing, and a report and replay layer behind the records.
Split decision: T-5 (RNG) and T-3 (timebank) are the next package (T-B, spec below). They become levels 3–4 of the same ladder, and the report shows their fields once they exist. All four together would be about 1,100 changed lines, roughly twice one developer cycle.

#### User stories
- As a learner I pick a difficulty (Cấp 1 Cơ bản / Cấp 2 Trung bình) or keep my own settings (Tự chọn). With "Tự động" on, the trainer promotes or demotes me based on my recent answers, so it gets harder as I improve.
- After practising I open a session report: accuracy, EV lost, breakdowns, and my 10 worst mistakes. One click re-drills exactly those spots.

#### Difficulty ladder (this package: levels 1–2)
Levels change only **which hands are dealt and which node types are drilled**. Stage, table, stacks, EV model and PKO stay as the user configures them. The UI says so; we do not claim more than that.

| Level | Node types | Hands dealt | Other |
|---|---|---|---|
| Tự chọn (`null`) | config checkboxes | config slider "Tay khó" (B-6 behaviour, unchanged) | no adaptation |
| Cấp 1 — Cơ bản | open shove only (overrides the checkboxes; the raw config must still have a node type, QA T-A R-1) | only **clear** classes: not in `hardClasses(r)`, solver freq ≤ 0.02 or ≥ 0.98, and \|EV diff\| ≥ `CLEAR_BB = 1` (QA T-A P-3). The answer is drawn first, shove / fold 50/50 (the other side when one is empty, QA T-A P-2), then a class of that side, combo-weighted. If no class is clear: the non-hard classes, same 50/50 split; a spot whose classes are all hard is not dealt at Cấp 1 | — |
| Cấp 2 — Trung bình | config checkboxes (open and/or call) | `dealHand(r, 0.8)`: 80% boundary/near-EV-tie hands | — |

Default for a user with no stored state: **Cấp 1, Tự động on**. A stored state is restored.

**Adaptive rule** (pure, `src/lib/drillLevel.ts`). These thresholds are heuristics; they will be tuned with player data later, and the code comment must say so.
- Window: the last `LEVEL_WINDOW = 30` decisions answered **at the current level**. Excluded: replays (see below), and decisions made under Tự chọn. Each entry records whether the hand was hard-dealt (`h`).
- After each counted answer (`levelGate`):
  - **Cấp 1** (never demotes): promote if n ≥ `PROMOTE_MIN_N = 30` and Best/Correct % ≥ `PROMOTE_GOOD = 85` and accuracy ≥ `PROMOTE_ACC = 90`.
  - **Cấp 2+** (QA T-A P-1: the EV-weighted accuracy is driven by the ~20% random big-stake deals and barely measures the hard hands): only the **hard-dealt** decisions of the window count, and only Best/Correct %. **Demote first:** hard n ≥ `DEMOTE_MIN_N = 20` (was 15, QA T-A P-8) and Best/Correct < `DEMOTE_GOOD = 50`%. **Then promote** (T-B's Cấp 3): hard n ≥ `PROMOTE_HARD_MIN_N = 20` and Best/Correct ≥ `PROMOTE_HARD_GOOD = 75`%. Never below 1, never above `MAX_LEVEL` (2 in this package, 4 after T-B).
  - Metrics come from `drillStats` over the window (same definitions as the session panel). Bb/100 is not used: it depends on stack depth and on how hard the hands are.
- On a level change the window is cleared. This is the hysteresis: a fresh window (20 hard or 30 decisions) is needed before the next change.
- With "Tự động" off, the window still updates so the progress line keeps working, but the level never changes. A manual level change also clears the window.
- At the max level, promotion is a no-op. The UI says the top level available now has been reached.
- The difficulty select and the Tự động checkbox are not part of `DrillConfig`: changing them never sets the "Cấu hình … đã đổi — bấm Áp dụng" state and needs no re-solve.
- Level changes apply to the **next hand shown**. Dealing moves from `prepare()` to the moment a hand is shown: `Prepared` keeps the report, and the hand is dealt in `land`/`next`. This is a cheap 169-class pass and must keep `app.drill.next` ≤ 500 ms. Hands already solved keep their node type. So after a demotion to Cấp 1, up to 3 queued or pre-solved call spots can still appear. This is accepted and documented in a code comment.
- Persistence: `localStorage` key `gto.drillLevel:<uid>` (or `:anon` when signed out). Value `{ v: 1, level: 1|2|null, auto: boolean, window: {g: grade, l: lossBb, s: stakeBb, h?: hard}[] }` (entries stored before the T-A fix have no `h` and count as not hard). It is validated on read by `parseLevelState`. Anything malformed, unknown versions, levels > MAX_LEVEL, and non-finite or negative numbers fall back to the default. The window is trimmed to its last 30 entries. No Supabase sync in v1 (B-26).

#### Session report v1 + "Drill lại"
- **Opened from:**
  - the session panel: button "Báo cáo phiên", enabled once the session has ≥ 1 decision;
  - every row of the history group "Phiên gần đây": button "Báo cáo".
- **Data:**
  - current session: the in-memory records;
  - past session, signed out: the local records with that `session_id`;
  - past session, signed in: new `loadDrillSession(sessionId)` in `src/lib/db.ts`. It selects `id,session_id,stage,node,hand,action,grade,ev_loss_bb,stake_bb,ev_loss_icm,spot,created_at`, `.eq('session_id', id)`, ascending, limit 1000. Every row goes through `readRecord` (the jsonb is untrusted). Existing RLS covers this; no schema change.
- **Content** (pure `sessionReport(records, worstN = 10)` in `src/lib/drillReport.ts`):
  - header: start date and time, number of decisions, duration (first → last `created_at`, in minutes);
  - the `StatsLine` (accuracy, EV lost, bb/100, ICM % pool, Best/Correct %, hard hands, grade counts);
  - breakdown tables **by stage, by node type, by position** (`positionLabels(spot.n)[spot.hero]`), and **by effective stack** (`effectiveStack(spot.stacks, {action: node, hero, opener})`, buckets `≤ 7bb`, `7–10bb`, `10–15bb`, `15–20bb`; boundaries are upper-inclusive, so 7 → ≤ 7, 7.5 → 7–10, 10 → 7–10). Columns: Nhóm, Số tay, Accuracy, Best/Correct, EV mất (bb). Empty groups are hidden. Records with an invalid `spot` count in the totals and appear under "Không rõ" in the position and stack tables;
  - decisions per level (Cấp 1 / Cấp 2 / Tự chọn; old records without `spot.level` → "Không rõ");
  - **worst N mistakes**:
    - only grades inaccuracy / mistake / blunder;
    - sorted by `ev_loss_bb` desc, then `created_at` asc;
    - deduped by (hand, node, hero, opener, stacks, bounties), keeping the worst;
    - capped at 10;
    - columns: #, Tay, Vị trí, Tình huống, Stack hiệu dụng, Giai đoạn, Bạn chọn → Nên chọn, Bậc (grade badge), EV mất. ICM rows also show % pool.
- **"Drill lại {k} lỗi này"** (k = number of worst mistakes that rebuild):
  - Pure `replaySpot(base, record)` returns `{ spot: DrillSpot, cls }`, or null when the summary is invalid: n ∉ 2..9, stacks length ≠ n or values outside MIN_BB..MAX_BB, hero/opener out of range or opener > hero, bounties length ≠ n, unknown hand label, or mode ∉ {chipEV, icm}.
  - Rebuild: `withFieldSize(base, spot.fieldSize)`, then `drillSettings` with stage = record.stage, tableSize = the smallest `TABLE_SIZES` entry ≥ n, playersLeft = spot.playersLeft, and the recorded stacks and bounties (PKO iff bounties). Then `gameFromSettings` with the recorded mode. The game's `ante` is set to the recorded ante. Candidates = `[{ action: record.node, hero, opener }]`.
  - The class is the recorded hand. A new random combo of it is dealt, and `hard` is copied from the record.
  - Short-handed spots (e.g. a 4-left SNG bubble) must rebuild with n seats.
  - The DrillTab run gets a **replay queue**. Items are grouped by game (`replayGroups`, gameKey); each group is solved with the existing worker `drill` request (`count` = items, `cache: false`), one group ahead while answering, like `prefetch`.
  - If the worker returns no report (the node is now rare or forced under the current settings), the item is skipped and counted.
  - Replay decisions are graded and saved like any other, with `spot.replay = true`. They are excluded from the adaptive window.
  - When the queue ends, the normal drill continues with the active config, and the session panel shows a one-line result.
  - Starting a replay aborts the current run's pending requests (same `newGen()` path as Chia lại).
- **Honest note** under the button: stacks, seats, bounty counts, ante and hand are rebuilt exactly; payouts and the bounty structure (share, progressive) come from the **current** tournament settings plus the recorded field size, so EVs can differ from the original if the settings changed (QA T-A P-4: the fingerprint `tourney` flags it). Old records keep their original grade; the replay is graded fresh.

#### Records (no schema change)
New optional keys in `DrillSpotSummary` (stored in the existing `spot` jsonb; the 4000-byte check is unaffected):
- `level?: 1 | 2 | null` — `null` means Tự chọn; absent means a record from before T-2 (shown as "Không rõ");
- `replay?: true`;
- `tourney?: string` — fingerprint of the tournament structure the spot was played with (`tourneyPrint`: event type, paid places, payout-table hash, bounty share / progressive; QA T-A P-4). A replay warns when the current settings give a different one.

`drillRecord` takes them via an options object. `readRecord` keeps accepting old records. `DrillHistoryRow` and `loadDrillDecisions` stay as they are (the history summary does not need `spot`).
**Supabase:** no DDL in this package. If the developer finds a column is truly needed, it must use `add column if not exists`, a constraint inside the existing idempotent `do $$` loop, and no new grants beyond the current `select, insert, delete` to `authenticated` (anon revoked). It must be verified with `qa/scripts/schema-rls-check.sh`.

#### UI copy (Vietnamese, exact)
- **Config.** A `<select aria-label="Độ khó">` labelled "Độ khó", placed in the always-visible row next to the start button (not inside the collapsed config `<details>`). Options:
  - "Cấp 1 — Cơ bản (chỉ open shove, tay rõ ràng)"
  - "Cấp 2 — Trung bình (tay sát ngưỡng, cả call)" — with only one node type enabled: "(tay sát ngưỡng, chỉ open shove)" / "(tay sát ngưỡng, chỉ call vs shove)" (QA T-A P-6)
  - "Tự chọn (theo cấu hình)"

  Checkbox "Tự động lên/xuống cấp" (disabled under Tự chọn). Under a level, the "Tay khó" slider and the node checkboxes are disabled, with the note "Do cấp độ quyết định: {mô tả}. Giai đoạn, stack, mô hình EV và PKO vẫn theo cấu hình."
- **Progress line** (session panel, shown when a level is set):
  - Cấp 1: "Cấp 1 · {n}/30 quyết định · Best/Correct {x}% · Accuracy {y} — lên cấp khi ≥ 85% và Accuracy ≥ 90 sau 30 quyết định. (Ngưỡng tạm tính, sẽ chỉnh theo dữ liệu.)"
  - Cấp 2: "Cấp 2 · {n}/30 quyết định · tay khó {h}: Best/Correct {x}% — xuống cấp nếu Best/Correct trên tay khó < 50% sau 20 tay khó. (Ngưỡng tạm tính, sẽ chỉnh theo dữ liệu.)"
  - At max level: "Cấp {L} là cấp cao nhất hiện có (cấp 3–4 với RNG và timebank sẽ có sau)."
- **Level-change banner** (`role="status"`, until the next answer):
  - up: "Lên Cấp 2 — Trung bình: tay sát ngưỡng hơn và có cả call vs shove." (without call enabled: "Lên Cấp 2 — Trung bình: tay sát ngưỡng hơn."; built from the target level, QA T-A R-7)
  - down: "Xuống Cấp 1 — Cơ bản: luyện lại các tay rõ ràng trước đã."
- **Report:**
  - title "Báo cáo phiên — {ngày giờ} · {n} quyết định · {m} phút" ("< 1 phút" under a minute);
  - section headings "Theo giai đoạn", "Theo loại tình huống", "Theo vị trí", "Theo stack hiệu dụng", "Theo cấp độ", "{N} lỗi nặng nhất";
  - no mistakes: "Không có lỗi nào từ Inaccuracy trở lên trong phiên này.";
  - buttons "Drill lại {k} lỗi này" and "Đóng báo cáo";
  - note: "Dựng lại đúng stack, vị trí, số bounty và tay; payout và cấu trúc bounty (tỉ lệ, progressive) theo thiết lập giải hiện tại, nên EV có thể khác lúc chơi.";
  - skipped: "Bỏ qua {s} tình huống: với thiết lập hiện tại không còn là quyết định thật.";
  - loading "Đang tải phiên…"; error "Không tải được phiên: {lỗi}".
- **Replay banner** on the spot: "Drill lại lỗi {i}/{k}" (i counts answered items, k excludes skipped ones). At the end, in the session panel: "Drill lại xong: {g}/{k} Best/Correct." A run stopped by Chia lại / Áp dụng / another "Drill lại" shows "Drill lại dừng: {g}/{n} Best/Correct. Còn {r} lỗi chưa drill lại."; Huỷ or a failed solve keeps the run and "Thử lại" resumes it (QA T-A R-2). Items of one game are solved in one `drill` request (QA T-A perf F-3).

#### Acceptance criteria
1. With no stored state, the first spot is an open shove at Cấp 1, and over 200 seeded Cấp 1 deals no class from `hardClasses(r)` is dealt (unit test).
2. Cấp 2 deals a hard class with frequency 0.8 ± 0.05 over 2,000 seeded deals (unit test), and offers call spots when enabled.
3. `adaptStep`:
   - 30 answers at 90% Best/Correct and accuracy ≥ 90 promote 1 → 2 on the 30th answer, not the 29th;
   - at Cấp 2, 20 hard-dealt answers at 45% Best/Correct demote 2 → 1, but 19 do not (was 15 / 14 on every answer before the QA T-A fix, P-1 / P-8);
   - Cấp 1 never demotes; the max level never promotes;
   - auto off never changes the level;
   - replay and Tự chọn answers are ignored;
   - the window is cleared after a change.
4. The level and window survive a reload (localStorage) and are separate for signed-out and each signed-in user. Malformed storage falls back to the default without throwing.
5. The report of the current session matches `drillStats(session)` in totals. Breakdown group counts sum to n. Worst-mistake order, cap and dedupe hold.
6. "Drill lại" re-deals the same hand class at the same node, stacks, bounties and ante. It saves the records with `spot.replay = true`, then returns to normal drilling. A record that does not rebuild is skipped with the note, and nothing crashes.
7. The report of a past session opens from history, both signed out (local) and signed in (DB rows via `loadDrillSession`).
8. Old records (B-6, no `level` / `replay`) still load and show under "Không rõ".
9. Keyboard shortcuts (S/C/F/Space) work unchanged. Opening the report does not steal them, except while focus is in a report control (CONTROL guard as today).
10. No console errors. The mobile layout (390 px) does not overflow horizontally: report tables sit in `.scroll-x`.

#### Tests
- `tests/t2-levels.test.ts`:
  - `levelConfig` (Tự chọn = identity; Cấp 1 nodes `['open']`);
  - `clearClasses` ∩ `hardClasses` = ∅;
  - `dealForLevel` seeded distributions;
  - `adaptStep` (every case in AC 3);
  - `parseLevelState` (garbage, version, level 3, NaN, window trim).
- `tests/t4-report.test.ts`:
  - `sessionReport` totals, groups, depth-bucket boundaries, per-level groups with unknowns, worst N (order, cap, dedupe, grade filter);
  - `replaySpot` round trip: `generateSpot` → `drillRecord` → `replaySpot` gives equal stacks, bounties, ante, mode, node and class; also 8-max chipEV, 9-max ICM PKO bubble and a short-handed 4-left SNG;
  - invalid summaries → null;
  - a changed field size in the current settings is overridden by the recorded one.
- Regressions: `drillStats` and `historySummary` unchanged; `readRecord` accepts records with and without `level` / `replay`.
- **Smoke** (`qa/scripts/smoke.cjs`, kept in sync):
  - "Độ khó" shows Cấp 1 with Tự động checked;
  - the first prompt is "Shove hay fold?";
  - after an answer, the session panel shows "Cấp 1 · 1/30";
  - "Báo cáo phiên" opens a report with "Theo vị trí" and either "lỗi nặng nhất" or the no-mistakes line;
  - "Đóng báo cáo" closes it.
  - The existing steps (S/C key via the primary button label, final-table ICM via Áp dụng & chia lại) do not need a call spot and keep their expectations.
- **Browser check (tester):**
  - force a mistake (shove 72o at Cấp 1, or fold AA) → it appears in the report's worst list → "Drill lại 1 lỗi này" re-deals 72o at the same seat and stacks → the banner reads "Drill lại lỗi 1/1";
  - reload → the level persists.

#### Perf constraints (bench/budgets.json: do not raise existing budgets)
- `bundle.DrillTab.js` stays ≤ 32.8 KB raw / 12.6 KB gz (measured now: 26.9 / 10.7).
- The report UI, `drillReport.ts` and `replaySpot` live in a **lazy chunk** (`SessionReport.tsx` via `lazyRetry`). The perf engineer adds `bundle.SessionReport.js.{raw,gzip}` at 1.15× of measured.
- `drillLevel.ts` (small) may stay in the DrillTab chunk.
- New budgets:
  - `drill.report.1000` (`sessionReport` over 1,000 records) ≤ 10 ms;
  - `app.drill.report.open` (click → report rendered, chunk not cached) ≤ 300 ms.
- `app.drill.next` / `app.drill.next.icm` stay ≤ 500 ms with dealing moved to show time.
- A replay uses the existing `drill.spot.*` budgets: one solve per replay item, prefetched one ahead.

#### Out of scope (this package)
- RNG mode and timebank (levels 3–4): package T-B below.
- Leak profile, spaced repetition, daily plan (T-8).
- Report filters, export and share (B-27).
- Syncing the level state to Supabase (B-26).
- Level-specific stage or ICM gating: TRAINER.md lists ICM stages under "Intermediate". We leave stage to the config and document that.
- Multi-hand replay of whole sessions.

### Queued after T-A: package T-B (T-5 RNG mode + T-3 speed / timebank, completing levels 3–4)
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
| T-2 | Trainer: difficulty levels 1–2 (clear hands → boundary hands), adaptive promotion/demotion over a rolling 30-decision window — **in Next (package T-A)** | feature | user + docs/TRAINER.md | high | 2 |
| T-4 | Trainer: session report v1 (accuracy, EV lost, breakdowns by stage/node/position/stack/level, worst 10 mistakes, "Drill lại" replay; past sessions from history) — **in Next (package T-A)** | feature | user + docs/TRAINER.md | high | 2 |
| T-5 | Trainer: RNG mode for mixed strategies (roll 0–99, mixed = 10–90% and < 0.3bb gap); becomes level 3 — **queued (package T-B, spec in Next)** | feature | user + docs/TRAINER.md | med | 2 |
| T-3 | Trainer: speed mode with timebank (timeout = worse-EV action, at least Inaccuracy); becomes level 4 — **queued (package T-B, spec in Next)** | feature | user + docs/TRAINER.md | med | 2 |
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
| B-6 + T-1 | Tournament drills (shove/call/fold by stage, EV-loss grades, history) | PR (feat/B-6-tournament-drills) |
