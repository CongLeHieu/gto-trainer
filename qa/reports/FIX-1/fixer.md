# FIX-1 fixer report

- Worktree: `/home/user/wt-fix-1`, branch `fix/backlog-bugs-1`, on top of c11b3e0.
- Inputs: `qa/reports/FIX-1/reviewer.md` and `qa/reports/FIX-1/tester.md`.
- Nothing was committed.
- No B-58 file was touched: drill.ts, DrillTab, DrillRun, drillExplain/DrillFeedback, tournament.ts, pushfoldMulti.ts, study.ts, StudyTab, MultiPushFold/SolverTab, IcmTab, TournamentSettingsDrawer and bench/budgets.json are all unchanged.

## Findings

| ID | Status | Files changed | Test |
|---|---|---|---|
| R-1 header overlaps nav at 901–1000px | fixed | `src/styles.css` | 3 new checks. fix1-tester: `FIX-1 R-1 901/960` with an injected long email, and `960 signed in` with a real fake-Supabase session. smoke: `header (960, signed in with a long email)` |
| R-2 popover above the settings drawer | fixed | `src/components/Auth.tsx`, `src/styles.css` | fix1-tester `FIX-1 R-2 1280/390` |
| R-3 / T-3 popover stays open after Tab-out; Esc steals focus | fixed | `src/components/Auth.tsx` | fix1-tester `FIX-1 R-3 …` (2 checks per width) |
| R-4 error/warning toasts auto-hide and look like success | fixed | `src/components/TournamentSettings.tsx`, `src/styles.css` | fix1-tester `FIX-1 R-4` (signed in, upsert answered 500) |
| R-4 "related": live region mounted already filled | deferred | — | Rated PLAUSIBLE only; the change is not cheap without a screen-reader check |
| R-5 / T-6 CSS budget | fixed | `src/styles.css`, new `src/components/NashChart.css`, `src/components/NashChart.tsx` | Measured below |
| R-6 sign-in result lost when the popover is closed | fixed | `src/components/Auth.tsx` | fix1-tester `FIX-1 R-6 1280/390` |
| T-1 b4-tester mobile second tap | fixed (test side) | `qa/scripts/b4-tester.cjs` | b4-tester 68/68 |
| T-2 freqToString fixed point just below 0.005 | fixed | `src/lib/hands.ts` | `tests/fix1-edge.test.ts` (failing test now passes) + new case in `tests/fix1.test.ts` |
| T-4 fake URL not documented | fixed | `qa/scripts/fix1-tester.cjs` (header comment) | — |
| T-5 [0.995, 0.999) exports as `:1.00` | not changed | — | Predates FIX-1; the spec (AC 1) keeps this behaviour |
| T-7 BB hero on RFI silently shown as SB | fixed | `src/lib/preflopStudy.ts` | New case in `tests/fix1.test.ts` |

## How each finding was fixed

### R-1: header overlap
- `.hdr-user` is now `flex: 0 1 auto; min-width: 0`, so the email ellipsis shrinks before the settings chip does.
- `justify-content: flex-end` is replaced by `.hdr-tools > :first-child { margin-left: auto }`. An overflow now goes to the end side, never over the nav.
- Measured with a long email:

| Width | Settings chip left | Nav right edge | Chip width | Page scrollWidth |
|---|---|---|---|---|
| 901 | 719 | 703 | 76px | 901 |
| 960 | 719 | 703 | 99px | 960 |

  Before the fix, at 901 the chip started at 643, overlapping the nav by 60px, and was 26px wide.

### R-2: popover above the settings drawer
- `SignIn` reads `useSettingsDialogOpen()` and closes the popover when the dialog opens.
- `.hdr-toast` and `.hdr-popover` are now at z-index 40. That is below the drawer backdrop (50) and above the drawer's sticky footer (1).

### R-3 / T-3: Tab-out and Esc
- A `focusout` listener on the popover box closes it when `relatedTarget` is outside the box. Focus is not moved.
- A `null` relatedTarget is ignored. That covers clicks on non-focusable areas (the outside-pointerdown handler deals with those) and switching windows.
- Esc refocuses the button only if focus was inside the popover.

### R-4: toasts
- Only plain success statuses auto-hide: `Đã lưu trên máy này` and `Đã lưu (máy này + tài khoản)`. They hide after 6 s, or on a click outside the toast. A click on the toast itself no longer hides it.
- A status with a `; …` part (account error, "không bị ghi đè", "quá lớn") is different:
  - it uses `.warn` instead of `.ok`;
  - it does not auto-hide;
  - it has a "×" button (`aria-label="Đóng thông báo"`);
  - it also clears when the settings dialog is opened again, as before.
- The toast now uses `className="panel"`. Its own rule is reduced to `.hdr-toast.panel { padding: 6px 10px }`, which was one of the reviewer's trims.

