# Backlog

Maintained by the `product-manager` agent. IDs are stable.
Priority rule: high-severity bugs first; the user asked for a harder, richer trainer (docs/TRAINER.md) — interleave T-items with Phase 2 items as soon as their dependencies exist; then the current roadmap phase (Phase 2) in order, then polish/feedback items.
Decided defaults: GG preset, 8-max, BB ante, PKO. Mystery Bounty and Spin & Go are deferred (not Phase 2).

## Next

### Parallel package FIX-1 (fix/backlog-bugs-1)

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
| Dependabot (9 stale branches) | **Close / delete branches (ops, no PR)** | The 4 `github_actions/*` bumps are already on main (`checkout@v7`, `setup-node@v7`, `upload-artifact@v7`, `codeql-action@v4`). The 5 `npm_and_yarn/*` branches are all **majors**: react 19, react-dom 19, typescript 7, vite 8, vitest 5. Config ignores majors, so these predate the rule and none is CI-safe. `npm outdated` shows no pending minor/patch update, so none goes in FIX-1. The orchestrator deletes the 9 branches (with the user's OK; there are no open PRs). Majors → B-76 / B-77 | — |
| B-76 (new) | Chore package "toolchain majors" | vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 in one dedicated PR. `npm audit` (dev only) shows 6 findings: tinypool ×2 critical (via vitest), esbuild / vite moderate. `npm audit --omit=dev` = 0, so production is unaffected. Note: `npm run bench` / `build:preflop` call `node_modules/vite-node/vite-node.mjs`, which vitest 5 no longer brings, so switch to `npx vite-node` or `tsx` | `package.json`, lock, `vite.config.ts`, `bench/`, scripts |
| B-77 (new) | Chore package (after B-76) | React 18→19 + @types, @vercel/analytics 2, @vercel/speed-insights 2; smoke + every tester re-run | `package.json`, lock, `VercelInsights.tsx`, possibly components |

**Totals.** FIX-1: B-7, B-8, B-11, B-19, B-63 (+ P-6 copy), B-70, B-74(a). FIX-2: B-10, B-16, B-17, B-20, B-21, B-23,
B-64, B-65(b, c) + T-5, B-69, B-71, B-74(b), and B-67 if approved. Feature packages: B-22, B-24, B-25, B-32 (with B-59);
B-72 (with B-73); B-76, B-77 (toolchain). Closed: B-39, B-40.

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
- Dependency majors (B-76 / B-77).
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
   - Can run in parallel with B-76 (toolchain majors: `package.json` / lock / config / bench scripts only).
2. **Phase 3 batch 2: B-44.** It includes poker-critic P-5 / P-3 from the P3-1a deferrals. B-77 (React 19) can run in
   parallel.
3. **Phase 3 batch 3: B-45.**
4. **T-7** (tournament run mode), then **T-9** (spot builder / custom drills).
5. **UX-2 (B-73 HandGrid + B-72 a11y II)** and B-66 / B-75 are scheduled by score between these; B-75 needs the user to
   approve the name and logo.

(product-manager picks the next package: candidates B-58 "Bàn của tôi", B-60/B-61 satellite + PKO defaults, B-44 Phase 3 batch 2; B-43 spec is in git history + docs/PREFLOP.md §8)

### Parallel package UX-1 (fix/ux-dogfood-1) — SHIPPED (see Done)

**Scope.** UX-1 contains B-50, B-51, B-52, B-53, B-54, B-55, B-56, B-57 and B-9: quick wins from the 2026-12-10 dogfood
(`qa/reports/dogfood-2026-12-10/`).
- **Kind of change:** UI, CSS and copy, plus error-message strings in `src/lib`.
- **Not touched:** poker maths and the DB schema.
- **Size:** about 800 changed lines, one developer cycle. It runs in parallel with B-43 on feat/P3-1b-preflop-grid.

**Merge rules with B-43 (hard constraints).**
- **Files UX-1 must not edit:**
  - `src/lib/preflop*.ts`, `src/components/PreflopStudy.tsx`, `src/components/preflop.css`;
  - `PF_COLORS` in `src/components/display.ts` (leave `display.ts` unchanged);
  - the preflop section of `qa/scripts/smoke.cjs`.
- **Selectors UX-1 must not change.**
  - No new or changed rule may match the Preflop Study grid. Its cells are `button.cell.pf-cell` with `span.pf-hand`
    and `.pf-bars > span` inside.
  - So the base rules `.grid`, `.cell`, `.cell span` and `.cell.hl` stay as they are. New label styling goes through a
    new class `.cell-label`.
  - The one allowed addition is `.cell:focus-visible { outline-offset: 0 }`. It keeps every grid cell's ring exactly as
    today under the new global focus rule.
- **`bench/budgets.json`.**
  - Do not edit the one-line `_doc` (B-43 edits it too).
  - Put the UX-1 reason in a new top-level key `"_doc_ux1"`, placed after the `"budgets"` object (not next to `_doc`,
    or the lines conflict; QA UX-1 R-4). `bench/check.mjs` reads only `.budgets`.
  - Change only the `bundle.index.css.*` (and, if needed, `bundle.DrillRun.js.*`) lines.
- **Expected doc conflict.** This section sits right under "## Next", which B-43 rewrites, so `docs/BACKLOG.md` will
  conflict on merge. Resolve by keeping both: the B-43 spec, then this section. No other file is expected to conflict.
- **Visual side effects on the Preflop view.** The global `:focus-visible` ring and `--border-input` reach its
  buttons, selects and sliders. This is intended, and there is no file overlap. Tell the B-43 developer.

**User stories.**
- As a new player on a phone, I open the Trainer and see a big "Bắt đầu drill" right away. I am not given three screens
  of settings and grading theory first.
- After I answer, the screen shows what I chose and what was best. Space or tapping "Tiếp" always deals the next hand
  and never flips a checkbox.
- The session report and the ICM $EV fit on my 390px phone without sideways scrolling of the whole page.
- Shove looks the same on every grid in the app. Red means "you were wrong" and nothing else.

#### Acceptance criteria

**B-50 Mobile overflow (D-4, U-6a/b).**
1. At 390×844 (`isMobile`, `hasTouch`), `document.documentElement.scrollWidth ≤ 390` on every tab. This includes the
   Trainer with the session report open and ≥ 3 mistakes listed, and the ICM tab with default settings.
   - Fix: `@media (max-width: 860px) { .two-col { grid-template-columns: minmax(0, 1fr); } }`.
2. Session report "N lỗi nặng nhất" at ≤ 560px is a stacked card list, one block per mistake.
   - Line 1: "# · hand · position · situation · stack · stage".
   - Line 2: "chose → best · grade chip · EV lost".
   - All 9 fields stay present as text, and the table has no horizontal scroll (`scrollWidth ≤ clientWidth`).
   - CSS only (`display: block` / flex rows, `thead` visually hidden). Desktop is unchanged.
3. ICM tab at 390×844 with default settings (GG PKO 8-max, so the bounty column shows, table scrolled to 0):
   - The "$EV (% pool)" header cell and the hero row's `td.eqc` are fully inside the viewport (`getBoundingClientRect().right ≤ 390`).
   - How:
     - merge the "Ghế" and "Bạn" columns into one cell: the radio next to the seat number, aria-label still
       "Ghế N là bạn";
     - at ≤ 560px, narrower number inputs (≈ 4.5em) and 4px cell padding;
     - if it still does not fit, hide "% chip" at ≤ 560px.
   - Keep the order of the `td.numc` cells, because `qa/scripts/b2-*.cjs` index them: % chip, $EV %, $EV buy-in,
     cash now, to head. Fix the field-group rows (`tr.muted`) `colSpan` for the merged column.
   - Below 560px, a muted hint "Kéo ngang để xem thêm cột →" sits under the table.

**B-51 Drill focus and answer marking (U-5, D-6).**
1. After an answer (click, S / C / F key, or timeout), focus moves to "Tiếp" with `focus({ preventScroll: true })`.
   - Exceptions: focus stays put when it is in a text-entry field (`TEXT_ENTRY`) or the settings dialog is open.
2. U-5 regression:
   - open Cấu hình mid-drill and click "Chế độ tốc độ" (focus on the checkbox);
   - answer with F, then press Space;
   - exactly one new hand is dealt and the checkbox state is unchanged.
3. Click "Bắt đầu drill" and wait for the hand. Space then does not re-deal: same cards, no "Đang giải" status, and
   the session count is unchanged. S / F still answer.
   - How: when a hand is shown and focus is on the start / "Chia lại" button, on `body`, or inside the previous
     `.dr-spot`, focus the `.dr-spot` container.
   - The container gets `tabIndex={-1}` and `aria-label="Tình huống"`, with no visible ring.
   - A deliberate Tab back to "Chia lại" + Space still re-deals (native activation).
4. After an answer:
   - The chosen action button has `aria-pressed="true"`, class `dr-chosen`, full opacity (still disabled), and a 2px
     outline in the grade colour: `--good` (Best / Correct), `--warn` (Inaccuracy), `--bad` (Mistake / Blunder).
   - The other action button has `aria-pressed="false"`.
   - The best action's button contains the text badge "✓ tốt nhất". It is on the same button when chosen = best.
   - A timeout marks the action it was scored as.
5. "Tiếp (Space)" is the `primary` button after the answer. Shove / Call are action-coloured (B-55), not `primary`,
   and carry the class `dr-play`.
6. The existing keyboard behaviour holds: b6-tester "Space on focused Tiếp advances once", ta-tester AC9 (Space deals
   with the report open), "Space before answering does nothing", "second F after answer ignored".

**B-52 Drill landing (D-2, U-13 part).**
1. Fresh profile at 1440×900 and 1280×800: the "Bắt đầu drill" button is fully above the fold without scrolling. At
   390×844 its top is < 844.
2. Layout of the drill panel:
   - the h2;
   - **one** sentence of intro;
   - a row with "Bắt đầu drill" (class `primary dr-start`, min-height 48px; it stays the first
     `.drill .row button.primary`, which the b6 / ta / tb testers use) plus Độ khó and Tự động;
   - then the Cấu hình `<details>`.
3. Cấu hình is **closed by default**, before the first session and after it. Its summary line ("Cấu hình: Đầu giải
   (early), 8-max, 5–15bb, chipEV…") is the collapsed state. Config errors stay visible outside the details, as today.
4. A closed `<details className="dr-grading"><summary>Cách chấm điểm</summary>` goes under the start row. It holds:
   - the "Bậc chấm …" paragraph (moved out of Cấu hình);
   - the "Accuracy tính theo EV …" paragraph (moved out of the session panel).

   The RNG / timebank note (ModesRow) and the level paragraph stay inside Cấu hình.
5. Session panel at 0 decisions:
   - It shows "Accuracy: —" and "EV mất: —" (no "100.0/100", no "0.0bb/100 quyết định"). From the first decision it
     shows numbers as today.
   - `Quyết định: 0` stays, because smoke parses `Quyết định: (\d+)`.
   - The disabled "Báo cáo phiên" / "Phiên mới" buttons get `title="Cần ít nhất 1 quyết định"`.

**B-53 Touch (U-6c/d).**
1. Under `(hover: none) and (pointer: coarse)`, the key hints "(S)", "(C)", "(F)", "(Space)" and "(R)" are hidden. This
   covers the tournament drill and the old RFI trainer.
   - Wrap each hint in `<span className="kbd">`, keeping the exact text: `Fold <span className="kbd">(F)</span>`.
   - On desktop the hints show, and the accessible names stay identical ("Fold (F)", "Tiếp (Space)", "Shove (S)",
     "Call (C)", "Raise (R)"); smoke selects by these names.
2. Under `(pointer: coarse)`, the drill's Shove / Call, Fold and Tiếp buttons are ≥ 44px tall and ≥ 88px wide.
3. At viewport width ≤ 560px, check after each newly shown hand (start, Tiếp / Space, Drill lại):
   - the `.dr-spot` stage summary line is inside the viewport;
   - the action buttons are fully visible at 390×844.

   Use `scrollIntoView({ block: 'start' })` when the spot's top is above 0 or below a third of the viewport. Desktop
   gets no programmatic scrolling.

**B-54 Contrast, focus ring, landmarks (D-5 part, D-11 part).**
1. Red text uses `--bad-text` #ff6b6b (≥ 5.1:1 on panel and cell, docs/DESIGN-TOKENS.md):
   - `.error`, `button.danger`, `.dr-timeout`;
   - the Mistake / Blunder chips;
   - negative EV cells.

   `--bad` #e5484d is for fills only (timer low, feedback border).
2. Hand labels:
   - RangeGrid labels get the class `.cell-label`.
   - `.cell-label` and the Study `.st-hand` / `.st-freq` sit on the dark pill from DESIGN-TOKENS.md.
   - At 390px the minimum font size is 9px (`.cell-label`, `.st-hand`) and 8px (`.st-freq`).
   - Nash chart cells are unchanged (B-73).
3. `input`, `select` and `textarea` borders use `--border-input` #607084 (≥ 3:1 on panel and bg).
4. Global ring: `:where(button, a, input, select, textarea, summary, [tabindex]):focus-visible { outline: 2px solid var(--focus); outline-offset: 2px }`.
   - Zero specificity, so the existing cell rules win. Add `.cell:focus-visible { outline-offset: 0 }`.
   - `.dr-spot:focus` and `.dr-report h3:focus` have no outline.
   - Tab through the header, the drill and the drawer: every focused control has a computed `outline-width ≥ 2px`.
5. Landmarks and labels:
   - `<nav aria-label="Mục chính">`, and the active tab has `aria-current="page"`.
   - A skip link "Bỏ qua tới nội dung" is the first focusable element, visible on focus, and targets
     `<main id="main" tabIndex={-1}>`.
   - The email input has a visually hidden `<label>` "Email", so `getByLabel('Email')` resolves.
   - The Equity result area has `aria-live="polite"`.

**B-55 Action colours (D-1 part).**
1. `:root` defines the Part 1 tokens of docs/DESIGN-TOKENS.md. A unit test parses `src/styles.css` and asserts that
   `--act-fold/-call/-raise/-allin` equal `PF_COLORS` (case-insensitive).
2. Shove / all-in uses `--act-allin`:
   - drill mini grid (open node);
   - Push/Fold multi and HU push grids;
   - Study open-shove grid;
   - Study villain grid when the villain shoves;
   - `.dr-seat.dr-shove` border and label: 4.62:1 on cell.

   Call uses `--act-call`:
   - drill mini grid (call node);
   - Push/Fold call grids;
   - Study call node;
   - Study villain grid when the villain calls.

   Open raise uses `--act-raise`: the RangeGrid default, used by the Ranges tab and the old RFI trainer.

   Fold uses `--act-fold`: Study fold cells and the `.st-tie` hatch.
3. Grades and states use the feedback tokens only:
   - Best / Correct and `.ok`: `--good`;
   - Inaccuracy and `.warn`: `--warn`;
   - Mistake / Blunder and `.error`: `--bad-text`.

   `--accent` stays for primary buttons, the active tab and the hero seat. `button.link` uses `--link`.
4. Drill buttons:
   - Shove = `--act-allin` background with `--on-fill` text;
   - Call = `--act-call` background with `--on-fill` text;
   - Fold = the neutral default button.
5. Lint test (vitest): `var(--raise)` and `var(--call)` do not occur in `src/components/*.tsx` or in `src/styles.css`
   outside their alias definitions.
   - `PreflopStudy.tsx` and `preflop.css` are excluded.
   - The aliases stay defined (DESIGN-TOKENS.md, "Deprecated aliases").
   - The Nash chart ramp is unchanged (B-73).

**B-56 Drill stage follows the settings (D-8, U-1 UI part).**
1. Add a pure helper in `src/lib/drill.ts`, `drillStageNote(settingsStage: Stage, drillStage: DrillStage)`. It returns:
   - `null` when the drill stage is the settings stage (early / bubble / itm / finalTable);
   - `{ kind: 'nearest' }` when the settings stage has no drill stage (mid → early, nearBubble → bubble,
     ftBubble → finalTable) and the drill uses that mapping;
   - `{ kind: 'override' }` when the user picked another stage.

   Unit tests cover all 7 settings stages × {mapped, other}.
2. The note shows next to the Giai đoạn select and as a suffix of the collapsed summary:
   - override: "(khác thiết lập giải: Giữa giải (mid))" plus a link button "Theo thiết lập giải", which sets
     `draft.stage = drillStageOf(settings.stage)`;
   - nearest: muted "Thiết lập giải: Giữa giải (mid) — drill chưa có giai đoạn này, dùng gần nhất: Đầu giải (early)".
3. An untouched draft still follows the settings, as today. After a user edit, a later settings stage change shows the
   override note; it does not silently change the drill.
4. The drawer sentence "Mọi công cụ (ICM, solver, study, drill) sẽ dùng thiết lập này" becomes accurate. Suggested
   text: "ICM, solver và study dùng toàn bộ thiết lập này; drill dùng định dạng, payout, ante và giai đoạn, còn stack /
   bounty từng ghế chưa dùng trong drill".

**B-57 Settings drawer footer (D-9 part).**
1. Lưu / Huỷ / Mặc định sit in `.drawer-footer`:
   - `position: sticky; bottom: 0`;
   - panel background, top border, padding 12px 0, and a negative bottom margin so it meets the drawer edge.

   At 1280×800 and 390×844, with the drawer scrolled to the top, "Lưu" is fully inside the viewport and not covered.
2. The ✕ button is ≥ 40×40px and keeps `aria-label="Đóng"`. The focus trap and Esc still work
   (`qa/scripts/tournament-settings.cjs` stays green).

**B-9 Vietnamese parse and equity errors (U-11).**
1. Every `Error` thrown by `cards.ts` (parseCard / parseCards), `hands.ts` (parseRange / parseFreq) and `equity.ts` is
   Vietnamese and keeps the offending token. Suggested:
   - "Không đọc được: foo";
   - "Lá bài không hợp lệ: Ax";
   - "Lá bài bị trùng";
   - "Tần suất không hợp lệ trong AA:abc (cần 0..1 hoặc 0%..100%)";
   - "Không biết tay: …";
   - "Hạng bài không hợp lệ trong …";
   - "Viết lá cao trước: …";
   - "Range không hợp lệ: …";
   - "Mỗi người chơi cần bài hoặc một range không rỗng";
   - "Không chia được bài: range trùng với board / lá chết".
2. Regression test `tests/ux1-errors.test.ts` covers each message. Update the existing regexes deliberately:
   - `tests/round1-fixes.test.ts` `/frequency/` → `/tần suất/i`;
   - `tests/edge.test.ts` `/Duplicate/` → `/trùng/`.
3. Equity and the Ranges import show only Vietnamese errors. Smoke's 6 "invalid input shows error" checks stay green.

#### UI notes
- Landing order: h2 → intro sentence → [Bắt đầu drill | Độ khó | Tự động] → ▸ Cấu hình: … → ▸ Cách chấm điểm.
  The spot appears below that.
- Answered state: [Shove ✓ tốt nhất] [Fold (outlined red, pressed)] [**Tiếp (Space)**]. The grade line is unchanged.
- Keep the copy in Vietnamese. Keep the poker nouns (shove, fold, call) as they are. The wider copy pass is B-71.
- Every colour comes from a token. No new hex literal goes into components.

#### Poker / maths notes
- No maths changes.
- B-56 shows the existing `drillStageOf` mapping honestly; it does not add a "mid" drill stage (that is B-59, which
  needs a schema check-constraint change and poker-critic input).
- The drawer copy change (B-56 AC 4) only stops over-promising. B-58 implements per-seat stacks in the drill.

#### Test plan
- **vitest:**
  - `tests/ux1.test.ts`:
    - `drillStageNote`, 7 × 2 cases;
    - CSS token ↔ `PF_COLORS` sync;
    - the `var(--raise)` / `var(--call)` lint.
  - `tests/ux1-errors.test.ts` (B-9).
  - The two updated regexes.
- **`qa/scripts/smoke.cjs` (CI), deliberate updates in the drill section only:**
  - open `.dr-config summary` before `getByLabel('Số ghế')`;
  - read the play button via `.dr-spot button.dr-play`, not `button.primary`;
  - new checks:
    - Cấu hình closed on load;
    - "Accuracy: —" at 0 decisions;
    - Tiếp focused after F;
    - `aria-pressed="true"` on Fold after F;
    - desktop "Bắt đầu drill" above the fold at 1280×800;
    - nav `aria-current="page"`.

  Every other check stays as it is.
- **New `qa/scripts/ux1-tester.cjs`** (Playwright, preview port 4173). It runs desktop 1280×800 and phone 390×844
  (`isMobile`, `hasTouch`) and checks every AC above:
  - scrollWidth on each tab and with the report open (force ≥ 3 mistakes by answering against the best action);
  - the ICM `$EV (% pool)` bounding box;
  - the U-5 reproduction;
  - the Space-after-start reproduction;
  - hints hidden on touch;
  - button sizes on coarse pointers;
  - the sticky "Lưu";
  - focus-ring outline widths;
  - the skip link;
  - `getByLabel('Email')`;
  - the stage override note and reset;
  - Vietnamese errors in Equity ("foo", and a conflicting board).
- **Re-run and keep green (update setup steps deliberately if the closed Cấu hình blocks them; note each change in the
  QA report):**
  - `b6-tester.cjs`, `ta-tester.cjs`, `tb-tester.cjs` and their `-explore` variants;
  - `b6-tester-probe-*.cjs`;
  - `tournament-settings.cjs`;
  - `b2-tester.cjs` and `b2-verify.cjs` (ICM column indexes).
- **QA round:** tester, reviewer and performance-engineer. A poker-critic is not needed (no maths). Add the ux-critic
  for a re-check of D-1 / D-2 / D-4 / D-5 / D-6 at 1280 and 390.

#### Budgets
- **Total:** all emitted JS + CSS grows by ≤ 2 KB gz (sum over `dist/assets`, measured against `origin/main`).
- **`bundle.index.css`:** today 8.98 KB raw / 2.71 KB gz against a 9.5 / 2.9 budget.
  - Expected growth +1.5 KB raw / +0.5 KB gz (tokens, focus ring, mobile cards, sticky footer, `.kbd`), so it will
    exceed the budget.
  - Re-base it to 1.15× the measured size, with the written reason in `"_doc_ux1"`: an a11y / mobile baseline that
    must apply app-wide, so it cannot be lazy.
  - Hard cap: +0.8 KB gz.
- **`bundle.DrillTab.js`:** stays within its unchanged 37.1 / 14.4 KB (growth ≤ 0.5 KB gz). The T-B process rule
  holds: do not raise it.
- **`bundle.DrillRun.js`:** stays within its 12.8 / 5.7 KB.
- **All other bundles:** within their current budgets.
- **No timing budget may regress:** `app.drill.next`, `app.drill.firstSpot`, `app.tab.*.tti`. The focus and scroll
  calls run once per hand.

#### Estimated size

| Area | Lines |
|---|---|
| `styles.css` (tokens, mapping, focus, mobile, footer, kbd) | ~90 |
| DrillTab (landing, grading disclosure, stage note) + DrillStatsLine | ~80 |
| DrillRun (focus, chosen / best marking, scroll, kbd spans) + TrainerTab spans | ~60 |
| IcmTab (merged column, hint), SessionReport (card class), Equity aria-live | ~40 |
| RangeGrid / StudyTab / SolverTab / MultiPushFold / DrillFeedback colours | ~25 |
| App (nav aria, skip link), Auth (label), TournamentSettings(+Drawer) footer / close / copy | ~25 |
| `lib/drill.ts` helper, `cards` / `hands` / `equity` messages | ~40 |
| vitest (ux1, ux1-errors, regex updates) | ~120 |
| `ux1-tester.cjs` + smoke updates + other tester setup fixes | ~280 |
| `bench/budgets.json` | ~5 |
| **Total** | **≈ 765** |

#### Out of scope (deferred, with the reason)
- **Full design system (B-73):** `HandGrid`, `ActionLegend`, the type / space scale, the Nash single-hue ramp,
  side-by-side grid + detail, and Preflop label contrast.
  - It touches every grid, including `PreflopStudy.tsx` / `preflop.css`, which are reserved for B-43.
  - It is an L-size refactor, and it should land with the brand phase (B-75) so the colours are chosen once.
- **Nav / header redesign (B-70):** the scrollable tab strip or bottom bar, the login popover, and the U-7 header jump.
  - It needs a design decision (bottom bar vs strip), changes the App / Auth structure, and moves every tab selector the
    QA scripts use. Too big for a quick-win cycle.
- **Drill from the settings' per-seat stacks and bounties (B-58):** this changes spot generation (`lib/drill.ts`, the
  worker path), replay rebuilding and the history format.
  - It needs poker-critic input on which nodes a fixed final table deals.
  - It is the top candidate after B-43, not a quick win.
- **Satellite drill scenarios (B-60):** content. The poker-critic must first define the "safe stack" spots and the
  meaning of the bb equivalent under satellite ICM.
- **PKO default bounty (B-61):** this may be a model issue (the bounty-to-chip conversion at mid stage), not a default.
  The poker-critic must assess it before any change; changing a default by fiat could hide a real bug.
- **Beginner mode and glossary (B-66):** an L-size feature that needs a content plan. UX-1 only removes the wall of
  text from the landing (B-52).
- **Copy pass (B-71):** it renames buttons that QA scripts select by name ("Solve" → "Tính Nash"). Do it as its own
  package, with a smoke sweep.
- **Roving-tabindex grids and keyboard Ranges painting (B-72):** they touch all grid components, including Preflop.
- **Also deferred:** the mid drill stage (B-59), drill-copy contradictions (B-65, which need lib changes plus a
  poker-critic look), empty states (B-74) and the legacy cash mode (B-67, a product decision).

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
| B-19 | Nash chart: a locally stored computed chart overrides a later-shipped chart for the same setup (skip shipped setups in loadStoredCharts; rewrite storage tests) | bug | code-review B-4 | low | — |
| B-20 | Study: satellite where all remaining players have seats → ICM break-even/diff meaningless; warn 'ICM không áp dụng' and make reportDiff respect the EV-neutral band; settings should warn seats ≥ players left | bug | QA B-5 verify T-1 | low | — |
| B-21 | Study: call-node title shows hero stack instead of effective stack with per-seat stacks | polish | QA B-5 verify | low | — |
| B-22 | Drill: first ICM bubble/ITM spot p90 ~9–10 s (> 8 s budget); parallel ICM payoffs across workers (perf F-1 opt 3) or runtime spot pool in IndexedDB. Dogfood U-9 (production, 1,000 runners, bubble, ICM, call + shove, 5–20bb): with quick answers the pre-solve does not keep up, and every 3rd–4th hand waits 1.8–4.8 s (3.8 s, 0.01, 0.01, 1.8 s, 0.01, 0.01, 2.8 s). `app.drill.next.icm` assumes 3 s on each feedback, so also bench a 1 s answer cadence (Cấp 4, timebank) | perf | QA B-6 perf + dogfood U-9 | med (raised: user-visible) | 2 |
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
| B-41 | Drill: persist the Tự chọn RNG / speed toggles and timebank seconds (localStorage per user, like the level state; in memory only since T-B) | feature | QA T-B tester note / fixer | low | 2 |
| B-7 | rangeToString exports freq < 0.005 as 0.00 (lost on re-import) | bug | QA r1 O-1 | low | — |
| B-8 | parseFreq accepts 0x1 / 0b1 / 1e0 | bug | QA r1 O-2 | low | — |
| B-9 | Range-parse and equity errors are in English (dogfood 2026-12-10 U-11: "Could not deal…", "Cannot parse token: foo" in the Equity tab) → **UX-1** | polish | QA r1 O-3 + dogfood U-11 | 6 (2×3÷1) | — |
| B-10 | Typecheck tests/ (tsconfig includes only src) | chore | QA r1 | low | — |
| B-11 | Requests to a dead worker never settle (restart worker on failure) | bug | code-review r1 | low | — |
| B-12 | ICM engine approach (for B-2): Malmuth–Harville with memoised subsets over players at the table only (O(n·2^n)), `payouts.slice(0, playersLeft)` + locked-in cash; Monte Carlo / top-k bucketing for big fields; never permute finishing orders; fill the `pending` ICM budgets in bench/budgets.json | perf note | QA B-1 F-5 | high | 2 |
| B-13 | Push/fold solve 0.75–0.95 s per spot: stop on exploitability target, precompute 1–20bb grid as lazy JSON (per ante option), skip zero-weight rows; verify max Δfreq ≤ 0.01 | perf | QA B-1 F-6 | med | 2 |
| B-14 | Satellite: leftover cash for the first non-seat place; decide whether PKO + satellite combinations are allowed | feature | QA B-1 P-10 | low | 2 |
| B-15 | Payout realism follow-ups: calibrate curves on real fixtures (WSOP 2023 Main, one GG, one Stars table); preview "1st = X× buy-in, FT = Y%"; "N left / M paid" control; bubble factor next to chipEV results; tie open size to stack depth; keep EventType extensible (Spin / Mystery) | idea | QA B-1 poker-critic ideas | low | 2 |
| **Dogfood 2026-12-10** (`qa/reports/dogfood-2026-12-10/`; score = impact 1–5 × confidence 1–3 ÷ effort S1 / M2 / L4; **PC** = needs poker-critic input before any change) | | | | | |
| B-50 | Mobile overflow at 390px: session-report "lỗi nặng nhất" table widens the whole page to ~540px (`.two-col` `1fr` → `minmax(0,1fr)`, stacked mistake cards); ICM $EV columns hidden off-screen with no hint → **UX-1** | bug | dogfood U-6a/b, D-4 | 12 (4×3÷1) | — |
| B-51 | Drill focus + answer marking: Space toggles a focused checkbox (U-5) or re-deals via the focused "Chia lại"; after answering, the chosen action is not shown (Shove stays primary-green after a Fold); focus "Tiếp", `aria-pressed` + grade outline, "✓ tốt nhất" badge → **UX-1** | bug | dogfood U-5, D-6 | 12 (4×3÷1) | — |
| B-52 | Drill landing: "Bắt đầu drill" below the fold (about 3 screens down on a phone); Cấu hình collapsed by default, grading text in a "Cách chấm điểm" disclosure, one-line intro; empty session shows "Accuracy 100.0" → "—" → **UX-1** | ux | dogfood D-2, U-13 part | 12 (4×3÷1) | — |
| B-53 | Touch: keyboard hints "(S) (F) (Space)" shown on phones; drill buttons 36px tall; situation line scrolled above the fold when a hand is dealt → **UX-1** | ux | dogfood U-6c/d, D-5 targets part | 9 (3×3÷1) | — |
| B-54 | AA contrast (red text 4.20 / chips 3.62, labels on fills 1.9–2.9, input borders 1.32) + global `:focus-visible` ring + nav `aria-label` / `aria-current`, skip link, email label, Equity `aria-live` → **UX-1** | a11y | dogfood D-5 part, D-11 part | 9 (3×3÷1) | — |
| B-55 | One action palette (`--act-fold/call/raise/allin` = Okabe–Ito, as `PF_COLORS`) on every non-preflop grid, the drill seats and buttons; feedback colours (`--good/--warn/--bad`) separate from action colours (docs/DESIGN-TOKENS.md) → **UX-1** | ux | dogfood D-1 part | 9 (3×3÷1) | — |
| B-56 | Drill stage silently differs from the settings stage (settings "Giữa giải" → drill "Đầu giải", no note); show a "khác thiết lập giải" / "gần nhất" note and a reset; drawer copy no longer promises per-seat stacks in the drill → **UX-1** | ux | dogfood D-8, U-1 UI part | 9 (3×3÷1) | 2 |
| B-57 | Settings drawer: Lưu / Huỷ / Mặc định only at the bottom of a long scroll → sticky footer; ✕ close 40×40 → **UX-1** | ux | dogfood D-9 part | 9 (3×3÷1) | — |
| B-58 | Drill "Bàn của tôi": deal spots from the settings' per-seat stacks, bounties, hero and button seat (FT / any stage), instead of random 5–15bb stacks and random bounties (21.25×) — the drawer says every tool uses the settings. Replays and history must carry the fixed table. **PC light:** which nodes a fixed table deals (opens of the hero's seat; calls vs each earlier seat; skip non-decisions) | bug (high) | dogfood U-1, U-15, U-8 part | 7.5 (5×3÷2) | 2 |
| B-59 | Drill realism: a "mid" drill stage (players left / avg stack from the settings, needs the `drill_decisions_stage_check` schema change) and levels that move through stages (mid → bubble → FT) instead of "Đầu giải · 1.000/1.000" chipEV at every level, Cấp 4 included. **PC:** model at mid (chipEV vs ICM far from the money), stack ranges per stage | feature | dogfood U-8, D-8 | 3 (3×2÷2) | 2 |
| B-60 | Satellite drills: hero is always shorter than average, so every answer is "shove any two". Add stacks around / above average and a "ghế an toàn" (safe-seat) scenario where big stacks fold AA; explain the ICM → bb conversion ("EV call − fold −34.80bb" with 15bb at risk). **PC required:** define the scenarios and whether the hero-chip bb equivalent is meaningful when chips beyond a seat are worth ~0 | content | dogfood U-3 | 4 (4×2÷2) | 2 |
| B-61 | Default PKO push/fold (GG PKO, mid stage, 10bb, ICM + bounty) gives "UTG shove 100%, BB call 75.9%" with "Bounty ≈ 15bb (150% stack)". **PC required first:** is this a model bug (bounty-to-chip conversion at mid stage, average bounty (field / left)^progressive vs starting stack) or a realistic but unlucky default (10bb at mid stage)? Then fix the model or change the default (e.g. 20bb, or a bounty / stack ratio check with a warning). No change by fiat | content (high, pending PC) | dogfood U-2, U-8 part | 4 (4×2÷2) | 2 |
| B-62 | Preflop 15–60bb review: BTN RFI 25bb (8-max, BB ante, 2bb, chipEV) folds 98s–54s, T7s, T9o but opens Q8o, K3o, K2o, Q5s, J9o and jams 22 100%. This is not covered by the labelled P3-1a limits (BB-only flats → B-47, small 3-bets rare → B-44, chipEV, realization). **PC required:** report whether the cause is the realization model (no playability credit for suited connectors → B-49), the fold / call / jam truncation after a 3-bet, or a bug; compare with the §5.4 bands. No range edits without the report | content | dogfood U-4 | 2 (4×1÷2) | 3 |
| B-63 | Preflop Study default nodes: "Gặp open raise" opens on UTG+1 vs UTG and "Gặp open all-in" on an empty node ("UTG gần như không open all-in ở 25bb"); default to BB vs BTN and BB vs SB jam. Touches `PreflopStudy.tsx` → after B-43 merges (or inside B-43 if it fits) | ux | dogfood U-4 | 9 (3×3÷1) | 3 |
| B-64 | ICM tab: merged outside-table field groups show identical $EV (33.7bb and 81.9bb groups both 1.26 buy-in, above a 40bb seat at 1.01): an artefact of the merged-field approximation displayed as real. Show merged groups as one row (or flag "gộp, xấp xỉ") so values stay monotone; with B-18. **PC light:** confirm the display rule | bug | dogfood U-10 | 4.5 (3×3÷2) | 2 |
| B-65 | Drill copy contradictions: (a) "Equity 46.4%; cần ≈ 46.4% → không đủ" while the solver calls 75% and grades Best (near-tie wording, `drillExplain.ts`; **PC** check); (b) a "tay hỗn hợp" RNG line on a pure hand; (c) a 0.00bb timeout listed among "lỗi nặng nhất" | bug | dogfood U-12 | 6 (2×3÷1) | 2 |
| B-66 | Beginner mode: short intros, tooltips / glossary for jargon (Accuracy, Best/Correct, bb tương đương, % pool, bubble factor, exploitability, node, cover, FGS, Malmuth–Harville) | feature | dogfood U-13, D-7 jargon | 2 (4×2÷4) | 6 |
| B-67 | Cash / legacy content in a tournament app: "Preflop RFI (cash, cũ)" is the second drill mode, Ranges uses 6-max 100bb cash presets, HU push/fold says "không có ante". Move it behind "Chế độ cũ" or remove it (product decision; smoke selects the RFI button) | ux | dogfood U-14, D-7 | 6 (2×3÷1) | — |
| B-68 | ICM: Future Game Simulation (FGS) option next to Malmuth–Harville (ROADMAP "FGS later") | feature | dogfood U-15 | 1 (2×2÷4) | 2 |
| B-69 | Study "Theo thiết lập (ghế 4: BB → SB)": with hero = BB, the open-shove node silently switches the hero to SB with the SB's 28bb in the title next to "stack hiệu dụng 8bb"; say why and show the effective stack (with B-21) | polish | dogfood U-16 | 6 (2×3÷1) | 2 |
| B-70 | Nav / header redesign: the mobile header is 298px (35% of the screen, tabs on 4 rows); the desktop nav wraps; the header jumps ~40px when "Đã lưu trên máy này" appears. Tab strip or bottom bar ≤ 112px, login popover, short settings chip | ux | dogfood D-3, U-6e, U-7 | 6 (4×3÷2) | — |
| B-71 | Copy pass: one term per concept ("Gặp shove", "Gặp open raise"), Vietnamese button verbs ("Tính Nash" for "Solve"), the session report's "bỏ (fold) → tất tay (shove)" aligned with the app, assumptions behind one "xấp xỉ" disclosure, tab names. Smoke sweep needed | ux | dogfood D-7 | 4.5 (3×3÷2) | — |
| B-72 | A11y II: roving tabindex + arrow keys on 13×13 grids (169 tab stops today), Ranges cells as buttons with keyboard paint, sub-mode toggles as tablists / `aria-pressed`, `aria-live` on Study / ICM status lines | a11y | dogfood D-11 rest | 4.5 (3×3÷2) | — |
| B-73 | Design system (docs/DESIGN-TOKENS.md Part 2): `HandGrid` replacing the 4 grid implementations, `ActionLegend` on every grid (Push/Fold and the drill mini grid have none), single-hue Nash ramp (colour-blind safe), Preflop label contrast, grid + detail side by side ≥ 1100px, larger phone labels, type / space / radius scales, 40px touch targets, drawer field groups (hide "Tốc độ"), active tab ≠ primary button. Retire the `--raise` / `--call` aliases | ux | dogfood D-1 rest, D-5 rest, D-9 rest, D-10, critic "design system" | 2 (4×2÷4) | — |
| B-74 | Empty / loading states: placeholder grid before Solve on Push/Fold multi and HU, equity bars, "Bắt đầu drill" CTA in the empty history, explain disabled buttons | ux | dogfood D-12, D-5 part | 6 (2×3÷1) | — |
| B-75 | Brand identity (ROADMAP "Brand identity"): name, logo, display font with Vietnamese diacritics, signature colour that is not an action colour, Vietnamese grade names / badge shapes; user approves name and logo | feature | dogfood D-13 + ROADMAP | 1.5 (3×2÷4) | — |
| B-76 | Toolchain majors: vite 5→8, vitest 2→5, @vitejs/plugin-react 4→6, typescript 5→7 (clears 6 dev-only `npm audit` findings incl. 2 critical tinypool via vitest; prod audit 0); bench / build:preflop must stop calling `node_modules/vite-node/vite-node.mjs` | chore | PM FIX-1 triage (stale Dependabot major branches) | 4.5 (3×3÷2) | — |
| B-77 | React 18→19 (+ @types/react, @types/react-dom), @vercel/analytics 2, @vercel/speed-insights 2; full smoke + tester re-run (after B-76) | chore | PM FIX-1 triage (stale Dependabot major branches) | 2 (2×2÷2) | — |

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

