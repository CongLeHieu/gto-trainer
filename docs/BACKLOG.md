# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### Parallel package FIX-1 (fix/backlog-bugs-1) — SHIPPED (see Done)

**Why now.** The user asked to fix every remaining known bug and then continue the plan. The bug, polish and chore items are
split into two packages:
- **FIX-1** runs now, in parallel with "Bàn của tôi" (feat/B-58-my-table). It touches no file that B-58 touches.
- **FIX-2** runs right after B-58 merges and takes every bug item that shares files with B-58.

Feature-sized items go to the feature packages, and product questions get a recommended default.

**B-58 file set (FIX-1 must not edit these).**
- **lib:** `drill.ts`, `drillTable.ts` (new), `drillReport.ts`, `drillExplain.ts`, `study.ts`, `worker.ts`,
  `tournament.ts`, `pushfoldMulti.ts`.
- **components:** `DrillTab.tsx`, `DrillTable.tsx` (new), `DrillRun.tsx`, `DrillFeedback.tsx`, `SessionReport.tsx`,
  `MultiPushFold.tsx`, `SolverTab.tsx`, `StudyTab.tsx`, `IcmTab.tsx`, `TournamentSettingsDrawer.tsx`.
- **tests:** `ta-edge`, `b6-fix`, the `drillPko` / `defaultDrillConfig` shape tests, and 4 new test files.
- **QA:** `qa/scripts/smoke.cjs` (drill, push/fold and ICM sections), `ux1-tester.cjs`, `b58-tester.cjs` (new).
- **bench:** `bench/budgets.json`.

`docs/BACKLOG.md` is edited by both branches. Whichever merges second keeps both "## Next" sub-sections and both sets of
Open / Done row changes; the conflict is text only.

#### Classification of every open bug / polish / chore item

Each row gives the package, a one-line fix approach and the files it touches. "B-58 file" means the item must wait for
FIX-2.

