# FIX-2 reviewer report (fix/backlog-bugs-2)

Scope: `git diff origin/main...HEAD -- src supabase .github tsconfig*.json package.json`, plus the test removals.
Checks run in the worktree (read-only): `npx tsc -p .` OK, `npm run typecheck:tests` OK, `vitest tests/fix2.test.ts` 20/20,
`vite build` to the scratchpad (chunk graph inspected). Probes were run from the session scratchpad with vite-node. Nothing
was written under `src/`, `tests/` or `qa/scripts/`.

## Findings

### R-1 (major): `allSeated` reads the seat count, not the payouts, so a satellite with a custom payout table counts as "everyone has a seat" — CONFIRMED
- **Where:** `src/lib/tournament.ts:384-385`, via `paidCount` at `:375-376`. It is used by `lib/drill.ts:149`,
  `lib/drillTable.ts:75`, `lib/study.ts:93-98`, `DrillTab.tsx:79`, `StudyTab.tsx:163`, `IcmTab.tsx:267` and
  `TournamentSettingsDrawer.tsx:300`.
- **What's wrong:** for a satellite, `paidCount` returns `s.seats` whenever the seat count is valid, whatever the payout
  table is. The drawer offers "Tự nhập (dán bảng)" for satellites: the filter at `TournamentSettingsDrawer.tsx:260` is
  `|| id === 'custom'`. `setPayoutPreset` keeps `seats` for satellites (`tournament.ts:469`). `validateSettings` checks
  that the table length equals the seat count only for the `satellite` preset (`:574`). The rule's premise, that every
  prize is equal, therefore does not hold.
- **Repro (probe):** I built `withEventType(defaultSettings(), 'satellite')`, which gives 100 seats, then applied
  `withCustomPayouts(s, [0.5, 0.3, 0.2])` and set `playersLeft: 9`. The result is
  `paidCount = 100, allSeated = true`. `studyGames(s, {mode:'icm'}, 'icm')` then returns `mode chipEV, compare none`.
- **Failure scenario:** a user models a satellite whose payouts are 3 unequal places (or seats plus cash), with 9 players
  left. Several things break:
  - Study disables ICM and silently solves chipEV.
  - The drill blocks every stage with "ICM không áp dụng".
  - "Bàn của tôi" refuses the table.
  - The ICM tab and the drawer claim that every action has the same $EV, while the actual payouts are steep.
  - The message itself is wrong: it says "(9) đều có ghế (100)" against a 3-place table.
- **Fix:** base the rule on the payouts that are actually used. For example:
  `s.eventType === 'satellite' && s.playersLeft <= s.payouts.length && s.payouts.slice(0, s.playersLeft).every((p) => p === s.payouts[0])`.
  Alternatively, require `s.payoutPreset === 'satellite'`. Build `allSeatedMsg` from the same count. Add a regression
  test: satellite + custom `[0.5, 0.3, 0.2]` + 9 left → `false`.

### R-2 (minor): Push/Fold "Nhiều người (theo thiết lập giải)" does not apply the one `allSeated` rule — CONFIRMED (by reading)
- **Where:** `src/components/MultiPushFold.tsx:106`. `allSeated` is used in only 7 files (see R-1); MultiPushFold is not
  one of them.
- **Failure scenario:** with settings where everyone left has a seat (satellite, ITM, 10 seats, 10 left), Study shows
  "ICM không áp dụng" and forces chipEV. The Push/Fold multi tab still offers ICM and solves a game in which every action
  has the same $EV. That game converges to an arbitrary strategy, and the tab shows no warning.
