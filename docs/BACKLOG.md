# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### Package FIX-2 (fix/backlog-bugs-2): last bug / polish package + B-67 cash removal

**Why now.** FIX-1 (PR #31) and "Bàn của tôi" (PR #32) shipped. FIX-2 takes every remaining bug / polish item that
shared files with B-58, plus the user's B-67 decision: **delete the cash content entirely**. After FIX-2 and FIX-3 no
open bug / polish / chore item remains, except the ones folded into feature packages (B-22, B-24, B-25, B-32, B-72).

**User story.** As a tournament player, I only see tournament content (no "cash, cũ" mode, no 6-max 100bb presets),
and the remaining rough edges (stale payout tables, misleading Study titles, satellite spots where nothing is at stake,
ICM rows that contradict each other, a "heavy mistake" that lost 0.00bb) are gone.

**Split.** B-71 (copy pass, "Solve" → Vietnamese, one term per concept, ≈ 80 selector hits in 15 QA scripts + bench)
does **not** fit: FIX-2 is already ≈ 1,000 authored lines plus ≈ 690 deleted lines (table at the end). B-71 becomes
**FIX-3**, right after FIX-2 (outline at the end of this section).

**Scope (each item below has approach, files, AC and tests).**

| Item | One-line approach |
|---|---|
| B-67 | Delete the RFI drill, the cash presets, `lib/presets.ts`, the RFI-only helpers and the cash copy; keep DB rows |
| B-16 | Clearing a non-empty payout paste box is an error that blocks Save |
| B-17 | Payout preview shows `<0.01%` for a positive share below 0.005% |
| B-20 | One `allSeated(s)` rule; Study / ICM / drawer say "ICM không áp dụng" for a satellite where everyone left has a seat |
| B-23 | Verified against B-60: the random satellite bubble is fine; block the remaining degenerate cases (ITM / FT stages, table mode) |
| B-21 | Study title shows the effective stack (hero stack in brackets) with per-seat stacks |
| B-69 | "Theo thiết lập" label says why the hero moved ("BB không open-shove") |
| B-64 | ICM tab: merged field groups are one row "(gộp, xấp xỉ)"; displayed $EV non-decreasing in stack |
| B-65(b) | RNG rule before the answer is worded conditionally (does not claim the hand is mixed) |
| B-65(c) + T-5 | A timeout with loss ≤ EV_TIE_BB is not a "lỗi nặng nhất"; tb-tester asserts on the record, not on luck |
| B-74(b) | Placeholder grids on Push/Fold multi + HU, empty-history CTA, locked-toggle explanation |
| B-10 | `tsconfig.tests.json` + `typecheck:tests` in CI; fix the 54 current errors |
| QA-1 | `b2-verify.cjs` reads the field size robustly (no `fill("NaN")`) |
| QA-2 | `b2-tester.cjs` blocks only the worker's ICM chunk |
| B-58 perf F-3 | Lazy `lib/drillTable` import in DrillRun |

**Deferred polish: what is in and what is not.**
- **In:** B-58 perf F-3 (≈ 10 lines); P3-1b tester T-5 (with B-65(c)).
- **Perf engineer in the FIX-2 QA perf round, bench only, no developer lines:**
  - B-58 perf F-7: `app.drill.satellite.next`, budget 500 ms.
  - B-58 perf F-8 / P3-1b perf F-6: record the load average with each run; add an allocation-heavy second control; app
    `RUNS` 3 → 5.
- **Out, moved:**
  - B-58 reviewer R-5 (rotation cache loss on abort) → B-25. Cooperative cancel is the same worker code.
  - UX-1 "long first summary" → B-66.
  - UX-1 "`--good` = `--accent`" → B-73.
  - FIX-1 R-4 (live region mounted already filled) → B-72 (needs a screen-reader check).
  - UX-1 "RFI Raise colour": closed by B-67.
- **Not changed:** FIX-1 T-5 (`[0.995, 0.999)` exports as `:1.00`). It predates FIX-1, and the FIX-1 spec kept it
  on purpose.

#### B-67: delete the cash content

**Decision (user, 2026-12-11).**
- Delete; no "Chế độ cũ" disclosure.
- No schema change: `drill_results` and the `drill_stats` view stay in `supabase/schema.sql`, untouched (not even
  comments) with their rows. The app only stops reading and writing them.

**Approach.**
- The Trainer tab is the tournament drill only.
- Ranges is a range editor with no presets.
- Remove the dead code in `lib/` and the tests and QA steps that exist only for it.

**Files.**
- **Source:**
  - `src/components/TrainerTab.tsx`: reduced to the lazy `DrillTab` wrapper, no mode group, no `moduleStore`. Inlining
    it into `App.tsx` is also fine.
  - `src/components/RangesTab.tsx`.
  - `src/lib/presets.ts`: **deleted**.
  - `src/lib/trainer.ts`: keep `isNearBoundary`, `Dealt`, `dealWeighted`; delete `boundaryClasses`, `HARD_SHARE`,
    `dealCards`, `Verdict`, `Grade`, `grade`.
  - `src/lib/db.ts`: delete `DrillResult`, `saveDrill`, `drillStats`.
  - `src/components/SolverTab.tsx`: HU copy.
- **Docs:** `README.md` (Trainer row, the "Range preset RFI" note, the `presets.ts` layout line) and
  `docs/DESIGN-TOKENS.md` (`--act-raise` row: "Ranges tab (RangeGrid default)").

**Acceptance criteria.**
1. **Trainer.**
   - The Trainer tab renders the drill directly.
   - No button "Preflop RFI (cash, cũ)" or "Drill giải đấu (push/fold)", and no `[aria-label="Chế độ luyện tập"]` group.
   - The `R` key does nothing on any tab (the drill uses S / C / F).
   - The drill keeps everything else: h2 "Drill giải đấu…", Cấp 1 default, Bắt đầu drill.
2. **Ranges.**
   - No "{pos} RFI" buttons.
   - The editor starts with an empty range (`0.0% combos`).
   - Brush, paint, Import / Export / Clear and saved ranges are unchanged.
   - The footnote drops the 6-max 100bb / open-size text. It reads `{x}% combos · kéo chuột để tô với tần suất brush.`
     plus a muted hint: `Range giải đấu có sẵn: Study → Preflop 15–60bb và Push/Fold → Nash chart.`
   - A one-click import of those ranges is B-81, not here.
3. **HU push/fold copy.**
   - The SolverTab HU paragraph no longer contains "không có ante".
   - New text: `Heads-up cuối giải, chỉ có blind (SB all-in hoặc fold, BB call hoặc fold) — mô hình tham khảo; bàn có
     ante, ICM hoặc PKO: dùng "Nhiều người (theo thiết lập giải)".` The rest of the paragraph (matrix, iterations,
     ≤ 20bb warning) is unchanged.
   - The "Heads-up (HU)" button label is unchanged (QA selectors).
4. **No cash copy left.** On every tab at default settings, with the drawer closed, `document.body.innerText` matches
   none of `/(?<!min-)cash/i`, `/100bb/`, `/6-max 100/`, `/không có ante/`.
5. **Dead code.**
   - `grep -rn "presets'" src tests` is empty.
   - `saveDrill`, `drillStats()` (the db one), `dealCards`, `grade(` and `RFI_RANGES` appear nowhere in `src/` or
     `tests/`.
   - `npx tsc -p .` passes.
6. **DB.** `git diff origin/main -- supabase/` is empty. Existing `drill_results` rows are neither read nor written
   (no `from('drill_results')` / `from('drill_stats')` in `src/`).
7. **Bundles.** `bundle.index.js` drops by ≥ 6.5 KB raw / ≥ 2.3 KB gz against main (189.09 / 63.81 KB measured
   2026-12-11). See Budgets.

**Tests (deliberate removals; list each in the QA report).**

| File | Removed | Kept / rewritten |
|---|---|---|
| `tests/round1-fixes.test.ts` | "P-9 CO preset Q7s", "P-8 preset sizes", "preset ranges widen with position", the `grade` / `dealCards` / `boundaryClasses` cases of "P-10" and the `OPEN_SIZE` / `boundaryClasses` memo cases of "simplify" | `isNearBoundary` cases on an inline test range (`parseRange` of a literal string in the test) |
| `tests/verify-round1.test.ts` | the `grade` / `dealCards` / `boundaryClasses` cases of "trainer grading and dealing edges" | the `isNearBoundary` grid-corner cases |
| `tests/core.test.ts` | "preset sizes look sane" | — |
| `tests/edge.test.ts` | "presets text parses", preset round-trip | Round trip of the 5 former preset strings, moved to `tests/fixtures/rangeStrings.ts` as parser fixtures (comment: "former cash presets, parser fixtures only; not shown in the app") |
| `tests/tb-edge.test.ts` | nothing (imports `dealWeighted`, kept) | — |

**QA scripts (deliberate removals / rewrites; list each in the QA report).**

| Script | Change |
|---|---|
| `qa/scripts/smoke.cjs` | **Remove:** the whole "Trainer: preflop RFI (old mode)" section (~70 lines, ~25 recs); the RFI button click at the end of the drill section; "drill: old RFI mode still offered"; the two Ranges preset recs and the `UTG RFI` click. **Add:** see "Smoke expectations" |
| `qa/scripts/b1-tester.cjs` | The T-6 "shortcuts blocked while the drawer is open" check used the RFI "Phiên này" counter. Rewrite it on the drill: Bắt đầu drill → `.dr-spot` → open the drawer → `S` / `F` give no `.dr-feedback` → close → `F` answers |
| `qa/scripts/b1-verify.cjs` | Same T-6 rewrite |
| `qa/scripts/b1-verify-probe.cjs` | **Delete** (one-off B-1 probe; its paste-box step is covered by fix2-tester B-16) |
| `qa/scripts/fixer-round1-ui.cjs` | **Delete** (round-1 RFI key checks only) |
| `qa/scripts/b3-tester.cjs` | Remove "trainer counter untouched by R on push/fold tab" and the regression pass's `Raise (R)` / `BTN RFI` clicks (Ranges check = 169 cells only) |
| `qa/scripts/b6-tester.cjs` | Remove the "Old RFI drill" block (RFI keys, "S does nothing in RFI", switching back to the drill) |
| `qa/scripts/ux1-tester-explore.cjs` | Remove the two RFI blocks (RFI grid colour, RFI Raise colour / `(R)` hint). The Ranges colour check paints one cell first (the editor starts empty) |
| `qa/scripts/pc-presets.ts` | **Delete** |
| `qa/scripts/pc-misc.ts` | Remove the presets part; keep the matrix flip part |

#### B-16: clearing the payout paste box

**Approach.**
- `applyPaste('')` after the box held text sets `pasteMsg = { ok: false, text: 'Dán bảng trả thưởng hoặc chọn preset' }`.
  It is listed in the errors, so Save is disabled.
- An empty box that was never filled (the custom table started from a long current table) shows a muted hint, not an
  error.

**Files.** `src/components/TournamentSettingsDrawer.tsx`.

**Acceptance criteria.**
1. Trả thưởng = custom → paste `1. 70%\n2. 30%` → clear the box. `.settings-errors` lists "Dán bảng trả thưởng hoặc
   chọn preset", Lưu is disabled, and the preview still shows the last valid table.
2. Paste a valid table again → the error goes and Lưu is enabled. Choosing a preset also clears the error.
3. Custom started from a > 1,000-row table (box empty, never edited) → no error, and the muted hint reads
   `Đang dùng bảng hiện tại ({n} giải) — dán bảng mới để thay.` Lưu stays enabled.

#### B-17: tiny payout shares

**Approach.**
- New `pctShare(x, d = 2)` in `lib/format.ts`:
  - `0 < x < 0.5·10^-d / 100` → `<0.01%` (for d = 2);
  - else `(x·100).toFixed(d)%`.
- The drawer's local `pct` uses it for every preview share.

**Files.** `src/lib/format.ts`, `TournamentSettingsDrawer.tsx`.

**Acceptance criteria.**
1. `pctShare(0.00004)` → `<0.01%`.
2. `pctShare(0.00005)` → `0.01%`.
3. `pctShare(0)` → `0.00%`.
4. `pctShare(0.25, 1)` → `25.0%`.
5. The preview of a custom table whose 3rd place is 0.001% reads `3rd <0.01%`.

#### B-20 + B-23: satellite where everyone left has a seat

**B-23 re-check against B-60 (done for this spec).**
- **Random satellite bubble: OK.** `satelliteScenario` = satellite + bubble stage + random stacks. `satPlayersLeft`
  always gives ≥ S + 1 players for S seats.
- **Still degenerate, case 1 (stages):** the random drill with a satellite event at the **ITM** or **Bàn cuối**
  stage. `defaultPlayersLeft`:
  - ITM: max(t + 2, round(0.75·S));
  - FT: t.
  Both are ≤ S whenever S ≥ t + 2 (e.g. 10 seats, 8-max). Every action then has the same $EV, so all answers grade
  Best.
- **Still degenerate, case 2 (table mode):** "Bàn của tôi" with satellite settings whose players left ≤ seats. Nothing
  in `validateSettings` prevents it.
- **Not degenerate:** a satellite with fewer seats than a table (3 seats, FT 9 left).

So the fix is a rule on the settings, not on the stage.

**Approach.**
- Pure `allSeated(s) = s.eventType === 'satellite' && s.playersLeft <= paidCount(s)` in `lib/tournament.ts`.
- One message constant `ALL_SEATED`:
  `ICM không áp dụng: mọi người còn lại ({left}) đều có ghế ({seats}) — mọi hành động có cùng $EV.`

**Files.**
- **lib:** `lib/tournament.ts`, `lib/drill.ts` (config errors), `lib/drillTable.ts` (`tablePlan`).
- **components:** `DrillTab.tsx` (stage options), `StudyTab.tsx`, `IcmTab.tsx`, `TournamentSettingsDrawer.tsx`.

**Acceptance criteria.**
1. **`allSeated`.**
   - True: satellite, 10 seats, 10 or 9 left.
   - False: 11 left.
   - False for a non-satellite event with any players left.
2. **Drill config.**
   - When `allSeated(drillStageSettings(base, c))`, the config errors include `ALL_SEATED` and Bắt đầu drill is disabled.
   - Each such stage's `<option>` in "Giai đoạn" is `disabled` and suffixed ` (satellite: mọi người đã có ghế)`.
   - With "PKO" on, the drill event is PKO, not satellite (`drillPko`), so there is no error.
3. **Table mode.** `tablePlan` of allSeated settings returns `errors = [ALL_SEATED]` and no nodes.
4. **Study (push/fold).**
   - With `allSeated(settings)`, the ICM model and the chipEV ↔ ICM comparison are disabled (`title` = `ALL_SEATED`).
   - A `p.warn.small` shows `ALL_SEATED`.
   - A stored choice of ICM / that comparison falls back to chipEV with no comparison, so no meaningless diff is drawn.
   - The other comparisons are unchanged: `reportDiff` already compares the EV-band `shown` frequencies (B-5 P-1); no
     change there.
5. **ICM tab.** With a satellite event and "Số người còn lại" ≤ seats, the status line adds `ALL_SEATED`, and the
   results are still shown.
6. **Drawer.** With satellite settings where `allSeated`, a `p.warn.small` under "Số người còn lại" shows `ALL_SEATED`.
   It is a warning only; Lưu stays enabled.
7. **Regression (random drill).** For 200 seeds of a satellite at the bubble stage, `generateDrillSpot` never returns
   settings with `allSeated`.

#### B-21 + B-69: Study title and hero label

**Approach.**
- Pure `titleStack(stacks, node, perSeat)` in `lib/study.ts`.
- `settingsHeroLabel` appends the reason when the solved hero differs from the settings seat.

**Files.** `lib/study.ts`, `StudyTab.tsx`.

**Acceptance criteria.**
1. **B-21.** `h3.st-title`:
   - Uniform stacks: unchanged (`… — 12bb`). The b5 / p3 / smoke regexes stay valid.
   - Per-seat stacks with effective ≠ hero stack: `{nodeTitle} — hiệu dụng {eff}bb (hero {hero}bb)`, using
     `effectiveStack`.
   - Per-seat stacks with equal values: `— {hero}bb`.
2. **B-69.** In `settingsHeroLabel`, when auto (`heroFromBb === null`) and the node moved the hero:
   - Open node, settings seat = BB: `ghế 3: BB → SB (BB không open-shove)`.
   - Call node, settings seat = UTG (position 0): `ghế {k}: UTG → {labels[1]} (UTG không gặp shove)`.
   - Other moves keep `→ X` without a reason.
   - "không ở bàn" is unchanged.
   - Update `tests/b5-simplify.test.ts` line 83 (`'ghế 3: BB → SB'` → with the reason).
3. The dogfood U-16 case shows `… → SB (BB không open-shove)` in the select, and the title reads
   `SB shove khi được fold tới — hiệu dụng 8bb (hero 28bb)`: 8-max, hero seat = BB, per-seat stacks with the SB at 28bb
   and the BB at 8bb.

#### B-64: ICM merged field groups

**Approach.**
- `IcmResult` gains `groupMerge?: number[]`: per given field group, the index of the group it was merged into in the
  evaluation whose `groupEach` is returned (`pl.groupOf`). It is present only for `method: 'merged'`.
- A pure `fieldRows(groups, result)` in `lib/icm.ts` returns display rows:
  `{ members: number[], count, avgStack (chip-weighted), each, merged: boolean }`.
- IcmTab renders one row per entry.
- PC rule (dogfood U-10, confirmed): show merged groups as ONE row.

**Files.** `lib/icm.ts`, `IcmTab.tsx`.

**Acceptance criteria.**
1. Groups merged together render as one row, e.g.
   `Ngoài bàn, nhóm vừa + lớn (gộp, xấp xỉ) (×344, TB 50.9bb)`:
   - labels joined with " + " in the "Phân bố thực tế" mode, group numbers otherwise;
   - count = the sum;
   - TB = the chip-weighted mean;
   - % chip, % pool and $EV per person of the merged group.
   Unmerged groups render as today.
2. `exact` / `montecarlo` results are unchanged (`groupMerge` is absent, one row per group).
3. **Monotonicity (dogfood U-10 fixture: GG 8-max, real field distribution, 1,000 entries near the bubble, a 40bb
   seat).** Sort the displayed rows (table seats + field rows) by stack: $EV per person is non-decreasing. Today the
   33.7bb and 81.9bb groups both show 1.26 above the 40bb seat at 1.01, which fails this.
4. Pool conservation is unchanged: Σ seats + Σ rows count·each = the paid pool to 1e-9.

#### B-65(b), B-65(c) + T-5: drill copy

**Approach.**
- **(b)** Reword `RNG_RULE` so it does not claim the hand is mixed. The roll stays visible on every hand: showing the
  line only on mixed hands would tell the user the class is mixed before answering, which is a hint (PC-light;
  deviation from the outline, on purpose).
- **(c)** `sessionReport.worst` keeps only records with `ev_loss_bb > EV_TIE_BB`.
- **T-5** asserts on the recorded loss.

**Files.** `lib/drillRng.ts`, `lib/drillReport.ts`, `qa/scripts/tb-tester.cjs`, `qa/scripts/tb-tester-explore.cjs`
(regex).

**Acceptance criteria.**
1. **(b)** `RNG_RULE('shove')` =
   `nếu tay hỗn hợp: shove khi RNG < tần suất shove của solver (%), ngược lại fold; tay thuần: bỏ qua RNG`. The
   `.dr-rng` line reads `RNG: 67 (nếu tay hỗn hợp: …)`. Update `tests/tb-rng.test.ts:108` and the tb-tester / tb-tester-explore
   regexes.
2. **(c)** A timeout record with `ev_loss_bb` 0 (Inaccuracy by the timeout floor) is **not** in `worst`, and neither
   is a record with 0.05. A record with 0.06 is.
   - Stats, "Hết giờ: n" and the breakdowns are unchanged.
   - When nothing is left, the report shows the existing "Không có lỗi nào từ Inaccuracy trở lên…" line, reworded to
     `Không có lỗi nào mất hơn {EV_TIE_BB}bb trong phiên này.`
3. **T-5.** tb-tester reads the timeout record (`tRec.ev_loss_bb`):
   - if > EV_TIE_BB: the worst list contains `hết giờ: `;
   - else: no worst row for that spot.
   The check passes on both branches and on 5 consecutive runs.

#### B-74(b): empty / locked states

**Approach.**
- A shared `GridPlaceholder` component (moved out of `NashChart.tsx`'s `ChartPlaceholder`) with its own CSS file,
  imported only by lazy chunks. `index.css` is unchanged.
- Copy-only notes for history and modes.

**Files.**
- **New:** `src/components/GridPlaceholder.tsx`, `src/components/gridPlaceholder.css` (the 2 `.nc-placeholder` rules
  move there from `NashChart.css`).
- **Changed:** `NashChart.tsx`, `MultiPushFold.tsx`, `SolverTab.tsx`, `DrillTab.tsx` (HistoryPanel), `DrillModes.tsx`.

**Acceptance criteria.**
1. **Push/Fold "Nhiều người".** Before the first solve (no result) a `.nc-placeholder` grid shows: 169 labels,
   `aria-hidden`, no `.cell`, no `.nc-grid`. The caption reads `Kết quả sẽ hiện ở đây sau khi giải.` It is gone once
   a result exists.
2. **HU.** Same before the first solve; two placeholders (SB shove, BB call) in the existing `two-col`.
3. **Nash chart.** The placeholder is unchanged visually and keeps its caption and selectors (fix1-tester).
4. **Drill history (0 rows).**
   - `Chưa có quyết định nào.` plus a `button.link` "Chơi tay đầu tiên". It scrolls "Bắt đầu drill" into view and
     focuses it; it does not start a run.
   - Its accessible name differs from "Bắt đầu drill" (smoke uses that name strictly).
5. **DrillModes locked (a level is selected).**
   - The three controls get `title="Cấp {n} tự đặt chế độ — chọn Tự chọn để đổi"`.
   - A muted line with the same text shows above the note.
   - Under Tự chọn: no line, no title.

#### B-10: typecheck tests in CI

**Approach.**
- `tsconfig.tests.json` extends `tsconfig.json` with `include: ["src", "tests"]` and `types: ["vite/client", "node"]`.
- Add `@types/node@^22` (dev) and the `typecheck:tests` script (`tsc -p tsconfig.tests.json`).
- CI runs it after `npx tsc -p .`.

**Files.** `tsconfig.tests.json` (new), `package.json`, `package-lock.json`, `.github/workflows/ci.yml`, plus the 13
test files with errors.

**Acceptance criteria.**
1. `npm run typecheck:tests` passes. On main (2026-12-11) it reports 54 errors in 13 files:
   - 26 × TS2554: stale 3-arg `gradeOf` calls and other arity errors (b6-drill-edge 14, drill 7, …);
   - 9 × TS2307: `node:*` modules;
   - 8 × TS7006: implicit any;
   - 7 × TS2345;
   - 2 × TS2352;
   - 2 × TS2304.
2. Fixes do not change what a test asserts: only arity, types, casts and imports. A test that only compiled by
   accident gets a comment.
3. The CI `build` job fails on a deliberately broken test type (checked once locally, not committed).
4. The production `tsconfig.json` and the build are unchanged.

#### QA-1, QA-2: broken QA scripts on main

**QA-1: `qa/scripts/b2-verify.cjs`.**
- **Cause.** The field size is read with `.panel.first()` + `/\(([\d.]+) entry/`. Since UX-1 the first `.panel` is
  another panel, so the match fails, `fieldSize` is NaN, and Playwright refuses `fill("NaN")` on a number input.
- **Fix.** Read the text from `main` (`page.locator('main').getByText(/\([\d.]+ entry/)`). If it is missing, `rec(…,
  false, 'field size not found')` and skip the R-3 steps instead of throwing.
- **AC.** The script runs to the end on main + FIX-2, with no exception.

**QA-2: `qa/scripts/b2-tester.cjs` "worker icm chunk blocked".**
- **Cause.** The route `/\/assets\/icm-[^/]+\.js$/` matches **both** ICM chunks: the main-thread one, which IcmTab
  imports statically, and the worker's. The ICM tab itself fails to load, `.icm-status` never appears, and the 30 s
  `textContent()` throws.
- **Fix.** Parse the worker chunk's ICM import from `dist/assets/worker-*.js` (`"./icm-XXXX.js"`) and block only that
  file. Read `.icm-status` with a 10 s timeout and a failing `rec` instead of a throw.
- **AC.**
  - `blocked ≥ 1`.
  - The ICM tab renders.
  - The error is shown, with no stuck "Đang tính…".
  - After unblocking, the next edit recovers.
  - The script runs to the end.

#### B-58 perf F-3: lazy `drillTable`

- **Approach.** `DrillRun` loads `lib/drillTable` in `prepareTable` through `memoImport(() => import('../lib/drillTable'))`,
  like the satellite chunk.
- **Files.** `DrillRun.tsx`.
- **AC.**
  - A random-drill session (table mode off) never requests `drillTable-*.js` (Playwright request log in fix2-tester).
  - Table mode still works (b58-tester green).

#### UI notes
- Vietnamese copy. Colours from tokens only (docs/DESIGN-TOKENS.md); no new hex.
- No new rules in `styles.css`. `GridPlaceholder` CSS lives in its own file, imported by the lazy components.
- Warnings use the existing `p.warn.small`, and errors the existing `.settings-errors` / config-error list.
- The Trainer tab keeps its name and position. B-71 / FIX-3 decides tab names.

#### Poker / maths notes and assumptions
- **B-20 / B-23.** With every player left holding a seat, each player's prize is fixed, so every action has the same
  $EV (bubble factor undefined / ∞). chipEV is still meaningful, so chipEV stays available. The rule is
  `playersLeft ≤ seats`. The B-14 leftover cash for the first non-seat place is not modelled, and it would not change
  this case: nobody finishes outside the seats.
- **B-64.** Merging field groups is the existing approximation (B-2 / B-18). Showing merged groups as one row is the
  honest display of what was computed, not a model change. B-18 (exact multi-group field) stays open.
- **B-65(b).** Grading is unchanged. Only the wording changes, and it reveals nothing about the hand.
- **B-65(c).** EV_TIE_BB (0.05bb) is the same tie band used by Study and the drill grades.
- **B-67.** No tournament feature depended on the presets. `isNearBoundary` / `dealWeighted` stay because the
  tournament drill deals with them.

#### Test plan
- **New `tests/fix2.test.ts`** (vitest, node). Every `src/lib` change gets a regression test:
  - B-17: `pctShare` table.
  - B-20: `allSeated` (AC 1).
  - B-23: drill config errors per stage for a 10-seat / 8-max satellite (ITM + FT error, bubble OK, PKO on OK);
    `tablePlan` error; 200 seeds of `generateDrillSpot` (AC 7).
  - B-21: `titleStack` (uniform, per-seat differing, per-seat equal).
  - B-69: `settingsHeroLabel` reasons for n = 8 and n = 3.
  - B-64:
    - `groupMerge` present only for `merged`;
    - `fieldRows` merging (count, chip-weighted mean, shared `each`);
    - monotonicity on the U-10 fixture (sorted rows non-decreasing);
    - pool conservation.
  - B-65(b): `RNG_RULE` string.
  - B-65(c): `sessionReport.worst` with timeout records of loss 0 / 0.05 / 0.06, and stats unchanged.
  - B-67: a static check that `src/lib/presets.ts` does not exist, and that `trainer.ts` exports only `isNearBoundary`,
    `dealWeighted` and the `Dealt` type.
- **Updated tests (note each in the QA report).**
  - The B-67 removals table.
  - `tests/b5-simplify.test.ts` hero label.
  - `tests/tb-rng.test.ts` RNG_RULE.
  - The B-10 type fixes (no assertion changes).
- **New `qa/scripts/fix2-tester.cjs`** (Playwright, port 4173, 1280×800 + 390×844):
  1. **B-67:**
     - no RFI / mode buttons;
     - the no-cash regex on all 6 tabs (+ the 3 Push/Fold views and both Study views);
     - Ranges starts at 0.0%, and paint + export work;
     - `R` on Trainer does nothing;
     - HU copy.
  2. **B-16:** clear → error + Lưu disabled → re-paste → enabled.
  3. **B-17:** preview `<0.01%` for a custom table with a 0.001% place.
  4. **B-20 / B-23:**
     - satellite 10 seats, 8-max, stage ITM → drill error + option disabled;
     - Study ICM disabled + warn;
     - ICM tab status;
     - drawer warn.
  5. **B-21 / B-69:** the U-16 case (title + select text).
  6. **B-64:** the U-10 case → one "(gộp, xấp xỉ)" row; rows sorted by stack have non-decreasing $EV.
  7. **B-65:** RNG line wording in Cấp 3.
  8. **B-74(b):**
     - placeholders on Nhiều người / HU before Solve and gone after;
     - history CTA focuses Bắt đầu drill;
     - locked title / line under Cấp 2.
  9. **F-3:** no `drillTable-*.js` request in a random-drill session.
  10. **Console:** no errors on any tab at both sizes.
- **Re-run and keep green:**
  - smoke;
  - `b1-tester`, `b1-verify` (T-6 rewritten);
  - `b2-verify`, `b2-tester` (now finish);
  - `b3-tester`, `b5-tester`, `b6-tester`, `b58-tester`, `tb-tester` (5 runs);
  - `ux1-tester`, `fix1-tester`, `tournament-settings`, `p3-tester`, `p3b-tester`.

#### Smoke expectations (`qa/scripts/smoke.cjs`, CI)
- **Drill section.**
  - "drill: old RFI mode still offered" becomes `drill: no cash / RFI mode` (RFI button count 0, no
    `[aria-label="Chế độ luyện tập"]`).
  - The final RFI click is removed; the section ends on the ICM final-table check.
- **Trainer RFI section.** Deleted (~70 lines). No replacement beyond the drill checks: the drill section already
  covers keys and answers.
- **Ranges section.**
  - The two preset recs are replaced by `ranges: starts empty (0.0% combos), no RFI preset buttons`.
  - The `UTG RFI` click is removed.
  - The 72o paint (0% → 100%), brush drag, Export / Clear / Import round trip, invalid inputs and separators are
    unchanged; the round trip works on the painted range.
- **Push/Fold section.**
  - `push/fold: placeholder grid before Solve` (`.nc-placeholder` count 1, then 0 after the solve) in both Nhiều
    người and HU.
  - HU: `HU copy has no "không có ante"`.
  - "Solve" selectors are unchanged (FIX-3 renames them).
- **New last check:** `no cash copy on any tab` (the AC 4 regex over the 6 tabs).
- **Net:** about −25 recs, +5 recs.

#### Budgets
- **Measured** in a scratch build of main with the B-67 deletions only (2026-12-11, vite output, gzip as reported):
  - `index.js` 189.09 / 63.81 → 181.55 / 61.02 KB (**−7.5 KB raw / −2.8 KB gz**);
  - `index.css` unchanged (12.22 / 3.63 KB).
- **`bundle.index.js`.**
  - After all of FIX-2: ≤ 182.5 raw / ≤ 61.4 gz. That is ≥ −6.5 / −2.4 KB against main; other FIX-2 items may add
    ≤ +0.4 KB gz to index.
  - Budget 200 / 65 is kept, so the headroom goes to B-59. Report the measured delta.
- **`bundle.index.css`.** ≤ +0.1 KB gz (budget 3.8 gz, measured 3.63). No new rules in `styles.css`.
- **`bundle.DrillTab.js`: re-base needed (written reason for budgets.json).**
  - `lib/trainer.ts` (`isNearBoundary`, `dealWeighted`) was in index because the RFI drill imported it. After B-67,
    Rollup moves it into DrillTab: +0.94 KB raw / +0.40 KB gz measured, 14.49 KB gz vs the 14.4 budget.
  - This is moved code, not new code; the main thread is −2.4 KB gz net.
  - New budget 38.5 raw / 14.9 gz, which also covers the B-23 stage options and the B-74(b) CTA (≤ 0.15 KB gz).
  - The "no new drill feature in DrillTab" rule stands.
- **Chunk rename.** With `moduleStore` gone from index, Rollup names the shared main-thread chunk after it.
  - Measured: `bundle.pushfoldMulti.2.js` 5.39 / 2.57 KB → `bundle.moduleStore.js` 5.76 / 2.76 KB (+ `moduleStore.ts`).
  - Re-key the budget to `bundle.moduleStore.js` at 1.15× = 6.6 / 3.2 KB and drop the `pushfoldMulti.2` keys.
  - If the real build names chunks differently, the perf engineer maps them; the limit is the same rule.
- **Lazy chunks.** IcmTab (B-64), StudyTab (B-20 / B-21 / B-69), SolverTab (placeholders), SessionReport (B-65c), the
  drawer (B-16 / B-17 / B-20) and the `icm` chunks each grow ≤ +0.5 KB gz within their current budgets. DrillRun gets
  ≤ +0.1 KB gz, and F-3 removes the static `drillTable` edge.
- **Interaction.**
  - `app.tab.Trainer.tti` ≤ 150 ms (expected lower: index is smaller and nothing is parsed at module load; the old
    presets ran `parseRange` ×5 at startup).
  - Tab switch long task < 50 ms.
  - ICM `fieldRows` adds < 1 ms (`icm.*` budgets unchanged).
- **Perf hand-off.**
  - Run `npm run bench`.
  - Apply the DrillTab re-base and the chunk re-key in `bench/budgets.json` with the reasons above.
  - Add F-7 (`app.drill.satellite.next`, 500 ms) and the F-6 / F-8 control changes.

#### Estimated size

| Area | Authored | Deleted |
|---|---|---|
| B-67 source (TrainerTab, RangesTab, trainer.ts, db.ts, SolverTab copy, presets.ts) | ~25 | ~290 |
| B-67 tests (rewrites + fixture) | ~40 | ~150 |
| B-67 QA scripts (smoke, b1, b3, b6, ux1-explore, 4 deleted files) | ~45 | ~250 |
| B-16, B-17 (drawer, format.ts) | ~30 | — |
| B-20, B-23 (tournament.ts, drill.ts, drillTable.ts, DrillTab, StudyTab, IcmTab, drawer) | ~70 | — |
| B-21, B-69 (study.ts, StudyTab) | ~30 | — |
| B-64 (icm.ts, IcmTab) | ~70 | — |
| B-65(b, c) (drillRng.ts, drillReport.ts, SessionReport copy) | ~20 | — |
| B-74(b) (GridPlaceholder + CSS, MultiPushFold, SolverTab, DrillTab, DrillModes, NashChart) | ~55 | — |
| F-3 (DrillRun) | ~10 | — |
| B-10 (tsconfig, package.json / lock, CI, 13 test files) | ~110 | — |
| `tests/fix2.test.ts` | ~230 | — |
| `fix2-tester.cjs` + smoke additions + b2 / tb script fixes | ~250 | — |
| budgets.json, README, DESIGN-TOKENS | ~20 | — |
| **Total** | **≈ 1,005** | **≈ 690** |

**Fallback.** If review load is too high, B-64 (≈ 150 lines with its tests) moves to FIX-3. Nothing else moves.

#### Out of scope
- **B-71:** the copy pass, including "Solve" and tab names → FIX-3.
- **B-81:** one-click import of tournament ranges into Ranges.
- **B-18:** exact multi-group field.
- **B-14:** satellite leftover cash.
- **B-25 / R-5:** worker cooperative cancel.
- **Schema changes:** dropping `drill_results` / `drill_stats` needs a separate user decision; it is not planned.
- **`CLAUDE.md`.** Its Layout line for `src/lib/presets.ts` and the "preset ranges" convention become stale. Agents
  must not edit CLAUDE.md, so the orchestrator asks the user to update those two lines after the merge.

#### FIX-3 outline (fix/copy-pass, right after FIX-2): B-71
- **Scope:**
  - One term per concept: "Gặp shove", "Gặp open raise", "Open shove".
  - Vietnamese verbs: "Solve" → "Giải" (Push/Fold multi + HU, Study, Preflop "Giải {S}bb" is already Vietnamese).
  - Session-report verbs aligned with the app: "bỏ (fold) → tất tay (shove)".
  - One "xấp xỉ" disclosure per view.
  - Tab names: decide "Push/Fold 8–9 người" → "Push/Fold".
- **QA sweep:** ≈ 80 "Solve" hits in 15 scripts plus `bench/app.bench.mjs`, plus `h3`/regex copy in smoke, b3, b4, b5,
  p3, p3b, ux1.
- **Estimate:** ≈ 350 lines, mostly QA selectors.
- **Files:** components (MultiPushFold, SolverTab, StudyTab, PreflopStudy, SessionReport, DrillFeedback, App), and
  `qa/scripts/*`.
- **Gate:** smoke and every listed tester green; no logic change.

#### Order after FIX-3
1. **B-59 + B-22 "drill realism + speed"**, with:
   - B-24: retention + modulepreload, in one migration with the `drill_decisions_stage_check` change;
   - B-25: worker cache policy + cooperative cancel, which also fixes B-58 R-5;
   - B-32: the level policy object.
   It can run in parallel with B-79 (toolchain majors).
2. **Phase 3 batch 2: B-44.** B-80 (React 19) can run in parallel.
3. **Phase 3 batch 3: B-45.**
4. **T-7**, then **T-9**.
5. **UX-2** (B-73 + B-72), B-66, B-75 and B-81 by score between these.

_Earlier "Next" specs (FIX-1, "Bàn của tôi", UX-1, B-43, …) are in git history._

## Open
| ID | Title | Type | Source | Score | Phase |
|---|---|---|---|---|---|
| B-44 | P3-2: 4-bet to size + 5-bet jam branches, Study nodes vs 3-bet / vs 4-bet / vs 5-bet jam, ICM + PKO terminal payoffs (pot lottery through ICM, PREFLOP.md §2.4), chipEV ↔ ICM comparison | feature | user plan Phase 3 batch 2 (+ dogfood U-15 "no ICM / bounty at 15–60bb", U-4 "BB vs BTN 25bb 3-bet 0%" = known P3-1a P-5) | high | 3 |
| B-45 | P3-3: Trainer drills for every preflop node (Fold / Call / Raise / 3-bet / 4-bet / All-in) | feature | user plan Phase 3 batch 3 (+ dogfood U-15: the grinder's #2 request) | high | 3 |
| B-46 | Preflop: SB limp-or-raise tree (BB vs limp check / iso / jam; SB vs iso fold / call / jam), honours `open.sb` | feature | PM P3-1 (ROADMAP "SB complete") | med | 3 |
| B-47 | Preflop: multiway (cold call + squeeze, BB overcall) beyond the one-responder model | feature | PM P3-1 (+ dogfood U-4 "SB vs BTN 40bb all-in 16%" = known P3-1a P-2, BB-only flats) | med | 3 |
| B-48 | Preflop: per-seat stacks (final table) in the preflop solver | feature | PM P3-1 | med | 3 |
| B-49 | Preflop: calibrate the equity-realization factors against our own postflop solver, then replace them by postflop sub-solves | feature | PM P3-1 | med | 4 |
| T-7 | Trainer: tournament run mode (rising blinds, changing stacks, $EV) | feature | user + docs/TRAINER.md | med | 3 |
| T-8 | Trainer: leak profile + spaced repetition + daily plan | feature | user + docs/TRAINER.md | high | 6 |
| T-9 | Trainer: custom saved/shareable drills; spot builder (pick position, stacks, action, then drill) | feature | user + docs/TRAINER.md (+ dogfood U-15) | med | 3 |
| B-16 | Custom payouts: clearing the paste box shows no error and Save keeps the old table (T-10, B-1 verify) — **in FIX-2** | bug | QA B-1 | low | — |
| B-17 | Payout preview rounds tiny paid share to 0.00% (show <0.01%) (T-11) — **in FIX-2** | polish | QA B-1 | low | — |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-20 | Study: satellite where all remaining players have seats → ICM break-even/diff meaningless; warn 'ICM không áp dụng' (Study, ICM tab, drawer) via one `allSeated` rule; reportDiff already compares EV-band frequencies (B-5 P-1) — **in FIX-2** | bug | QA B-5 verify T-1 | low | — |
| B-21 | Study: node title shows hero stack instead of effective stack with per-seat stacks — **in FIX-2** | polish | QA B-5 verify | low | — |
| B-22 | Drill: first ICM bubble/ITM spot p90 ~9–10 s (> 8 s budget); parallel ICM payoffs across workers (perf F-1 opt 3) or runtime spot pool in IndexedDB. Dogfood U-9 (production, 1,000 runners, bubble, ICM, call + shove, 5–20bb): with quick answers the pre-solve does not keep up, and every 3rd–4th hand waits 1.8–4.8 s (3.8 s, 0.01, 0.01, 1.8 s, 0.01, 0.01, 2.8 s). `app.drill.next.icm` assumes 3 s on each feedback, so also bench a 1 s answer cadence (Cấp 4, timebank) | perf | QA B-6 perf + dogfood U-9 | med (raised: user-visible) | 2 |
| B-23 | Drill: satellite stage where everyone left has a seat teaches nothing. Re-checked 2026-12-11: the B-60 random satellite bubble is fine (≥ S + 1 left); still degenerate: satellite at the ITM / Bàn cuối stage (S ≥ t + 2) and table mode with players left ≤ seats — block (with B-20) — **in FIX-2** | bug | code-review B-6 | low | 2 |
| B-24 | drill_decisions retention (keep newest ~5k/user) + compact `spot` (perf F-4); modulepreload for the drill chunk (F-5) | perf | QA B-6 perf | low | — |
| B-25 | Worker: shared-cache admission policy instead of caller `cache` flag; merge drill/study worker branches; cooperative cancel instead of terminating the worker, which also fixes B-58 reviewer R-5 (rotation cache lost on Chia lại / Huỷ) | chore | simplify B-6 + QA B-58 R-5 | low | — |
| B-26 | Trainer: sync the difficulty level + adaptive window to Supabase (v1 keeps it in localStorage per user/device) | feature | PM T-A | low | — |
| B-27 | Session report: filters (stage/stack/position/grade) and export/share a hand (TRAINER.md §5) | feature | PM T-A | low | 6 |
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
| B-41 | Drill: persist the Tự chọn RNG / speed toggles and timebank seconds (localStorage per user, like the level state; in memory only since T-B) | feature | QA T-B tester note / fixer | low | 2 |
| B-10 | Typecheck tests/ (tsconfig includes only src); 54 errors in 13 files on 2026-12-11 — **in FIX-2** | chore | QA r1 | low | — |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-59 | Drill realism: a "mid" drill stage (ICM with the realistic field, labelled "gần chipEV"; needs the `drill_decisions_stage_check` schema change), non-hero seats from `drawFieldStacks` around the stage average with no 20bb cap (only the drilled confrontation ≤ 20bb, `pushFoldNodeOk` from B-58), levels moving mid → bubble → ITM / FT bubble → FT + PKO / satellite, drop "Đầu giải 1.000/1.000 · 5–15bb" as a default level; consider the degenerate-node skip for the random drill. PC done (dogfood PC §B-59). **Next after the B-58 package** | feature | dogfood U-8, D-8 | 4.5 (3×3÷2) | 2 |
| B-64 | **In FIX-2.** ICM tab: merged outside-table field groups show identical $EV (33.7bb and 81.9bb groups both 1.26 buy-in, above a 40bb seat at 1.01): an artefact of the merged-field approximation. PC confirmed the rule: show merged groups as ONE row ("Ngoài bàn, nhóm vừa + lớn (gộp) ×344, TB 50.9bb, $EV mỗi người ≈ … (xấp xỉ)") and test that displayed rows are non-decreasing in $EV by stack; with B-18 | bug | dogfood U-10 | 4.5 (3×3÷2) | 2 |
| B-65 | (a) shipped in "Bàn của tôi"; (b) + (c) **in FIX-2** ((b) reworded conditionally instead of hiding the line, so the roll does not reveal a mixed hand). Drill copy contradictions: (a) "cần ≈ 46.4% → không đủ" on a mixed hand graded Best → **in the B-58 package**; remaining: (b) a "tay hỗn hợp" RNG line on a pure hand; (c) a 0.00bb timeout listed among "lỗi nặng nhất" | bug | dogfood U-12 | 6 (2×3÷1) | 2 |
| B-66 | Beginner mode: short intros, tooltips / glossary for jargon (Accuracy, Best/Correct, bb tương đương, % pool, bubble factor, exploitability, node, cover, FGS, Malmuth–Harville) | feature | dogfood U-13, D-7 jargon | 2 (4×2÷4) | 6 |
| B-67 | Cash / legacy content in a tournament app: "Preflop RFI (cash, cũ)" is the second drill mode, Ranges uses 6-max 100bb cash presets, HU push/fold says "không có ante". **User decision 2026-12-11: delete entirely** (no disclosure; `drill_results` / `drill_stats` and their rows stay, no schema change) — **in FIX-2** | ux | dogfood U-14, D-7 | 6 (2×3÷1) | — |
| B-68 | ICM: Future Game Simulation (FGS) option next to Malmuth–Harville (ROADMAP "FGS later") | feature | dogfood U-15 | 1 (2×2÷4) | 2 |
| B-69 | **In FIX-2.** Study "Theo thiết lập (ghế 4: BB → SB)": with hero = BB, the open-shove node silently switches the hero to SB with the SB's 28bb in the title next to "stack hiệu dụng 8bb"; say why and show the effective stack (with B-21) | polish | dogfood U-16 | 6 (2×3÷1) | 2 |
| B-71 | **Package FIX-3, right after FIX-2** (split: does not fit FIX-2 with B-67). Copy pass: one term per concept ("Gặp shove", "Gặp open raise"), Vietnamese button verbs ("Tính Nash" for "Solve"), the session report's "bỏ (fold) → tất tay (shove)" aligned with the app, assumptions behind one "xấp xỉ" disclosure, tab names. Smoke sweep needed | ux | dogfood D-7 | 4.5 (3×3÷2) | — |
| B-72 | A11y II: roving tabindex + arrow keys on 13×13 grids (169 tab stops today), Ranges cells as buttons with keyboard paint, sub-mode toggles as tablists / `aria-pressed`, `aria-live` on Study / ICM status lines | a11y | dogfood D-11 rest | 4.5 (3×3÷2) | — |
| B-73 | Design system (docs/DESIGN-TOKENS.md Part 2): `HandGrid` replacing the 4 grid implementations, `ActionLegend` on every grid (Push/Fold and the drill mini grid have none), single-hue Nash ramp (colour-blind safe), Preflop label contrast, grid + detail side by side ≥ 1100px, larger phone labels, type / space / radius scales, 40px touch targets, drawer field groups (hide "Tốc độ"), active tab ≠ primary button. Retire the `--raise` / `--call` aliases | ux | dogfood D-1 rest, D-5 rest, D-9 rest, D-10, critic "design system" | 2 (4×2÷4) | — |
| B-74 | (part (a) shipped in FIX-1; (b) **in FIX-2**: shared `GridPlaceholder`, history CTA "Chơi tay đầu tiên", locked-mode title) Empty / loading states: placeholder grid before Solve on Push/Fold multi and HU, equity bars, "Bắt đầu drill" CTA in the empty history, explain disabled buttons | ux | dogfood D-12, D-5 part | 6 (2×3÷1) | — |
| B-75 | Brand identity (ROADMAP "Brand identity"): name, logo, display font with Vietnamese diacritics, signature colour that is not an action colour, Vietnamese grade names / badge shapes; user approves name and logo | feature | dogfood D-13 + ROADMAP | 1.5 (3×2÷4) | — |
| B-76 | Push/Fold + Study: one-click "Bàn PKO mẫu" (realistic mixed-stack table drawn like the drill: log-normal around the average, bounties from `drawBounties`) — writes to the saved settings, needs a UX decision (confirm / undo) | feature | dogfood PC §B-61 rec. 1 | 3 (3×2÷2) | 2 |
| B-77 | PKO "cover map" in drill / Study feedback: who covers whom, each seat's bounty in bb | feature | dogfood PC idea 2 | 3 (3×2÷2) | 2 |
| B-78 | Drill "AA fold" challenge pack: ~20 curated satellite / FT-bubble spots where premiums fold, mixed with "call AA vs a tiny stack" counter-examples (needs T-9 saved drills) | feature | dogfood PC idea 4 | 2 (2×2÷2) | 6 |
| B-79 | Toolchain majors: vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 (clears 6 dev-only `npm audit` findings incl. 2 critical tinypool via vitest; prod audit 0); bench / build:preflop must stop calling `node_modules/vite-node/vite-node.mjs` | chore | PM FIX-1 triage (stale Dependabot major branches) | 4.5 (3×3÷2) | — |
| B-80 | React 18→19 (+ @types/react, @types/react-dom), @vercel/analytics 2, @vercel/speed-insights 2; full smoke + tester re-run (after B-79) | chore | PM FIX-1 triage (stale Dependabot major branches) | 2 (2×2÷2) | — |
| B-81 | Ranges: one-click import of a tournament range ("Nạp từ Preflop 15–60bb" for the current settings' node / stack, "Nạp từ Nash chart" push or call range for a position and stack) — the Ranges editor starts empty after B-67 | feature | PM FIX-2 (B-67 follow-up) | 3 (3×2÷2) | 3 |
| B-82 | Ranges loses the painted range on any tab switch (`App.tsx` unmounts `RangesTab`, state is component-local): keep the work in progress in a module store (signed-out users have no other way to keep it; more visible since B-67 starts the editor empty) | bug | QA FIX-2 T-3 | 3 (2×3÷2) | — |
| B-83 | Satellite drill: fast answers still hit a solve (`app.drill.satellite.next` 20–25 ms at 3 s reading time, but 1 s → 2/24 hands at 0.4–1 s, 0.3 s → 8/24 at 0.5–2.5 s): scenario spots are uncached and often give fewer than `handsPerSolve('icm')` = 3 reports, so keep two solves in flight (pre-solve depth 2) when the last solve returned fewer than 3 hands; with B-25 / cooperative cancel | perf | QA FIX-2 perf F-2 (B-58 perf F-7) | 2 (2×2÷2) | — |
| B-84 | Tech debt: drop the unused `drill_results` table and `drill_stats` view (the cash RFI trainer's, unused since B-67) from `supabase/schema.sql`, after a verified DB backup; keep the schema idempotent (`drop view if exists` / `drop table if exists`) | chore | FIX-2 /simplify | low | — |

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

Updated 2026-12-11: FIX-1 and "Bàn của tôi" shipped; next is FIX-2 (spec under "## Next"), then FIX-3 (B-71), then B-59 + B-22.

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
| UX-1 (B-50..B-57, B-9) | Dogfood quick wins: mobile overflow, drill landing/focus/marking, touch, contrast + focus ring, action-colour tokens, stage note, sticky drawer footer, Vietnamese errors | PR #29 |
| B-43 | P3-1b: shipped preflop grid (189 files, content-hash dir), lazy loader, instant stack switching, P-1 off-path EV fix | PR #30 |
| B-62 | BTN 25bb RFI ordering: PC report (not a solver bug; one-responder reshove pressure + no playability term); labelled in "Vì sao xấp xỉ?" in B-43. Root-cause fix tracked in B-44 / B-47 / B-49 | PR #30 |
| B-28 | `drill_decisions_session_idx` index | T-A code-review (schema.sql) |
| B-40 | `bundle.display.js` budget: verified on main (0.35 KB raw / 0.3 KB gz in bench/budgets.json; measured 0.29 / 0.25 KB 2026-12-10) | closed in FIX-1 triage (already on main) |
| B-39 | Bench noise note (hover.max / tableField near budget on a slow host): closed, no code change; re-open only if both fail with a normal `host.cpu.control` (perf F-6 tooling note stays) | closed in FIX-1 triage (not a bug) |
| FIX-1 (B-7, B-8, B-11, B-19, B-63, B-70, B-74a) | Range round-trip + strict frequencies, dead-worker restart, shipped Nash charts win, Preflop Study defaults, header/nav redesign, empty states | PR #31 |
| B-58 + B-60 + B-61 + B-65a | "Bàn của tôi" drill on the settings table (rotating button, plan preview), satellite scenarios incl. safe-vs-medium fold-AA spots and "% một ghế", PKO defaults (bountyMean, ratio warnings, PKO off for uniform stacks), call verdict copy | feat/B-58-my-table |
- Note (FIX-2): qa/scripts/b2-verify.cjs fails at `fill("NaN")` on a number input in the ICM tab (Playwright refuses it) on main too — fix the script. → in FIX-2 (QA-1; cause: `.panel.first()` no longer holds the "(N entry" text).