| ID | Package | Fix approach (one line) | Files |
|---|---|---|---|
| B-7 | **FIX-1** | `rangeToString`: a frequency that rounds to 0.00 at 2 decimals is written with 4 decimals (floor 0.0001), so it survives re-import | `lib/hands.ts`, tests |
| B-8 | **FIX-1** | `parseFreq` accepts only plain decimals (`/^(\d+(\.\d*)?\|\.\d+)$/`, optional `%`): rejects `0x1`, `0b1`, `1e0`, `Infinity` | `lib/hands.ts`, tests |
| B-10 | FIX-2 | `tsconfig.tests.json` (src + tests, `@types/node`) plus a `typecheck:tests` step in CI. Today 43 errors: 21 stale 3-arg `gradeOf` calls in drill tests, `node:fs` types, implicit any. It edits drill test files B-58 changes, and after B-58 it also gates B-58's 4 new test files | `tsconfig.tests.json`, `package.json`, `.github/workflows/ci.yml`, ~11 test files |
| B-11 | **FIX-1** | `workerClient`: on `onerror` / `onmessageerror`, terminate and drop the worker (`stop()`) after failing pending requests, so the next request spawns a fresh one. Messages from a replaced worker are ignored | `lib/workerClient.ts`, tests |
| B-16 | FIX-2 | Drawer: clearing the payout paste box reverts to the preset payouts (or shows "Dán bảng trả thưởng hoặc chọn preset"), so Save never keeps a stale custom table silently (B-58 file) | `TournamentSettingsDrawer.tsx` |
| B-17 | FIX-2 | Payout preview shows `<0.01%` for a positive share below 0.005% (B-58 file) | `TournamentSettingsDrawer.tsx` (+ `lib/format.ts` helper) |
| B-19 | **FIX-1** | `storedCharts` ignores keys of shipped setups, and `storeChart` neither stores nor keeps them (pruned on the next write). Shipped charts always win. Storage tests use a non-shipped ante | `lib/chartStorage.ts`, `lib/nashChart.ts` (`SHIPPED_KEYS`), `tests/b4-fix` / `b4-simplify` storage cases |
| B-20 | FIX-2 | Study: when seats ≥ players left, show "ICM không áp dụng (mọi người đều có ghế)" and make `reportDiff` respect the EV-neutral band; the drawer warns. Re-check after B-60 | `lib/study.ts`, `StudyTab.tsx`, drawer |
| B-21 | FIX-2 | Study call-node title uses the effective stack (min(hero, shover)) with per-seat stacks, and the hero stack in brackets | `lib/study.ts` (`nodeTitle`), `StudyTab.tsx` |
| B-22 | Feature package "drill realism + speed" (with B-59) | Parallel ICM payoffs across the chart-worker pool, or a pre-solved spot pool in IndexedDB; bench a 1 s answer cadence | `worker.ts`, `drill.ts`, `DrillRun.tsx`, bench |
| B-23 | FIX-2 (verify first) | Satellite stage where everyone left has a seat: blocked in the drill generator. B-60 may already remove it, so verify on B-58's `generateSpot` first | `lib/drill.ts` |
| B-24 | Feature package (with B-59) | `drill_decisions` retention (newest 5k per user, SQL function + trigger), compact `spot`, modulepreload of the drill chunk. It ships with B-59's schema change (one migration) | `supabase/schema.sql`, `lib/db.ts`, `vite.config.ts` |
| B-25 | Feature package (with B-22) | Shared-cache admission policy in the worker; merge the drill / study branches. Same code as B-22's worker change | `lib/worker.ts`, `compute.ts` |
| B-32 | Feature package (with B-59) | Running aggregates, a per-level policy object, a replay queue, debounced storage. The policy object is what B-59's stage progression needs | `drill*.ts`, `DrillTab/DrillRun` |
| B-63 | **FIX-1** | Preflop Study facing nodes: a UTG hero (settings or carried from RFI), which cannot face an open, becomes the BB instead of being clamped to UTG+1 vs UTG. The auto opener for "Gặp open all-in" is the SB when the hero is the BB. Plus the P3-1b P-6 footer copy | `lib/preflopStudy.ts`, `PreflopStudy.tsx`, tests, smoke (preflop section) |
| B-64 | FIX-2 | ICM tab: show merged outside-table field groups as one row, "gộp (xấp xỉ)", so $EV stays monotone in stack (PC light) | `IcmTab.tsx` (B-58 file), `lib/icm.ts` |
| B-65(b) | FIX-2 | The RNG "tay hỗn hợp" line only when the class is mixed (frequency in 10–90%) | `lib/drillExplain.ts`, `DrillFeedback.tsx` |
| B-65(c) | FIX-2 | A timeout with 0.00bb loss is not listed among "lỗi nặng nhất" (filter `lossBb > EV_TIE_BB`). Also fix the T-5 flaky tb-tester case on a deterministic spot | `lib/drillReport.ts`, `SessionReport.tsx`, `qa/scripts/tb-tester.cjs` |
| B-67 | **Needs product decision** | **Recommended default:** keep the code and move "Preflop RFI (cash, cũ)" and the Ranges 6-max 100bb cash presets behind one collapsed "Chế độ cũ (cash 100bb)" disclosure. Keep HU push/fold, relabelled "HU push/fold (không ante, tham khảo)". No deletion. Smoke keeps selecting the RFI button after opening the disclosure. Do it in FIX-2 if the user agrees | `TrainerTab.tsx`, `DrillTab.tsx`, `RangesTab.tsx`, `SolverTab.tsx`, smoke |
| B-69 | FIX-2 | Study "Theo thiết lập": when the open-shove node moves the hero off the settings seat, say why ("BB không open-shove → SB") and show the effective stack (with B-21) | `lib/study.ts` (`settingsHeroLabel`), `StudyTab.tsx` |
| B-70 | **FIX-1** | Header redesign: one-line scrollable tab strip, compact brand, ellipsised settings chip, login popover, status message that does not move the layout; mobile header ≤ 112px | `App.tsx`, `Auth.tsx`, `TournamentSettings.tsx` (button + status only), `styles.css` (header block) |
| B-71 | FIX-2 | Copy pass (one term per concept; "Solve" → "Tính Nash" / "Giải"; session-report verbs; one "xấp xỉ" disclosure; tab names) with a QA selector sweep. "Solve" lives in `MultiPushFold`, `SolverTab`, `StudyTab` (B-58 files) and `PreflopStudy`; a partial rename would leave mixed copy, so it stays whole. Exception: the P-6 footer copy is in FIX-1 | many components + ~15 `qa/scripts` |
| B-72 | Feature package UX-2 (with B-73 `HandGrid`) | Roving tabindex + arrow keys implemented once in the shared `HandGrid`. Doing it before B-73 means 4 grid implementations | all grid components |
| B-74 | **Split: FIX-1 (a) / FIX-2 (b)** | (a) Equity rows show "—" plus an empty bar before computing; Ranges "Chưa có range đã lưu" and a title on the disabled "Lưu"; Nash chart greyed placeholder grid before "Tính chart". (b) Push/Fold multi + HU placeholder grids, drill empty-history CTA, `DrillModes` locked-toggle explanation | (a) `EquityTab.tsx`, `RangesTab.tsx`, `NashChart.tsx`, `styles.css`; (b) B-58 files |
| Dependabot (9 stale branches) | **Close / delete branches (ops, no PR)** | The 4 `github_actions/*` bumps are already on main (`checkout@v7`, `setup-node@v7`, `upload-artifact@v7`, `codeql-action@v4`). The 5 `npm_and_yarn/*` branches are all **majors**: react 19, react-dom 19, typescript 7, vite 8, vitest 5. Config ignores majors, so these predate the rule and none is CI-safe. `npm outdated` shows no pending minor/patch update, so none goes in FIX-1. The orchestrator deletes the 9 branches (with the user's OK; there are no open PRs). Majors → B-79 / B-80 | — |
| B-79 (new) | Chore package "toolchain majors" | vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 in one dedicated PR. `npm audit` (dev only) shows 6 findings: tinypool ×2 critical (via vitest), esbuild / vite moderate. `npm audit --omit=dev` = 0, so production is unaffected. Note: `npm run bench` / `build:preflop` call `node_modules/vite-node/vite-node.mjs`, which vitest 5 no longer brings, so switch to `npx vite-node` or `tsx` | `package.json`, lock, `vite.config.ts`, `bench/`, scripts |
| B-80 (new) | Chore package (after B-79) | React 18→19 + @types, @vercel/analytics 2, @vercel/speed-insights 2; smoke + every tester re-run | `package.json`, lock, `VercelInsights.tsx`, possibly components |

**Totals.** FIX-1: B-7, B-8, B-11, B-19, B-63 (+ P-6 copy), B-70, B-74(a). FIX-2: B-10, B-16, B-17, B-20, B-21, B-23,
B-64, B-65(b, c) + T-5, B-69, B-71, B-74(b), and B-67 if approved. Feature packages: B-22, B-24, B-25, B-32 (with B-59);
B-72 (with B-73); B-79, B-80 (toolchain). Closed: B-39, B-40.

#### Scope

| Item | What changes |
|---|---|
| B-7 + B-8 | Range string round-trip and strict frequency parsing (`lib/hands.ts`) |
| B-11 | A dead worker is replaced instead of swallowing later requests (`lib/workerClient.ts`, also used by the chart pool) |
| B-19 | Shipped Nash charts always beat a locally stored copy (`lib/chartStorage.ts`, `lib/nashChart.ts`) |
| B-63 + P3-1b P-6 | Preflop Study facing-node defaults; footer copy "khi fold tới X" |
| B-70 | Header / nav redesign (App, Auth, settings button status, header CSS) |
| B-74(a) | Empty states in Equity, Ranges and on-demand Nash chart |

Score order: B-70 (6, user-visible on every screen), B-63 (9), B-74a (6), then the low-score lib bugs. The lib bugs are
cheap and carry regression tests, so they are all in.

#### Acceptance criteria

**B-7: export keeps small frequencies (`lib/hands.ts`)**
1. `rangeToString` writes a class with frequency `f`:
   - `f ≥ 0.999`: the label only (unchanged);
   - else, if `f.toFixed(2)` is not `"0.00"`: `label:f.toFixed(2)` (unchanged, so existing tests and exports keep their
     strings);
   - else: `label:` + `max(f, 0.0001).toFixed(4)` with trailing zeros trimmed (`0.004` → `AA:0.004`, `0.00004` →
     `AA:0.0001`).
2. Round trip: for every `f` in `{0.00004, 0.004, 0.0049, 0.005, 0.25, 0.996}`, `parseRange(rangeToString(r))` keeps
   the class non-zero. The value is within 0.005 absolute for `f ≥ 0.005` and within 0.0001 for smaller `f`.
3. Update the `parseRange` doc comment ("2 decimals, 4 for frequencies below 0.005").

**B-8: strict frequencies (`lib/hands.ts`)**
4. `parseFreq` accepts only `digits[.digits]` or `.digits`, optionally followed by `%`. `0.5`, `.5`, `1`, `1.`, `50%`
   and `12.5%` are valid. These throw the existing Vietnamese `badFrequency` error: `0x1`, `0b1`, `0o1`, `1e0`, `1e-1`,
   `Infinity`, `+0.5`, `-0`, `0.5.5`, `%`, `50%%`.
5. The range bounds are unchanged: `[0, 1]`, or `[0, 100]` with `%`. `AA:0` is still accepted (it clears the class, as
   today).

**B-11: dead worker (`lib/workerClient.ts`)**
6. On `onerror` (and `onmessageerror`), the client rejects every pending request with the current message. It then
   terminates the worker and sets it to `null`. The next `request` spawns a new worker (`spawn` is called again), and that
   request settles.
7. Events from a worker that has already been replaced (a late `onmessage` / `onerror` of the old instance) are
   ignored. The handlers check `w === worker`.
8. Abort behaviour (QA B-3 F-2) is unchanged: re-sending pending requests to a fresh worker after an abort still works
   (existing tests stay green).

**B-19: shipped charts win (`lib/chartStorage.ts`)**
9. `nashChart.ts` exports `SHIPPED_KEYS: ReadonlySet<string>` (`chartKey` of each `SHIPPED_SETUPS`). `isShipped` uses
   it.
10. `storedCharts(store)(key)` returns `undefined` for a key in `SHIPPED_KEYS`, even when localStorage holds a valid
    file for it.
11. `storeChart(c)` for a shipped setup is a no-op. Any write drops shipped entries already in the list, so they no
    longer count against `STORED_CHARTS`.
12. `NashChart.tsx` needs no change (`st.charts[key] ?? stored(key)` now falls through to the shipped loader). The B-4
    storage tests that stored a shipped setup are rewritten to use a non-shipped one (6-max, BB ante 0.5bb), plus the
    new shipped-key cases.

**B-63: Preflop Study defaults (`lib/preflopStudy.ts`, `PreflopStudy.tsx`)**
13. **Facing nodes (`vsRaise`, `vsJam`).** A hero at position 0 (UTG never faces an open) becomes the **BB** (n − 1).
    This applies whether the UTG hero comes from the settings (auto, `heroFromBb === null`) or was picked on the RFI node
    and carried over. Today's clamp to "UTG+1 vs UTG" is the dogfood U-4 case, and it is gone. Any other hero is kept,
    so the settings hero is still honoured: the default settings, hero seat 1 = BTN, still give BTN vs CO.
14. **Auto opener (`openerFromBb === null`):**
    - `vsRaise`: unchanged (`defaultOpener`: BB → BTN, else the seat before the hero).
    - `vsJam` with the hero = BB: the **SB**.
    - `vsJam` with any other hero: the seat before the hero (unchanged).
    - Heads-up (n = 2): the opener is position 0, as today.
15. **Hero note.** When the shown hero differs from the requested one, a muted note next to "Vị trí hero" says
    `UTG không gặp open → BB`, built by a pure `facingHeroNote(...)` in `preflopStudy.ts`.
16. **Fixtures (8-max BB ante, 25bb).**
    - RFI with hero UTG picked, then "Gặp open raise" → title `BB vs BTN open 2bb — 25bb`.
    - Then "Gặp open all-in" → BB vs SB. The SB jam range on the shipped grid is non-empty, so the "tình huống hiếm"
      notice is not shown.
    - Default settings (BTN hero) + "Gặp open raise" → BTN vs CO (unchanged).
17. **P3-1b P-6 copy.** `gridFooterText` and the on-demand footer read `… bb / khi fold tới {opener} …` instead of
    `/ lượt tới {opener}`. Update `tests/p3-grid.test.ts` (2 assertions), smoke line ~550, and the regexes in
    `qa/scripts/p3-tester.cjs` / `p3b-tester.cjs`.

**B-70: header / nav (`App.tsx`, `Auth.tsx`, `TournamentSettings.tsx` button + status only, `styles.css` header block)**
18. **Phone, 390×844, default local mode:**
    - The header's bounding box is **≤ 112px** tall (today 298px).
    - The 6 tabs sit on one line in a horizontally scrollable strip (`overflow-x: auto`, no wrap; `scrollWidth` may
      exceed the width, the page's must not).
    - The active tab is scrolled into view on change.
19. **Desktop, 1280×800:** the header is one row and the nav does not wrap (all 6 tab buttons share one `offsetTop`).
    The header is ≤ 64px tall.
20. **Header height is unchanged (Δ = 0px) when the "Đã lưu trên máy này" status appears after a settings save.**
    - The status is an absolutely positioned toast inside `header`: `span.small.ok`, `role="status"`, hidden after 6 s
      or on the next click.
    - It keeps the selector `header span.small.ok` (b1-tester).
21. **Login popover.**
    - Signed out with Supabase: one "Đăng nhập" button (`aria-expanded`, `aria-controls`) toggles a popover that holds
      the existing form (`#auth-email`, its `<label>`, "Đăng nhập" submit, message).
    - The form stays in the DOM (`hidden` when closed), so `header input[type=email]` and `getByLabel('Email')` still
      resolve (ux1-tester).
    - Esc and outside clicks close the popover; focus returns to the button.
    - Signed in: the email is truncated with an ellipsis (`title` = full email) + "Đăng xuất".
    - Local mode: the chip reads "Local mode" (`title` = "chưa cấu hình Supabase"), so `header` text still matches
      `/Local mode|Đăng nhập|Đăng xuất/`.
22. **Settings chip.** `button.settings-btn` keeps its full `summarize()` text as textContent (tournament-settings.cjs
    matches it). On phones it is shown with `max-width` + `text-overflow: ellipsis`, with `title` = the full text.
    `summarize` (in `tournament.ts`, a B-58 file) is NOT changed.
23. **No change to tab names, tab order, the skip link or `nav[aria-label="Mục chính"]`.** The `aria-current` and the
    B-54 focus ring on every header control stay. Header tap targets are ≥ 40px tall on coarse pointers.
24. **Brand.** `h1` "♠ GTO Trainer" is kept as text (B-75 decides the brand). On phones, ≤ 560px, it is a smaller
    font, not hidden.

**B-74(a): empty states (`EquityTab.tsx`, `RangesTab.tsx`, `NashChart.tsx`)**
25. **Equity.**
    - Each player row shows "—" in `.eq` until a result exists.
    - A thin bar (`.eq-bar`, width = equity %) appears with the result; before that it is empty, with no layout jump.
    - A muted hint "Nhập bài / range rồi bấm Tính equity" shows when there is no result and no error.
26. **Ranges.** When signed in with no saved range: "Chưa có range đã lưu". The disabled "Lưu" has
    `title="Nhập tên range để lưu"`.
27. **Nash chart.**
    - When the setup is not shipped and not computed, a greyed 13×13 placeholder grid renders below "Tính chart":
      `.nc-placeholder`, `aria-hidden="true"`, hand labels only, NOT `.nc-grid`, so smoke's `.nc-grid` waits keep their
      meaning.
    - Its caption reads "Chart sẽ hiện ở đây sau khi tính (≈ N giây)".
    - Shipped setups never show it.

#### UI notes
- Vietnamese copy. Colours come from tokens only (docs/DESIGN-TOKENS.md); no new hex.
- The header CSS lives in the existing header block at the top of `styles.css` (lines ~20–22) plus one new block right
  after it, **not at the end of the file**, so it does not collide with B-58's additions.
- The popover is a positioned `div` inside `header` (no portal) with `z-index` above the sticky drawer footer.
- Tab strip on phones:
  - `scroll-snap-type: x proximity`;
  - a right-edge fade (mask gradient) as the "more tabs" hint;
  - `scrollIntoView({ inline: 'nearest', block: 'nearest' })` on tab change, which must not scroll the page vertically.
- Keep `.kbd` hiding and the UX-1 coarse-pointer rules.

#### Poker / maths notes and assumptions
- B-63 changes defaults only. A position that cannot face an open is replaced by the most-studied node (BB vs BTN,
  BB vs SB jam), not by the rarest one. Solver output is untouched, and the "tình huống hiếm" notice stays for nodes a user picks.
- B-7: exporting 0.004 as `0.004` is still a lossy, approximate representation. That is fine: ranges are study aids,
  not solver files.
- B-19: shipped and on-demand charts are solved to the same target (AC of B-4), so preferring the shipped file changes
  no number. It removes the stale-file risk after a regenerated shipped chart.

#### Test plan
- **New `tests/fix1.test.ts` (vitest, node):**
  - B-7: the round-trip table (AC 2) and the exact strings (AC 1).
  - B-8: the valid / invalid lists (AC 4, 5).
  - B-11: a `FakeWorker` (records `postMessage`, exposes `fireError()`, `reply(id, result)`, counts `terminate`):
    - request A in flight + `fireError()` → A rejects with "Worker lỗi…", `terminate` was called once;
    - request B then → `spawn` count 2, B resolves when the new fake replies;
    - a late reply / error from the old fake changes nothing.
  - B-19: a memory `KeyValueStore`:
    - a shipped key stored by hand → `storedCharts()(key) === undefined`;
    - `storeChart` of a shipped chart leaves storage unchanged;
    - a write after a hand-stored shipped entry drops it;
    - non-shipped keys behave as before.
  - B-63: `preflopNode` for n = 8:
    - hero UTG, auto or picked → BB vs BTN (vsRaise) / BB vs SB (vsJam);
    - BTN → BTN vs CO;
    - CO → CO vs HJ.
    Also n = 2 and n = 3, and the `facingHeroNote` text.
  - P-6: `gridFooterText` strings.
- **Updated tests (note each in the QA report):** `tests/p3-grid.test.ts` footer strings; the `tests/b4-fix.test.ts` /
  `b4-simplify.test.ts` storage cases moved to a non-shipped setup (AC 12).
- **`qa/scripts/smoke.cjs` (CI).** Edits ONLY in the header block (lines ~23–25) and the Preflop 15–60bb section
  (~541–592); none in the drill, push/fold, Nash chart or ICM sections.
  - Header (in a 390×844 context opened and closed right after the first page load):
    `header` height ≤ 112, `document.documentElement.scrollWidth ≤ 390`, nav buttons share one `offsetTop`.
  - Desktop: nav buttons share one `offsetTop`.
  - Preflop: the footer regex `/ lượt tới BTN` → `/ khi fold tới BTN`. Smoke already selects BB / BTN explicitly, so
    the B-63 defaults are covered by vitest and `fix1-tester.cjs`, not smoke.
- **New `qa/scripts/fix1-tester.cjs`** (Playwright, port 4173, desktop 1280×800 + phone 390×844):
  1. Header heights (AC 18, 19). Open the drawer, Lưu, measure the header before / after the status (Δ = 0, AC 20); the
     status disappears after 6 s.
  2. Tab strip: click each of the 6 tabs on the phone; the active one is fully inside the strip's visible box, and
     `window.scrollY` is unchanged.
  3. Login popover in a build with a fake `VITE_SUPABASE_URL` (or skip with a note in local mode): toggle, Esc,
     focus-return, `getByLabel('Email')` count 1.
  4. Tab through the header: every control has a ≥ 2px ring (reuse the ux1-tester helper).
  5. Equity: "—" before compute; bars after; the hint disappears.
  6. Ranges (local mode, no saved list): the "Lưu" title is checked only when signed in, otherwise skipped with a note.
  7. Nash chart: pick ante "BB 0.5bb" (non-shipped) → `.nc-placeholder` with 169 cells, no `.nc-grid`. Pick a shipped
     ante → no placeholder.
  8. Preflop: the B-63 fixtures (AC 16) at 25bb, and the note text (AC 15).
  9. Console: no errors on any tab, at both sizes.
- **Re-run and keep green:** `smoke.cjs`, `ux1-tester.cjs` (header Tab rings, email label), `tournament-settings.cjs`
  (chip text), `b1-tester.cjs` (status selector), `b4-tester.cjs` (charts), `p3-tester.cjs` / `p3b-tester.cjs` (footer
  regex updated).

#### Budgets
- **No new chunk.** `bundle.index.js` ≤ 200 KB raw / 65 KB gz. It is 186.45 / 63.00 KB today, and B-58 also adds to
  it. FIX-1's share is ≤ +1.5 KB raw / +0.6 KB gz; report the measured delta.
- **CSS.** `bundle.index.css` ≤ 13 KB raw / 3.8 KB gz (11.55 / 3.39 today).
- **Lazy chunks.** `bundle.NashChart.js`, `bundle.EquityTab` (if split) and the preflop chunk each grow ≤ +0.5 KB gz.
- **Interaction.**
  - Tab switch long task < 50 ms.
  - `app.nashChart.hover.max` ≤ 25 ms (unchanged; the placeholder is not interactive).
  - No layout shift from the header status (CLS contribution 0).
- **Perf hand-off.** Run `npm run bench`. No `bench/budgets.json` edit in FIX-1 (B-58 owns that file in this cycle).
  If a budget needs a change, the perf engineer writes it into the QA report for FIX-2.

#### Estimated size

| Area | Lines |
|---|---|
| `lib/hands.ts` (B-7, B-8) | ~20 |
| `lib/workerClient.ts` (B-11) | ~15 |
| `lib/chartStorage.ts` + `nashChart.ts` (B-19) | ~15 |
| `lib/preflopStudy.ts` + `PreflopStudy.tsx` (B-63, P-6) | ~45 |
| `App.tsx`, `Auth.tsx`, `TournamentSettings.tsx`, `styles.css` (B-70) | ~170 |
| `EquityTab.tsx`, `RangesTab.tsx`, `NashChart.tsx`, CSS (B-74a) | ~70 |
| `tests/fix1.test.ts` + updated tests | ~260 |
| `fix1-tester.cjs` + smoke / p3 tester regexes | ~230 |
| **Total** | **≈ 825** |

#### Out of scope
- Everything marked FIX-2 or feature package in the table above.
- `summarize()` wording, because `tournament.ts` is a B-58 file.
- Tab renames (B-71).
- Dependency majors (B-79 / B-80).
- Deleting the stale Dependabot branches: an ops step for the orchestrator, outside this PR.

#### FIX-2 outline (fix/backlog-bugs-2, after B-58 merges)
- **Scope:**
  - Drawer: B-16, B-17.
  - Study: B-20, B-21, B-69.
  - B-23: verify against B-60 first, then fix or close.
  - B-64: ICM merged-group rows, PC light.
  - B-65(b, c) + tb-tester T-5.
  - B-74(b): Push/Fold multi + HU placeholder grids, drill empty-history CTA, `DrillModes` lock explanation.
  - B-10: test typecheck in CI, including B-58's new tests and the stale `gradeOf` calls.
  - B-71: the whole copy pass with the QA selector sweep across ~15 scripts.
  - B-67: only if the user approves the recommended default.
- **Estimate:** ≈ 950 lines (B-71 ≈ 350, mostly QA selectors).
- **Fallback:** if B-67 is approved and the total passes ~1,100, B-71 becomes its own package right after FIX-2.
- **Budgets:** same as FIX-1. Apply any budget change the FIX-1 perf review asked for.
- **Result:** after FIX-2, no open item of type bug / polish / chore remains, except the ones folded into feature
  packages (B-22, B-24, B-25, B-32, B-72).

#### Order after FIX-2
1. **B-59 + B-22 "drill realism + speed"**, with B-24 (retention + modulepreload, one migration with the
   `drill_decisions_stage_check` change), B-25 (worker cache policy, same code as B-22) and B-32 (the level policy
   object needed by the stage progression). It reuses `drawFieldStacks` / `pushFoldNodeOk` from B-58. PC is needed for
   the mid-stage model.
   - Can run in parallel with B-79 (toolchain majors: `package.json` / lock / config / bench scripts only).
2. **Phase 3 batch 2: B-44.** It includes poker-critic P-5 / P-3 from the P3-1a deferrals. B-80 (React 19) can run in
   parallel.
3. **Phase 3 batch 3: B-45.**
4. **T-7** (tournament run mode), then **T-9** (spot builder / custom drills).
5. **UX-2 (B-73 HandGrid + B-72 a11y II)** and B-66 / B-75 are scheduled by score between these; B-75 needs the user to
   approve the name and logo.

### Package "Bàn của tôi" (feat/B-58-my-table): B-58 + B-60 + B-61 + B-65(a)

**Scope.**
- **What it is:** drill on the settings' own table (B-58), with the two content fixes that share its rules: realistic satellite scenarios
  (B-60) and honest PKO defaults (B-61). Also the B-65(a) copy fix ("cần X% → không đủ" on a tie).
- **Chosen by the user.** The estimate is ≈ 1,400 changed lines (table at the end), above the usual ~600 for one cycle. This is
  a deliberate exception: the three items share one node-validity rule, one dealing change and one record format, and
  splitting them would mean touching `generateSpot`, the replay rebuild and the record format twice.
- **B-59 (mid stage + realistic field) is NOT included.** It needs a DB check-constraint change (`drill_decisions_stage_check`),
  level progression and copy, about +450 lines, so it would take the package near 1,900. It is the next package and can reuse
  `drawFieldStacks` and `pushFoldNodeOk` from this one.
- **No DB schema change.** New record data goes into the `spot` jsonb (≤ 4,000 bytes, checked).
- **Inputs:** `qa/reports/dogfood-2026-12-10/poker-critic.md` §B-58, §B-60, §B-61, §B-65(a); `player.md` U-1, U-2, U-3, U-8, U-15.

**Where the spec departs from the poker-critic (PC) report, and why.**
1. **Open-node rule.** PC: "effective stack ≤ 20bb" (hero ≤ 20bb *or* effective ≤ 20bb). Here: the shover's own stack must
   also be ≤ 20bb, **except from BTN / SB** when every seat behind is ≤ 20bb.
   - Why: the user asked for "shover ≤ 20bb". A deep stack open-shoving from UTG–CO into several players is the same
     artefact PC measured for a 60bb UTG (82–100% shoves).
   - BTN / SB stay allowed because the shove risks only the effective stack against one or two short blinds. This keeps PC's
     satellite "safe seat steals from BTN / SB" node.
2. **"All-pure" nodes.** The literal rule ("skip when the solver is ≥ 99.5% pure for every class") would skip almost every
   push/fold node, because Nash push/fold is pure for nearly every class. It would also skip the satellite "fold AA" call
   nodes (call 0% with every hand), which PC names as *the* satellite lesson (10 of 18 call nodes).
   - Here: skip a node when **every class plays ≥ 99.5%** ("shove / call any two": no decision). Also skip it when **every
     class folds ≥ 99.5% in chipEV**.
   - **All-fold nodes under ICM are kept**, together with the premium dealing below.
   - The skip applies only to the new generators (Bàn của tôi and the satellite scenario). The random drill is unchanged:
     its tiny-stack all-shove spots are Cấp 1 material, and skipping them would add NO_SPOT retries and first-spot latency.
3. **Own-average bb unit outside satellites.** PC also wants it "whenever heroChip ÷ ownAverage < 0.3". It is included: one
   condition, and it only bites on near-locked stacks.
4. **"Bàn PKO mẫu" (one-click sample PKO table).** It would write to the user's saved settings. It is deferred to B-76 and is
   not needed to fix U-2 once uniform-stack PKO is off.

**User stories.**
- As an MTT grinder at a final table, I enter my 8 stacks, bounties, my seat and the button in Thiết lập giải. The drill then
  deals spots from **that exact table**: my seat, my opponents' stacks and bounties, the real payouts and players left. It tells
  me which seats are too deep for push/fold, and why.
- As a satellite player on the bubble, I sometimes have a big or safe stack. The drill then shows me spots where folding AA is
  right, and reports my losses in "% of a seat", not in absurd bb numbers.
- As a recreational player, the default PKO push/fold chart no longer tells me to shove any two cards from UTG.
- When a hand is a coin flip for the solver, the explanation does not say "không đủ" next to a "Best" grade.

#### Shared definitions (lib)
- **`PUSH_FOLD_MAX_BB = 20`** (`src/lib/drill.ts`). It equals `MAX_BB`, but it is a separate constant: B-59 may change
  `MAX_BB`, not this one.
- **`pushFoldNodeOk(stacks, node): boolean`** (action-order stacks, `drill.ts`). It replaces the `openShoveOk` call sites;
  `openShoveOk` stays exported for its tests.
  - **call node:** `stacks[opener] ≤ 20`. The effective stack is then ≤ 20 too. The hero may be deeper, e.g. a safe 45bb
    stack facing a 12bb shove.
  - **open node:** all of these must hold:
    - the effective stack (`effectiveStack`: min(hero, biggest stack behind)) is ≤ 20;
    - the hero's own stack is ≤ 20, or the hero is BTN / SB (HU: the SB);
    - for UTG–CO, the effective stack is ≤ `OPEN_SHOVE_MAX_BB` (12), as today.
  - With stacks ≤ 20bb it gives the same answer as `openShoveOk`, so the random drill is unchanged.
- **Degenerate node:** `isDegenerate(r)` (`study.ts`, next to `pickDrillNodes`).
  - every class `freq ≥ 0.995` → degenerate;
  - every class `freq ≤ 0.005` → degenerate only when `r.mode === 'chipEV'`.
  - `pickDrillNodes(candidates, report, count, skipDegenerate = false)` also skips degenerate reports when the flag is set.
  - The worker's `drill` request gets an optional `skipDegenerate?: boolean`, passed through.
- **Premium dealing (B-60, also used by B-58).**
  - `PREMIUM = {AA, KK, QQ, JJ, TT, AKs, AKo, AQs}`.
  - `playShare(r)` = the combo-weighted play frequency at the node (as `rangeSummary.pct / 100`).
  - When `r.mode === 'icm'` and `playShare(r) ≤ 0.05`, a hand is dealt from PREMIUM (combo-weighted) with probability
    `PREMIUM_SHARE = 0.5`; otherwise it is dealt as today.
  - Applies to Tự chọn and Cấp 2–4. Not Cấp 1, which deals clear hands only, and not replays.
  - A premium-dealt hand has `deal.hard = true` and its record gets `spot.prem = true`.
- **`drawFieldStacks(n, avg, rand, lo = MIN_BB, hi = 80)`:** log-normal around `avg` (σ 0.6, mean-preserving), clamped to
  [lo, hi], rounded to 0.5bb. Used for the other seats in satellite spots; B-59 reuses it.
- **`bountyMean`** moves to `src/lib/tournament.ts`. `drill.ts` re-exports it, so the existing imports and tests keep working.

#### Acceptance criteria: B-58 "Bàn của tôi"

**Config and plan (lib).**
1. **Config fields.** `DrillConfig` gains `source: 'random' | 'table'` and `rotate: boolean`.
   - `defaultDrillConfig(s)`: `source = hasSeatStacks(s) ? 'table' : 'random'`, `rotate = false`.
   - Table mode defaults to `pko = hasBounty(s.eventType)`, at every stage: with real stacks the "early PKO" problem does not
     apply.
   - A replay's config uses `source: 'random'` unless the record is a table record (AC 9).
2. **The plan.** A new pure module `src/lib/drillTable.ts` exports
   `tablePlan(settings, config, turn = 0): TablePlan`. It holds:
   - `settings`: the settings of this turn. The button is `((buttonSeat − 1 + turn) mod n) + 1` when `config.rotate`, else
     the settings' button. Hero seat, stacks, bounties, stage, players left, average stack and payouts are unchanged.
   - `game`: built by `gameFromSettings(settings, { mode, stackSource: 'settings', uniformBb: stacks[0], pko })`.
     - `mode = tableMode(config, settings)`: config `chipEV` / `icm`. With `auto`: chipEV when the settings stage is
       `early` or `mid`, else ICM. This follows PC "ICM from the bubble on"; the mid-stage ICM question is B-59.
     - `pko = config.pko && hasBounty(eventType)`.
   - `hero`: the hero's position, from `seats.indexOf(heroSeat)`.
   - `nodes`: the drillable nodes, in action order.
     - The hero's open node, if `'open'` is enabled, the hero is not the BB, and `pushFoldNodeOk` holds.
     - A call node vs each earlier position whose `pushFoldNodeOk` holds, if `'call'` is enabled.
   - `skipped: { seat, pos, stack, reason: 'deep' | 'heroDeep' | 'openDepth' }[]`: one entry per shover it excludes.
     - `deep`: the shover is > 20bb.
     - `heroDeep`: the hero's open is excluded because the hero is > 20bb at UTG–CO, or the effective stack is > 20bb.
     - `openDepth`: UTG–CO with effective stack > 12bb.
   - `errors: string[]` (Vietnamese).
     - No per-seat stacks: "Bàn của tôi cần stack từng ghế trong Thiết lập giải".
     - The settings / game errors, e.g. a stack over 100bb: "Stack trên 100bb (ghế N): push/fold không mô hình hoá được".
     - No drillable node: "Bàn này không có tình huống push/fold (người shove ≤ 20bb) cho ghế của bạn", plus
       "— thử bật Xoay button" when `rotate` is off.
3. **U-1 fixture** (unit test).
   - Settings: FT, 8-max, GG PKO; stacks `45, 12, 28, 8, 60, 19, 33, 15`; bounties `3, 1, 2, 1, 5, 1.5, 2, 1`; hero 4;
     button 2.
   - Positions: UTG = s5 60, UTG+1 = s6 19, LJ = s7 33, HJ = s8 15, CO = s1 45, BTN = s2 12, SB = s3 28, BB = s4 8 (the
     hero).
   - Turn 0: hero = BB (no open node). Nodes: call vs UTG+1, vs HJ, vs BTN. `skipped` = seats 5, 7, 1, 3, all `deep`.
     - The game's stacks are `[60, 19, 33, 15, 45, 12, 28, 8]`.
     - The game's bounty units are `[5, 1.5, 2, 1, 3, 1, 2, 1]`.
     - `game.mode` is `'icm'`, and `game.payouts.length === 8` (players left 8).
   - Turn 1 with `rotate`: button s3, hero = SB. Nodes: open SB (eff 8), calls vs s6, s8, s2.
   - Turn 2: hero = BTN. Nodes: open BTN (behind: SB 60, BB 19 → eff 8), calls vs s8 and s2.
4. **Open-rule fixture** (unit test, 6-max stacks in action order).
   - `[15, 30, 20, 45, 12, 8]`, hero BTN 45bb (behind: 12, 8): open allowed (BTN exception, eff 12).
   - Hero CO at 20bb with the BTN 45bb behind: eff 20 > 12, so excluded (`openDepth`).
   - The same table with the CO at 30bb: the CO's open is excluded (`heroDeep`).
   - Hero UTG at 15bb: excluded (`openDepth`, eff 15 > 12).
5. **Spot generation.** `generateTableSpot(settings, config, turn, rand)` returns a `DrillSpot`:
   - `candidates` = `plan.nodes` shuffled by `rand`;
   - `stage = drillStageOf(settings.stage)`;
   - `labels = positionLabels(n)`;
   - `pool = poolInBuyIns(settings)`;
   - extra fields: `table: { seats, stage: settings.stage, avg: settings.avgStackBb }` (seats = 1-based seat per position).
   - It throws `DrillSetupError(plan.errors[0], false)` when the plan has errors.
   - The node type is not drawn: both enabled types are mixed through the shuffled candidates.

**Engine (DrillRun).**

6. **The run.**
   - With `source = 'table'`, `prepare` calls `generateTableSpot` with `turn` = a module counter. The counter is reset by
     `start` and incremented per generated spot, only when `rotate` is on.
   - The drill request sends `cache: true`: the same game repeats, so later spots are worker cache hits. `count` is
     `handsPerSolve(mode)` and `skipDegenerate` is `true`.
   - When every attempt finds nothing, the error is table-specific and has no "Thử lại": "Mọi tình huống của bàn này đều là
     hiếm / bắt buộc call / không có quyết định (ví dụ shove mọi bài). Thử bật Xoay button hoặc đổi loại tình huống."
   - With a fixed table and no rotation, the first attempt can only repeat the same game. So `ATTEMPTS` for a fixed table is 1
     (no pointless re-solves); with rotation it is n.
7. **Level.**
   - Table hands are dealt and recorded as Tự chọn (`level: null`), whatever the stored level. The config's `hardShare`
     and the Tự chọn RNG / speed toggles apply.
   - The adaptive window is not touched, which is already the case for `level: null`.
   - The stored level state is not changed.
8. **SpotView in table mode.**
   - Each seat shows "ghế N" under the position label (from `spot.table.seats`), its stack and, with PKO, "bounty X×".
   - The summary line shows `STAGE_LABELS[settings.stage]`, e.g. "Bàn cuối" or "Giữa giải", instead of the drill-stage
     label, followed by "· Bàn của tôi".
   - Everything else is unchanged (players left / field, paid places, mode, 1× bounty in bb).

**Records and replays.**

9. **Record format.**
   - A table record has `stage = drillStageOf(settings.stage)`, which satisfies the DB check.
   - New `spot` keys:
     - `table: { stage: Stage; avg: number; seats: number[] }`;
     - `prem?: true` (premium-dealt);
     - `sat?: number` (satellite seats, B-60).
   - `drillRecord` takes these from the spot / options. The 8-seat fixture record's JSON is < 1,000 bytes (test).
   - The `level` key is `null` for table records.
10. **Replay rebuild.** `replaySpot` rebuilds a table record from:
    - its stacks / bounties placed back by seat (`seats`);
    - `buttonSeat = seats[n − 3]` (HU: `seats[0]`) and `heroSeat = seats[hero]`;
    - `stage` / `avg` from `table`, and the recorded players left / field;
    - the current base settings for payouts and bounty structure, as today.

    On unchanged settings, the rebuilt `spot.game` **deep-equals** the original game (stacks, ante, bounty units, payouts,
    field groups), and `changed` is false.
11. **Replay validation (all records).**
    - Stacks are accepted in (0, `MAX_STACK_BB` = 100] instead of [MIN_BB, MAX_BB], because satellite and table records now
      hold seats above 20bb. Bounties are accepted when > 0 (the settings allow < 1).
    - A malformed `table` (stage not in STAGES, `avg` not in 1..1000, `seats` not a permutation of 1..n) makes the record
      non-replayable (null), never throws.
12. **Report grouping.** `levelGroupOf` returns `'table'` for table records. `LEVEL_GROUPS` gains
    `{ key: 'table', label: 'Bàn của tôi' }`, placed after Tự chọn. Table records are not counted under 'custom'.

**UI (DrillTab + a lazy table panel).**

13. **The "Bàn" select.** The start row becomes:
    [Bắt đầu drill] [Bàn: select] [Độ khó] [Tự động].
    - The select has `aria-label="Bàn"` and two options: "Bàn ngẫu nhiên" (`random`) and "Bàn của tôi (Thiết lập giải)"
      (`table`).
    - It is part of the draft config, so a change while a drill runs shows "Áp dụng & chia lại".
    - In table mode, Độ khó and Tự động are disabled, with `title="Bàn của tôi luôn chạy như Tự chọn (không tính lên/xuống
      cấp)"`, and a muted line says the same.
14. **No per-seat stacks.**
    - With `source = 'table'` and `!hasSeatStacks(settings)`, "Bắt đầu drill" is disabled. A line under the start row reads
      "Bàn của tôi cần stack từng ghế trong Thiết lập giải." followed by a link button **"Nhập stack từng ghế"**.
    - The link opens the drawer focused on the stacks field (`openSettings('stacks')`), the Study pattern.
    - After "Lưu", the start button is enabled with no further click. After "Huỷ", nothing changes.
15. **Cấu hình in table mode.**
    - **Summary:** "Cấu hình: Bàn của tôi · {STAGE_LABELS[stage]} · {n} người · bạn ghế {heroSeat} ({position}) · {ICM |
      chipEV}{, PKO} · {k} tình huống". With `rotate`: "· xoay button" instead of the position.
    - **Hidden controls** (they do not apply): Giai đoạn, Bàn (table size), stack range, stack distribution and the stage
      note.
    - **Kept:** Mô hình EV, the node checkboxes, PKO (enabled for a bounty event), the hard-hand slider and ModesRow.
    - **New "Xoay button" checkbox**, with the hint "stack giữ nguyên, chỉ button đi một ghế mỗi tình huống". When the plan
      has fewer than 3 nodes and rotation is off, a muted line suggests it: "Bàn này chỉ có {k} tình huống cho ghế của bạn —
      bật Xoay button để luyện mọi vị trí."
    - **Plan preview** (`.dr-table-plan`): one line per seat in action order, as "{position} · ghế N · {stack}bb{ · bounty
      X×}". The hero is marked "(bạn)", and a seat in `skipped` gets "— quá sâu cho push/fold (> 20bb), không drill node
      shove của ghế này".
      - Under it: "Sẽ drill: open shove ở {pos}; call vs {pos} ({stack}bb), …".
      - Honest note: "Ghế sâu hơn 20bb vẫn có trong lời giải (mô hình push/fold, xấp xỉ) nhưng không được drill khi họ
        shove. Stack không đổi giữa các ván."
      - When bounties are missing: "Chưa nhập bounty từng ghế: mỗi ghế dùng bounty TB ≈ {bountyMean}× (ước lượng theo số
        người còn lại)."
    - **Plan errors** show as `.error` lines and disable the start button.