### R-6: lost sign-in result
- When the OTP result arrives and the popover is closed, the popover reopens in a "show" state. It does not take focus, so the message stays visible.
- If the settings dialog is open at that moment, the reopened popover sits under the drawer backdrop. It is visible once the dialog closes.

### R-5 / T-6: CSS budget
- The Nash chart rules (`.nc-placeholder*`, `.nc-cell*`, `.nc-legend`, `.nc-info`, `.nc-controls`, `.nc-mixed`, `.nc-foot`) moved to the lazy `src/components/NashChart.css`, which `NashChart.tsx` imports.
- `.nc-swatch` stays in `index.css`, because PreflopStudy and StudyTab also use it.
- Trims:
  - `.hdr-toast` now uses the `panel` class (see R-4).
  - `.eq-row { row-gap }` is removed.
  - The coarse-pointer header rule is merged into the existing `@media (pointer: coarse)` block.
- The `.nc-placeholder span` → `.cell` merge was not applied. The placeholder rules now live in the lazy file, and the merge would have put bytes back into `index.css`.

### T-1: b4-tester mobile second tap
- I tried the product fix first. The probe showed that the stale event Chromium sends after the scroll is a `pointerover`/`pointerenter` with `pointerType: "mouse"`. `NashChart` cannot tell it apart from a real mouse hover, so a `pointerType` filter would not help.
- So the fix is test-side: `scrollIntoViewIfNeeded()` before the tap at `qa/scripts/b4-tester.cjs:343`, with a comment explaining why.

### T-2: freqToString fixed point
- The 4-decimal branch is clamped to [0.0001, 0.0049]. For example, 0.00495 now exports as `AA:0.0049`, and that string is stable over export → import → export.

### T-7: BB hero on RFI
- `facingHeroNote` now also covers RFI and returns `"BB không open → SB"`. It is shown in the same `pf-hero-note` spot.
- The text facing an open is unchanged.

## CSS sizes
Measured like `bench/app.bench.mjs`: `size/1024` and `gzipSync` with the default level.

| Asset | Raw | Gzip | Share of budget |
|---|---|---|---|
| `index.css` before (QA) | 12.755 KB | 3.675 KB | 98.1% raw / 96.7% gz |
| `index.css` now | **11.892 KB** (12,177 B) | **3.526 KB** | **91.5% raw / 92.8% gz** of 13 / 3.8 KB |
| `NashChart.css` (new lazy asset) | 0.804 KB | 0.450 KB | No budget id (check.mjs shows n/a); off the first-paint path |
| `PreflopStudy.css` | 1.859 KB | 0.777 KB | Unchanged, within 1.95 / 0.83 |

- Headroom left for B-58 in `index.css`: about 1.1 KB raw and 0.27 KB gz.
- Gzip ends at 92.8%, slightly above the ~92% target. The remaining rules that could still move belong to B-58 files (`.dr-*`, `.st-*`, `.icm-*`), so I left them alone.

## Other bundles
- `index.js` is 184.90 KB raw / 61.87 KB gz, against a budget of 200 / 65.
- `NashChart.js` is 16.80 KB raw / 6.83 KB gz, against 19.7 / 7.9.
- I checked every `bundle.*` id in `bench/budgets.json` against `dist/assets`, named the way the bench names them: 0 over budget, and none above 97%.

## Command results
- `npx tsc -p .`: pass.
- `npm test`: pass, 53 files and 968 tests. This includes `tests/fix1-edge.test.ts` (25/25; the T-2 test now passes) and the 2 new cases in `tests/fix1.test.ts`.
- `npm run build`: pass.

Browser scripts were run against `npx vite preview --port 4178`. The fake-Supabase build was made with `VITE_SUPABASE_URL=https://fake-project.invalid VITE_SUPABASE_ANON_KEY=x` in the scratchpad and served on port 4179.

| Script | Result |
|---|---|
| smoke | 150/150 (+1 new 960px header check) |
| fix1-tester (4178 + auth build on 4179) | 61/61 (49 before, plus 12 new: R-1 ×3, R-2 ×2, R-3 ×4, R-4 ×1, R-6 ×2) |
| ux1-tester | 70/70 |
| b6-tester | 79/79 |
| ta-tester | 43/43 |
| tb-tester | 86/86 |
| p3-tester | 31/31 |
| p3b-tester | 27/27 |
| b4-tester | 68/68 |

- The fix1-tester R-6 step aborts an OTP request on purpose, and Chromium logs it as "Failed to load resource: net::ERR_FAILED". The script drops only that expected message, for that step only. Every other console or page error still fails the run.
- b6-tester overwrote `qa/reports/B-6/tester-mobile.png`. It was restored with `git checkout`.
- I stopped the preview servers on 4178 and 4179. The 4176 server belongs to another agent and was left running.