- **Fix:** in MultiPushFold, disable the ICM option and add the `allSeatedMsg` warning, as in Study. Or log it as a
  follow-up if it is out of the FIX-2 scope (the spec's file list omits it, but the user story says "one rule").

### R-3 (minor): the worst-list cut-off `>` EV_TIE_BB does not match `gradeOf`'s `>=` — CONFIRMED (by reading)
- **Where:** `src/lib/drillReport.ts:171` (`r.ev_loss_bb > EV_TIE_BB`) against `src/lib/drill.ts:527-528`. With
  `GRADE_LIMITS.correct = EV_TIE_BB`, `gradeOf(EV_TIE_BB, 0) === 'inaccuracy'` (tests/drill.test.ts).
- **Failure scenario:** a real, non-timeout Inaccuracy that loses exactly 0.05bb is dropped from "lỗi nặng nhất". The
  stats line counts it as an Inaccuracy, but the empty message says no mistake lost more than 0.05bb. Records are
  `round6`-ed, so a loss in [0.0499995, 0.0500005) hits this. That is rare, but the filter is meant for timeout-floor
  records, and those are always < EV_TIE_BB.
- **Fix:** use `r.ev_loss_bb >= EV_TIE_BB`, which still excludes every floored timeout, and word the empty message as
  "từ {EV_TIE_BB}bb trở lên". Alternatively, filter only `isTimeout(r) && loss < EV_TIE_BB`.

### R-4 (minor): the new empty-history CTA shows while a signed-in history is loading or has failed to load — CONFIRMED (by reading)
- **Where:** `src/components/DrillTab.tsx:614-622` and `loadHistory` at `:173` (`rows: []` until the DB answers;
  `rows` stays `[]` on error).
- **Failure scenario:** a signed-in user with hundreds of saved decisions opens the Trainer tab. Until
  `loadDrillDecisions` resolves, the panel reads "Chưa có quyết định nào. Chơi tay đầu tiên". On a network error the
  CTA appears next to "Không tải được lịch sử". The text was already there before FIX-2, but the B-74b CTA makes the
  wrong state more prominent.
- **Fix:** add a `loading` flag to `historyStore`. Show "Đang tải…" while it is set, and drop the CTA when `err` is set.

### R-5 (minor): the CTA focuses a start button that may be disabled — CONFIRMED (by reading)
- **Where:** `src/components/DrillTab.tsx:618-621`, `.dr-start` at `:285` (`disabled={blockedStart}`).
- **Failure scenario:** the config has errors (for example the new B-23 `allSeated` error). "Chơi tay đầu tiên" scrolls
  to the button, but `focus()` on a disabled button does nothing, so a keyboard user's focus stays on the link and
  nothing explains why.
- **Fix:** when the start button is disabled, focus the first error, or the "Giai đoạn" select (`stageRef`).

### R-6 (minor): paste-box state edge cases (B-16) — PLAUSIBLE
- **Where:** `src/components/TournamentSettingsDrawer.tsx:116`, `:124-130` and `:252-257`.
- **(a) Edited, then cleared:** custom started from a table of more than 1,000 rows (the box is empty and the hint is
  shown). If the user types one character and deletes it, `PASTE_EMPTY` blocks Lưu. The current long table is still
  valid and the hint has disappeared, so the only ways out are Cancel or picking a preset, which loses the table. This
  matches the spec ("after the box held text"), but consider keeping Lưu enabled, or restoring the hint, when the box
  goes back to empty and `paste` was initially `''`.
- **(b) Timer race (predates FIX-2, same state machine):** a paste longer than `IMMEDIATE_PARSE_CHARS` is parsed after
  200 ms. If a preset is chosen inside that window, the select handler resets `paste` and `pasteMsg` but does not clear
  `pasteTimer`. The timer then fires `parsePaste(oldText)`, which calls `withCustomPayouts` and flips the preset back to
  custom with an empty box. Fix: `window.clearTimeout(pasteTimer.current)` in the preset `onChange`.

### R-7 (minor): the test removals also dropped coverage of kept code — CONFIRMED
Each removed test exercised deleted code (`grade`, `dealCards`, `boundaryClasses`, `OPEN_SIZE`, `RFI_*`), matching the
spec table. Two removed cases, however, were the only checks of behaviour that FIX-2 keeps:
- `tests/verify-round1.test.ts` (removed "empty and full ranges have no boundary…" and "every class can be dealt from
  the boundary pool"):
  - they checked that `isNearBoundary` is false for every class of an empty or full range, and true for all 169 classes
    of a checkerboard;
  - they checked that `dealWeighted`'s uniform path returns two distinct valid cards.
- `tests/round1-fixes.test.ts` (removed "deals about half…"): it checked that `dealWeighted(classes, 0.5)` draws hard
  hands at about 0.5 + 0.5·base.
- `tests/drill.test.ts:140-150` still covers `dealHand` at share 1 and 0. No test covers `dealWeighted([], share > 0)`,
  i.e. the `classes.length &&` guard, or the isNearBoundary properties on empty, full and checkerboard ranges.
- **Fix:** re-add these as `isNearBoundary` / `dealWeighted` tests on `emptyRange()`, a full range and a checkerboard.
  Each is a few lines and uses no preset.
- The other test edits are B-10 arity and cast fixes with unchanged assertions: the `gradeOf` 3rd argument, `ownAvg` 2nd
  argument, a `dealPremium` cast and a `table!` non-null assertion. That matches B-10 AC 2.

### R-8 (nit): dead leftovers of the cash removal — CONFIRMED
- `src/components/NashChart.tsx:191-194`: the JSDoc of the deleted `ChartPlaceholder` ("Greyed 13×13 grid…") now sits
  on `interface PanelProps`. Delete it.
- `src/styles.css:68`: `.severe { font-weight: bold; }` was used only by the removed RFI verdict note; no `severe`
  class is left in `src/`. Delete it.
- `src/components/RangesTab.tsx:8`: `new Array(169).fill(0)` could be `emptyRange()` from `lib/hands`. Optional.

## Verified OK (no finding)
- **Cash removal:**
  - No `drill_results` / `drill_stats` / `saveDrill` / `drillStats` / `dealCards` / `grade(` / `RFI_RANGES` /
    `OPEN_SIZE` / `presets'` in `src` or `tests`.
  - `currentUserId` was removed with no remaining caller.
  - `Card`, `keys`, `useSettingsDialogOpen` and `RangeGrid` are still used elsewhere.
  - No `r` key handler remains.
  - The removed `modeStore` was in-memory only (no localStorage key to migrate).
  - `git diff origin/main -- supabase/` is empty.
- **`allSeated` call sites (apart from R-1 / R-2):**
  - The drill config uses `drillStageSettings`, so PKO on gives a PKO event and no error.
  - Table mode is checked in `tablePlan`, not through `drillConfigErrors`, so the drill-stage presets cannot cause a
    false positive there.
  - Study falls back to chipEV through the effective `sp.choice`; the stored choice is kept for when the settings
    change.
  - The ICM tab uses the form's players left.
  - The drawer shows a warning only.
- **B-64:**
  - Every member of a merged group gets the same `groupEach`: `rest·raw.groupEach[gi]/wSum`, and `raw.groupEach` is
    per merged group.
  - `groupMerge` (= `raw.groupOf`) indexes the same groups the UI passes in (`groupList` does not reorder).
  - `fieldRows` skips empty groups, computes the chip-weighted mean and sums chip shares correctly.
  - Probe on a 1,000-entry GG payout with 8 seats (12–80bb) and a realistic field at 40bb, at 200, 352 and 600 left:
    groups 1+2 merge at 352 and 600; the displayed $EV is monotone in stack; Σ = paid pool to 1e-9.
- **B-21 / B-69:**
  - `titleStack` uses `effectiveStack`, and `perSeat` comes from the effective stack source.
  - The reasons are added only for BB-on-open and position-0-on-call, and only when auto.
- **F-3:**
  - In the build, `drillTable-*.js` and `drillTableSpot-*.js` appear only in `__vite__mapDeps` preload lists of dynamic
    imports, never as static imports of DrillTab or DrillRun.
  - `memoImport` resets on rejection, so after a failed chunk load "Thử lại" retries; the error goes through `errorOf`
    with `retry: true`.
  - The abort and generation checks after the await are intact.
  - Wart: a 162 B `drillTable-*.css` is still preloaded with DrillRun.
- **B-10:**
  - `tsconfig.tests.json` extends the production config and only adds `tests` and Node types.
  - The production `tsconfig.json` and the build are unchanged.
  - `@types/node` 22.20.8 is locked.
  - The CI step runs after `tsc -p .`.
- **B-17:** `pctShare` triggers only for a positive share below 0.005% at 2 decimals; it never triggers at 1 decimal.