16. **Bundle placement.**
    - The plan preview and the table-mode controls are a lazy component, `src/components/DrillTable.tsx`, loaded with
      `lazyRetry` when `source = 'table'`. Its chunk shares `lib/drillTable.ts` with DrillRun.
    - DrillTab only gets the select, the link line, the summary text and the disabled level controls. The T-B process rule
      applies: at most +1 KB gz on DrillTab.
17. **Drawer copy (replaces the B-56 sentence):** "ICM, solver, study và drill «Bàn của tôi» dùng toàn bộ thiết lập này;
    drill «Bàn ngẫu nhiên» dùng định dạng, payout, ante và giai đoạn."

#### Acceptance criteria: B-60 satellite scenarios
Applies to random-drill spots when `settings.eventType === 'satellite'`, the drill stage is `bubble`, and stacks are `random`
(the "satellite scenario"). Equal stacks and the other stages are unchanged; B-23 covers satellite ITM / FT.

1. **Players left.**
   - `drawPlayersLeft` for a satellite bubble with S seats gives S + 1 with probability 0.5. Otherwise it is uniform on
     S + 2 … S + max(2, round(0.3·S)), clamped to the field size.
   - Test, S = 10, 2,000 draws: every value is in 11..13, and the share of 11 is in [0.45, 0.55].