Recommendation: run one poker-critic preflight on B-60 / B-61 / B-62 while UX-1 and B-43 are in development. Its
report goes to `qa/reports/dogfood-2026-12-10/poker-critic.md`.

**Queue after B-43 and UX-1**
1. B-58 (high-severity bug: the drawer promise; 7.5).
2. B-61 / B-60, once the PC report lands.
3. B-63.
4. B-70.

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
| UX-1 (B-50..B-57, B-9) | Dogfood quick wins: mobile overflow, drill landing/focus/marking, touch, contrast + focus ring, action-colour tokens, stage note, sticky drawer footer, Vietnamese errors | fix/ux-dogfood-1 |
| B-43 | P3-1b: shipped preflop grid (189 files, content-hash dir), lazy loader, instant stack switching, P-1 off-path EV fix | feat/P3-1b-preflop-grid |
| B-40 | `bundle.display.js` budget: verified on main (0.35 KB raw / 0.3 KB gz in bench/budgets.json; measured 0.29 / 0.25 KB 2026-12-10) | closed in FIX-1 triage (already on main) |
| B-39 | Bench noise note (hover.max / tableField near budget on a slow host): closed, no code change; re-open only if both fail with a normal `host.cpu.control` (perf F-6 tooling note stays) | closed in FIX-1 triage (not a bug) |