2. **Hero bucket**, drawn per spot (A = the stage preset's average stack, 28bb for the bubble):
   - safe, 35%: 1.3–3 × A, capped at 80;
   - around average, 35%: 0.7–1.3 × A;
   - short, 30%: 0.15–0.5 × A, at least `MIN_BB`.
   - Test, 3,000 spots: bucket shares within ±0.04 of the weights, and each hero stack inside its bucket's range.
3. **Spot shape.**
   - The node type is drawn as today. The hero position is drawn next:
     - open: UTG..SB, but only BTN / SB for the safe bucket;
     - call: any position after the first.
   - The other seats come from `drawFieldStacks(n − 1, A, rand, MIN_BB, 80)`.
   - **Call nodes have a designated shover** (an earlier position):
     - safe bucket: 50% "medium" (uniform 0.5·A..20, i.e. 14–20bb), 50% "tiny" (uniform MIN_BB..0.3·A, i.e. 2–8.4bb);
     - other buckets: uniform MIN_BB..20.
   - **Safe bucket:** at least 2 seats at the table are ≤ 0.35 × A.
   - **Open nodes with hero > 20bb:** every seat behind is ≤ 20bb.
   - **Repair rule:** a draw that breaks a rule is redrawn (≤ 50 tries, then the short bucket). Every spot satisfies
     `pushFoldNodeOk` for the designated node. Tested over 3,000 spots: no exception.
   - **Candidates:** the designated node first, then the other nodes with the same hero that pass `pushFoldNodeOk`,
     shuffled. The drill request sends `skipDegenerate: true`.
4. **Stack-range copy.** The config's stack range does not apply in the satellite scenario. The Cấu hình shows "Satellite
   bubble: stack theo kịch bản (an toàn 35% / quanh trung bình 35% / ngắn 30%), không theo khoảng stack." The summary keeps its
   "5–15bb" text, with " (satellite: theo kịch bản)" appended.
5. **Premium dealing** (shared definition). Test: for an ICM report with `playShare ≤ 0.05`, at Tự chọn with hardShare 0.6:
   - over 4,000 deals, the share of PREMIUM classes is in [0.47, 0.60];
   - with `mode: 'chipEV'` or Cấp 1 it equals the old dealing (same PRNG sequence).
6. **Bounded unit.** In satellite ICM spots (always), and in any ICM spot where `heroChipValue / ownAvg < 0.3`, the hero unit
   of class h is the hero's own average chip value:
   - `ownAvg(h) = evFold[h] / stacks[hero]`;
   - `lossBb = min(stacks[hero], loss / ownAvg(h))`, and the same cap for `stakeBb`;
   - `hardClasses` / `heroDiffBb` use the same unit in those spots.
   - **PC example as a test:** S = 10, hero 17bb, `evFold = 0.0966`, `evCall = 0.0849` (pool shares).
     - Loss 0.0117 = **11.7% ghế** and **≈ 2.06bb**, graded Blunder.
     - With the marginal unit it would have been tens of bb.
   - **Property test:** over the satellite spots of AC 3 (solved via the worker path in the test helper or a recorded
     fixture), no `lossBb` exceeds the hero's stack.
7. **"% ghế".**
   - Satellite records store `spot.sat = S`.
   - **Feedback** (DrillFeedback) for satellite spots shows the loss as "mất ≈ {lossShare·S·100}% một ghế" before the bb
     figure, plus the seat-equity line: "Bạn có ≈ {evFold·S·100}% một ghế nếu fold; {play} ≈ {evPlay·S·100}%." When the best
     action is fold and the hero is ≥ 1.3·A, add: "Satellite: chip thừa gần như không có giá trị — đừng mạo hiểm ghế."
   - **Session report** worst list: "(x% ghế)" instead of "(x% pool)" for records with `sat`.
   - Grade copy: "bb (theo giá trị chip trung bình của bạn)" in the Cách chấm điểm text.

#### Acceptance criteria: B-61 PKO defaults
1. **Uniform stacks turn PKO off.**
   - `effectiveChoice` returns `pko: false` whenever the effective `stackSource` is `'uniform'`, chosen or fallen back.
   - Push/Fold and Study: with uniform stacks the "Tính bounty PKO/KO" checkbox is **disabled and unchecked**, with
     `title="PKO cần stack từng ghế (ai cover ai)"`. A muted line says: "PKO cần stack từng ghế (ai cover ai): khi mọi người
     cùng stack, ai cũng cover nhau nên bounty bị phóng đại."
   - Choosing per-seat stacks enables the checkbox. As today, `editChoice` turns PKO on.
   - The drill is unchanged: equal stacks already disable PKO.
   - Test: `gameFromSettings(GG default, { stackSource: 'uniform', pko: true, … }).game.bounty` is undefined.
2. **Missing per-seat bounties default to `bountyMean(fieldSize, playersLeft, progressive)`, not 1.** This applies in
   `gameFromSettings` (Push/Fold, Study, drill table mode) and in the ICM tab prefill.
   - Tests:
     - GG PKO mid (1,000 / 500, progressive 0.5): units ≈ 1.414 (1e-9);
     - FT 8 left: ≈ 11.18;
     - KO (progressive 0): 1;
     - explicit settings bounties are used as given.
   - The drawer placeholder becomes "vd: 1, 1.5, 1, 2 (để trống: bounty TB ≈ {mean}× theo giai đoạn)".
3. **Bounty / stack ratio line.**
   - The pure helper `bountyRatio(settings, units, refBb)` returns `{ meanUnits, bb: meanUnits × bountyBb(settings), ratio:
     bb / refBb }`.
   - **Push/Fold** (per-seat stacks, PKO on; refBb = the table's mean stack) replaces the old `.pf-bounty` text with:
     "Bounty TB ≈ {bb} bb ({meanUnits}× bounty khởi điểm) ≈ {ratio}× stack TB ở bàn".
   - **Study** (PKO on; refBb = the node's effective stack) shows the same line, with "stack hiệu dụng".
   - **Warning** when ratio > 1 (`.warn`, replaces the WARN_BOUNTY one): "Bounty lớn hơn stack {…}: ghế cover được người khác
     sẽ shove / call rất rộng — thực tế với stack ngắn trong PKO, nhưng xem kỹ ai cover ai."
   - Test: GG PKO mid, per-seat stacks all 20bb, no bounties → meanUnits 1.414, bb ≈ 21.2, ratio ≈ 1.06, warning shown.
4. **Model untouched.** `bountyWorth`, `TOHEAD_FACTOR` and `bbPerBuyIn` do not change (PC verified the conversion).

#### Acceptance criteria: B-65(a) tie wording
1. In `explainDecision` (call nodes), the verdict comes from `d = heroDiffBb(r, cls)` (the grading unit):
   - |d| < EV_TIE_BB → "→ ≈ ngang EV (solver trộn call / fold)";
   - d > 0 → "→ đủ";
   - d < 0 → "→ không đủ".
2. When `pct(eq, 1)` equals `pct(breakEven, 1)` but the verdict is not the tie, both are printed with 2 decimals.
3. **Tests:**
   - eq 0.4638 / breakEven 0.4640 / d +0.01 → contains "ngang EV", not "không đủ";
   - eq 0.4600 / breakEven 0.4700 / d −0.30 → "không đủ";
   - eq 0.4641 / breakEven 0.4639 / d −0.20 (equal at 1 decimal) → "46.41%", "46.39%" and "không đủ".
   - The existing "gần như hoà EV" line stays and is not duplicated: it is dropped when the tie verdict is shown.

#### UI notes
- Keep Vietnamese copy and the poker nouns. Every colour comes from tokens, with no new hex values. The plan preview uses the
  existing `.muted.small` list styles; a skipped seat is muted text, not red (not an error).
- Phone (390px): the start row wraps. The plan preview lines wrap without horizontal scroll (`scrollWidth ≤ 390`, as UX-1
  B-50).
- The "Bàn" select must keep `.drill .row button.primary` as the first primary button (b6 / ta / tb / smoke select it).

#### Poker / maths notes and assumptions
- **Static table.** Stacks do not change between hands (no chips won or lost, no blinds moving). Rotation moves only the
  button. This is labelled in the plan preview.
- **Deep seats stay in the game.** A seat > 20bb keeps its push/fold strategy in the solve (it affects reach and the callers
  behind it) but is never the drilled shover. This is the same approximation the Study view labels for per-seat stacks over
  20bb.
- **Model.** Table mode, auto: chipEV at early / mid and ICM from near-bubble on. Mid-stage ICM ("gần chipEV") is decided in
  B-59. Records of a mid-stage table are stored with `stage = 'early'` (DB check). `spot.table.stage` keeps 'mid' for the
  report and B-59.
- **Satellite own-average unit.** Because EV(call) ≥ 0, a fold-best loss ≤ EV(fold), so `lossBb ≤ stack`. The cap covers the
  call-best side. The grade limits are unchanged.
- **Premium dealing** changes only *which* hands are dealt, not the grading. Accuracy (EV-weighted) is unaffected in
  expectation, and the Best/Correct-on-hard-hands stat now includes premium-dealt hands (`hard = true`).
- **No "exact GTO" claims.** Copy keeps "Nash push/fold", "xấp xỉ" and "ICM tĩnh".

#### Test plan
- **vitest, new files:**
  - `tests/b58-table.test.ts`: plan fixtures (AC 3, 4), errors, `generateTableSpot` determinism with a seeded PRNG, record JSON
    size, replay deep-equality (AC 10), replay validation (AC 11), `levelGroupOf` 'table', `defaultDrillConfig` source.
  - `tests/b60-satellite.test.ts`: players-left distribution, bucket shares and ranges, shape rules over 3,000 spots, premium
    dealing, the bounded unit (PC example), the `sat` key.
  - `tests/b61-pko.test.ts`: `effectiveChoice` for uniform, default units (mid / FT / KO / explicit), `bountyRatio`.
    - It also includes a solve check: 6-max chipEV with per-seat stacks `[10, 25, 12, 30, 15, 20]`, PKO on vs off; the 30bb
      seat (covers every shover) calls wider vs the 10bb UTG with PKO. This replaces the smoke check below.
  - `tests/b65-explain.test.ts`: the 3 cases of B-65(a).
- **`pushFoldNodeOk` / `isDegenerate`:** unit tests, including an all-fold ICM report kept and an all-fold chipEV report
  skipped by `pickDrillNodes(…, true)`.
- **Deliberately updated existing tests (note each change in the QA report):**
  - `tests/ta-edge.test.ts` "more invalid summaries": `MIN_BB − 0.01` / `MAX_BB + 0.01` → `0` / `MAX_STACK_BB + 0.01`;
    bounties `0` stays invalid;
  - any test of `drillPko` / `defaultDrillConfig` shapes (the new `source` / `rotate` keys);
  - `tests/b6-fix.test.ts` `openShoveOk` tests stay as they are (the function stays).
- **`qa/scripts/smoke.cjs` (CI). Deliberate updates:**
  - Push/Fold: "PKO bounty option shown … unchecked with uniform stacks" → "Tính bounty disabled with uniform stacks, title
    'PKO cần stack từng ghế'". Drop the "bounty size vs effective stack" regex and "PKO bounties widen BB calls (equal stacks
    cover each other)": uniform PKO no longer exists, and the widening moves to `tests/b61-pko.test.ts`.
  - After the Study per-seat stacks are saved (current line ~524), add Push/Fold checks with per-seat stacks: "Tính bounty"
    enabled, and the `.pf-bounty` text matches `/Bounty TB ≈ [\d.]+ ?bb .*≈ [\d.]+× stack/`. No solve.
  - Drill: add "Bàn select defaults to Bàn ngẫu nhiên without per-seat stacks; choosing Bàn của tôi disables Bắt đầu drill and
    shows 'Nhập stack từng ghế'; back to Bàn ngẫu nhiên". Every other check stays as it is.
- **`qa/scripts/ux1-tester.cjs`:** the B-56 drawer copy regex → the new sentence (AC B-58 17). Other checks unchanged.
- **Re-run and keep green:** `b6-tester.cjs` (+ `-probe-*`), `ta-tester.cjs`, `tb-tester.cjs` (+ `-explore`),
  `tournament-settings.cjs`, `b2-tester.cjs`, `b2-verify.cjs`.
  - These use settings without per-seat stacks, so the drill default stays "Bàn ngẫu nhiên".
  - If a script leaves per-seat stacks in storage before drilling, set the select to "Bàn ngẫu nhiên" in its setup and note
    it.
  - `b2-*` set their bounties explicitly; the ICM prefill change applies only when the settings have none.
- **New `qa/scripts/b58-tester.cjs`** (Playwright, port 4173, desktop 1280×800 + phone 390×844):
  1. **U-1 table** (drawer: FT, stacks, bounties, hero 4, button 2, Lưu → Trainer).
     - The select shows "Bàn của tôi" and the summary has "Bàn của tôi · Bàn cuối · 8 người · bạn ghế 4 (BB)".
     - The preview lists 4 "quá sâu" seats and "Sẽ drill: call vs UTG+1 (19bb), …".
     - Over 8 hands: every seat's stack / bounty matches the settings by seat number, the hero is BB 8bb, the node is a call
       vs UTG+1 / HJ / BTN only, and Độ khó is disabled.
     - The local record has `spot.table.seats`, `stage: 'finalTable'` and `level: null`.
  2. **Xoay button:** over 8 hands, ≥ 3 distinct hero positions, and stacks by seat unchanged.
  3. **No stacks:** "Bàn của tôi" → start disabled → "Nhập stack từng ghế" focuses the stacks field → Lưu → start enabled.
  4. **Replay:** answer against the best action, then Báo cáo phiên → Drill lại. The replayed seats, stacks, bounties and "ghế
     N" labels equal the mistake's, and the report has a "Bàn của tôi" level row.
  5. **Satellite** (100 runners, 10 seats, bubble, Tự chọn, ICM, random stacks, 15 hands):
     - the players-left text is in 11..13;
     - at least one hero stack > 28bb;
     - every feedback with a loss shows "% một ghế";
     - no shown bb loss exceeds the hero's stack.
  6. **PKO:**
     - Push/Fold uniform: checkbox disabled with its title.
     - Per-seat: enabled, ratio line shown, and the warning shown with all-10bb stacks.
     - Study: same disabled state with uniform stacks.
  7. **Phone:** 390×844 `scrollWidth ≤ 390` with the plan preview open, and no console or page errors in any run.
- **QA round:** tester, reviewer, performance-engineer, **poker-critic** (sign-off list below), and ux-critic for the table
  panel at 1280 / 390.

#### Budgets
- **No regression:** `app.drill.firstSpot`, `app.drill.next`, `app.drill.next.icm`, `drill.generate.*`, `drill.spot.*`. The
  default random path only gains a `source` check, and the satellite scenario only runs for satellite events.
- **New benches** (performance-engineer adds them in the QA round):
  - `drill.table.plan` (U-1 plan, pure; budget 2 ms);
  - `app.drill.table.first` (U-1 FT ICM PKO: Bắt đầu → first hand; budget 8,000 ms = the ICM spec limit);
  - `app.drill.table.next` (Space → next hand after 3 s on the feedback; budget 500 ms, cache hits);
  - `drill.satellite.generate` (budget 2 ms including retries).
- **Bundles:**
  - `bundle.DrillTab.js`: ≤ +1.0 KB gz, inside its unchanged 37.1 / 14.4 KB (T-B process rule; do not raise it).
  - `bundle.DrillRun.js`: may grow by ≤ 1.0 KB gz. If it passes 12.8 / 5.7 KB, re-base it at 1.15× the measured size with a
    written reason in a new `"_doc_b58"` key placed after `"budgets"`. It is lazy and prefetched on mount.
  - New lazy chunks (DrillTable + shared `drillTable`): 1.15× of the measured size.
  - `bundle.MultiPushFold.js` / `bundle.StudyTab.js`: within their budgets (copy only).
  - `bundle.worker.js` / `bundle.study.js`: + `isDegenerate` only (< 0.2 KB gz).

#### Poker-critic sign-off points (QA)
1. **Node validity on the U-1 table and 3 rotations:** the drilled nodes, the skipped seats and the BTN / SB deep-hero
   exception (departure 1). Is a 45bb BTN shoving 12bb effective into short blinds an acceptable push/fold spot?
2. **Degenerate rule (departure 2):** all-play nodes are skipped; all-fold ICM nodes are kept. Sample 30 table and satellite
   spots and confirm that no kept node is a non-decision.
3. **Satellite scenarios:**
   - the bucket shares and stack ranges;
   - the players-left gradient;
   - "fold AA vs a medium shover" and "call AA vs a tiny shover" both occur;
   - safe-seat BTN / SB steals look right.

   Re-run `qa/scripts/pc-dog-sat.mts` against the branch.
4. **Bounded unit:** the PC example (≈ 2.1bb, Blunder) and the worst trash call (≈ 11bb, not 129) reproduce. The 0.3
   threshold for non-satellite ICM spots does not change grades on 20 random FT / bubble spots, except near-locked stacks.
5. **Premium dealing** frequency, and that it does not distort the Cấp 2 gate stats in a harmful way.
6. **PKO defaults:**
   - default per-seat bounties = `bountyMean` (mid 1.41×, FT ≈ 11×);
   - the ratio line and the > 1× warning on the mixed-stack table;
   - uniform PKO gone from Push/Fold and Study.

   Re-run `qa/scripts/pc-dog-pko.mts`.
7. **B-65(a):** the tie wording matches the grade on the dogfood 55-vs-UTG spot.
8. **Copy honesty:** static stacks, deep seats as an approximation, chipEV at mid in table mode (pending B-59).

#### Estimated size

| Area | Lines |
|---|---|
| `lib/drillTable.ts` (plan, rotation, table spot) | ~170 |
| `lib/drill.ts` (pushFoldNodeOk, satellite scenario, drawFieldStacks, premium dealing, bounded unit, record keys) | ~190 |
| `lib/study.ts` + `worker.ts` (isDegenerate, flag) | ~25 |
| `lib/tournament.ts` / `pushfoldMulti.ts` (bountyMean move, default units, uniform PKO off, bountyRatio) | ~35 |
| `lib/drillReport.ts` (table replay, validation, 'table' group) + `drillExplain.ts` (B-65(a), satellite lines) | ~90 |
| DrillTab (select, link, summary, level lock) + `DrillTable.tsx` (controls, preview) + DrillRun (turn, cache, seat labels) | ~230 |
| DrillFeedback / SessionReport (% ghế), MultiPushFold / StudyTab (PKO lock, ratio), drawer, IcmTab | ~80 |
| vitest (4 new files + updates) | ~330 |
| `b58-tester.cjs` + smoke / ux1 updates | ~260 |
| `bench/budgets.json` | ~5 |
| **Total** | **≈ 1,415** |

#### Out of scope (deferred, with the reason)
- **B-59 mid stage + realistic field + level progression:** schema change and level copy. It is the next package and reuses
  `drawFieldStacks` and `pushFoldNodeOk`. Applying the degenerate-node skip to the random drill also waits for B-59, because
  of Cấp 1 dealing and first-spot latency.
- **B-76 "Bàn PKO mẫu":** a one-click sample mixed-stack PKO table. It writes to the user's saved settings, so it needs its
  own UX decision.
- **B-77 PKO cover map** in the drill / Study feedback (PC idea 2).
- **B-78 "AA fold" challenge pack** (PC idea 4): curated spots, which needs T-9 (saved drills).
- **Changing stacks between hands** (a tournament run mode): T-7.
- **15–60bb spots on my table:** B-48 / B-45.
- **B-64** (ICM merged-group rows) and **B-65(b) / (c):** separate polish.
- **B-14 / B-23:** satellite leftover cash and satellite ITM / FT stages.

_Earlier "Next" specs (UX-1, B-43, …) are in git history._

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
| B-16 | Custom payouts: clearing the paste box shows no error and Save keeps the old table (T-10, B-1 verify) | bug | QA B-1 | low | — |
| B-17 | Payout preview rounds tiny paid share to 0.00% (show <0.01%) (T-11) | polish | QA B-1 | low | — |
| B-18 | ICM: exact multi-group field model for very large bubbles (e.g. 10k entries, 1,501 left) — currently falls back to one average group (labelled), short stack $EV ~7% low | feature | QA B-2 fixer | med | 2 |
| B-20 | Study: satellite where all remaining players have seats → ICM break-even/diff meaningless; warn 'ICM không áp dụng' and make reportDiff respect the EV-neutral band; settings should warn seats ≥ players left | bug | QA B-5 verify T-1 | low | — |
| B-21 | Study: call-node title shows hero stack instead of effective stack with per-seat stacks | polish | QA B-5 verify | low | — |
| B-22 | Drill: first ICM bubble/ITM spot p90 ~9–10 s (> 8 s budget); parallel ICM payoffs across workers (perf F-1 opt 3) or runtime spot pool in IndexedDB. Dogfood U-9 (production, 1,000 runners, bubble, ICM, call + shove, 5–20bb): with quick answers the pre-solve does not keep up, and every 3rd–4th hand waits 1.8–4.8 s (3.8 s, 0.01, 0.01, 1.8 s, 0.01, 0.01, 2.8 s). `app.drill.next.icm` assumes 3 s on each feedback, so also bench a 1 s answer cadence (Cấp 4, timebank) | perf | QA B-6 perf + dogfood U-9 | med (raised: user-visible) | 2 |
| B-23 | Drill: satellite stage where everyone left has a seat teaches nothing — block/warn (with B-20) | bug | code-review B-6 | low | 2 |
| B-24 | drill_decisions retention (keep newest ~5k/user) + compact `spot` (perf F-4); modulepreload for the drill chunk (F-5) | perf | QA B-6 perf | low | — |
| B-25 | Worker: shared-cache admission policy instead of caller `cache` flag; merge drill/study worker branches | chore | simplify B-6 | low | — |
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
| B-10 | Typecheck tests/ (tsconfig includes only src) | chore | QA r1 | low | — |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-58 | Drill "Bàn của tôi": deal spots from the settings' per-seat stacks, bounties, hero and button seat (optional rotating button), honest plan preview of drillable / too-deep seats, replays + records carry the fixed table → **Next package (feat/B-58-my-table)**; PC rules applied (§B-58 of the dogfood PC report) | bug (high) | dogfood U-1, U-15, U-8 part | 7.5 (5×3÷2) | 2 |
| B-59 | Drill realism: a "mid" drill stage (ICM with the realistic field, labelled "gần chipEV"; needs the `drill_decisions_stage_check` schema change), non-hero seats from `drawFieldStacks` around the stage average with no 20bb cap (only the drilled confrontation ≤ 20bb, `pushFoldNodeOk` from B-58), levels moving mid → bubble → ITM / FT bubble → FT + PKO / satellite, drop "Đầu giải 1.000/1.000 · 5–15bb" as a default level; consider the degenerate-node skip for the random drill. PC done (dogfood PC §B-59). **Next after the B-58 package** | feature | dogfood U-8, D-8 | 4.5 (3×3÷2) | 2 |
| B-60 | Satellite drill scenarios: hero buckets (safe 35% / average 35% / short 30%), players left S+1…≈1.3·S, only the drilled confrontation ≤ 20bb (other seats to 80bb), premium hands dealt 50% in ICM nodes played ≤ 5%, losses in "% ghế" + bb at the hero's own average chip value (capped by the stack). PC done → **in the B-58 package** | content | dogfood U-3 | 6 (4×3÷2) | 2 |
| B-61 | PKO defaults: not a model bug (PC). PKO off for uniform stacks in Push/Fold and Study, missing per-seat bounties default to `bountyMean` (mid ≈ 1.41×), "Bounty TB ≈ X bb ≈ Y× stack" with a warning above 1× → **in the B-58 package** | content | dogfood U-2, U-8 part | 6 (4×3÷2) | 2 |
| B-64 | ICM tab: merged outside-table field groups show identical $EV (33.7bb and 81.9bb groups both 1.26 buy-in, above a 40bb seat at 1.01): an artefact of the merged-field approximation. PC confirmed the rule: show merged groups as ONE row ("Ngoài bàn, nhóm vừa + lớn (gộp) ×344, TB 50.9bb, $EV mỗi người ≈ … (xấp xỉ)") and test that displayed rows are non-decreasing in $EV by stack; with B-18 | bug | dogfood U-10 | 4.5 (3×3÷2) | 2 |
| B-65 | Drill copy contradictions: (a) "cần ≈ 46.4% → không đủ" on a mixed hand graded Best → **in the B-58 package**; remaining: (b) a "tay hỗn hợp" RNG line on a pure hand; (c) a 0.00bb timeout listed among "lỗi nặng nhất" | bug | dogfood U-12 | 6 (2×3÷1) | 2 |
| B-66 | Beginner mode: short intros, tooltips / glossary for jargon (Accuracy, Best/Correct, bb tương đương, % pool, bubble factor, exploitability, node, cover, FGS, Malmuth–Harville) | feature | dogfood U-13, D-7 jargon | 2 (4×2÷4) | 6 |
| B-67 | Cash / legacy content in a tournament app: "Preflop RFI (cash, cũ)" is the second drill mode, Ranges uses 6-max 100bb cash presets, HU push/fold says "không có ante". Move it behind "Chế độ cũ" or remove it (product decision; smoke selects the RFI button) | ux | dogfood U-14, D-7 | 6 (2×3÷1) | — |
| B-68 | ICM: Future Game Simulation (FGS) option next to Malmuth–Harville (ROADMAP "FGS later") | feature | dogfood U-15 | 1 (2×2÷4) | 2 |
| B-69 | Study "Theo thiết lập (ghế 4: BB → SB)": with hero = BB, the open-shove node silently switches the hero to SB with the SB's 28bb in the title next to "stack hiệu dụng 8bb"; say why and show the effective stack (with B-21) | polish | dogfood U-16 | 6 (2×3÷1) | 2 |
| B-71 | Copy pass: one term per concept ("Gặp shove", "Gặp open raise"), Vietnamese button verbs ("Tính Nash" for "Solve"), the session report's "bỏ (fold) → tất tay (shove)" aligned with the app, assumptions behind one "xấp xỉ" disclosure, tab names. Smoke sweep needed | ux | dogfood D-7 | 4.5 (3×3÷2) | — |
| B-72 | A11y II: roving tabindex + arrow keys on 13×13 grids (169 tab stops today), Ranges cells as buttons with keyboard paint, sub-mode toggles as tablists / `aria-pressed`, `aria-live` on Study / ICM status lines | a11y | dogfood D-11 rest | 4.5 (3×3÷2) | — |
| B-73 | Design system (docs/DESIGN-TOKENS.md Part 2): `HandGrid` replacing the 4 grid implementations, `ActionLegend` on every grid (Push/Fold and the drill mini grid have none), single-hue Nash ramp (colour-blind safe), Preflop label contrast, grid + detail side by side ≥ 1100px, larger phone labels, type / space / radius scales, 40px touch targets, drawer field groups (hide "Tốc độ"), active tab ≠ primary button. Retire the `--raise` / `--call` aliases | ux | dogfood D-1 rest, D-5 rest, D-9 rest, D-10, critic "design system" | 2 (4×2÷4) | — |
| B-74 | (part (a) shipped in FIX-1; (b) in FIX-2) Empty / loading states: placeholder grid before Solve on Push/Fold multi and HU, equity bars, "Bắt đầu drill" CTA in the empty history, explain disabled buttons | ux | dogfood D-12, D-5 part | 6 (2×3÷1) | — |
| B-75 | Brand identity (ROADMAP "Brand identity"): name, logo, display font with Vietnamese diacritics, signature colour that is not an action colour, Vietnamese grade names / badge shapes; user approves name and logo | feature | dogfood D-13 + ROADMAP | 1.5 (3×2÷4) | — |
| B-76 | Push/Fold + Study: one-click "Bàn PKO mẫu" (realistic mixed-stack table drawn like the drill: log-normal around the average, bounties from `drawBounties`) — writes to the saved settings, needs a UX decision (confirm / undo) | feature | dogfood PC §B-61 rec. 1 | 3 (3×2÷2) | 2 |
| B-77 | PKO "cover map" in drill / Study feedback: who covers whom, each seat's bounty in bb | feature | dogfood PC idea 2 | 3 (3×2÷2) | 2 |
| B-78 | Drill "AA fold" challenge pack: ~20 curated satellite / FT-bubble spots where premiums fold, mixed with "call AA vs a tiny stack" counter-examples (needs T-9 saved drills) | feature | dogfood PC idea 4 | 2 (2×2÷2) | 6 |
| B-79 | Toolchain majors: vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 (clears 6 dev-only `npm audit` findings incl. 2 critical tinypool via vitest; prod audit 0); bench / build:preflop must stop calling `node_modules/vite-node/vite-node.mjs` | chore | PM FIX-1 triage (stale Dependabot major branches) | 4.5 (3×3÷2) | — |
| B-80 | React 18→19 (+ @types/react, @types/react-dom), @vercel/analytics 2, @vercel/speed-insights 2; full smoke + tester re-run (after B-79) | chore | PM FIX-1 triage (stale Dependabot major branches) | 2 (2×2÷2) | — |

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

### Deferred from the B-58 QA round (fixer, 2026-12-10; reports in qa/reports/B-58/)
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
