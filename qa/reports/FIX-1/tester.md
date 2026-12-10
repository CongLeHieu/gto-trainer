# FIX-1 tester report (fix/backlog-bugs-1 @ 4d52373, worktree /home/user/wt-fix-1)

Previews: FIX-1 build on :4175. The fake-Supabase build ran on :4179. For two A/B checks, a baseline build of the
merge-base `eddee647` (main) also ran briefly on :4179, from a `git archive` in the scratchpad. No `src/` edits, no
commits and no branch switch. No `qa/reports` screenshot was changed: `b6-tester` rewrote `qa/reports/B-6/tester-mobile.png`
and it was restored with `git checkout`. `b4-tester` writes to `/tmp`.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm test` (before the new file) | pass: 52 files, 941 tests |
| `npm test` (with the new `tests/fix1-edge.test.ts`) | **1 fail** / 966 (T-2, a real bug, left failing on purpose) |
| `npm run build` | pass |
| smoke.cjs | pass 149/149 |
| fix1-tester.cjs (+ auth build on :4179) | pass 49/49 (after T-4; first run with a `*.supabase.co` fake URL crashed on the Ranges signed-in step) |
| ux1-tester | pass 70/70 |
| b6-tester | pass 79/79 |
| ta-tester | pass 41/41 |
| tb-tester | pass 56/56 |
| p3-tester | pass 31/31 |
| p3b-tester | pass 27/27 |
| b4-tester | **fail 67/68**, reproducible 3/3 (T-1) |
| Header / nav at 390, 768, 920, 1024 and 1440 (new `qa/scripts/fix1-tester-explore.cjs`) | pass. Notes in T-3 and T-6 |
| Login popover at 390, 768 and 1440 | pass. Minor a11y note in T-3 |
| B-7 / B-8 in the Ranges UI | pass. Round-trip instability in T-2 (and T-5, which predates FIX-1) |
| B-11 worker crash, simulated in the browser | pass |
| B-19 stored shipped chart, A/B against main | pass (main fails the same check, so the check tells the builds apart) |
| B-63 Preflop defaults for each settings hero (seats 1–8) | pass. Product note in T-7 |
| B-74a empty states (Equity at 390 and 1280; Nash placeholder via fix1-tester) | pass |
| Console / page errors, every tab, 390 / 768 / 1440 | none |
| Budgets | index.js +1.2 KB raw / +0.47 KB gz vs main (ok). CSS: see T-6 |

## Findings (by priority)

### T-1 (major for the "keep green" list, test-side) b4-tester "mobile second tap switches info" fails on FIX-1 and passes on main
- **Repro:** `node qa/scripts/b4-tester.cjs http://localhost:4175/` fails 3 of 3 runs with
  `FAIL mobile second tap switches info -- J7s: UTG shove ở mọi stack ≤ 4.5bb.` For the trace, run
  `node qa/scripts/fix1-tester-b4tap-probe.cjs http://localhost:4175/` (it logs the events).
- **Cause (reproduced):** the B-70 header is shorter (105px instead of 268px on main), which changes which taps need a scroll.
  - On FIX-1, `QJs` is on screen and gets tapped without a scroll. `22` sits at y=1058 > 844, so Playwright scrolls 647px before the tap.
  - The tap on 22 does fire on 22 (pointerdown, click and mouseover all land on `22`).
  - Chromium then sends one more synthetic `mouseover` at the old pointer position (209,186), the spot where QJs was before the scroll. That point is now `J7s`. `Cell onMouseEnter → setHover` (`src/components/NashChart.tsx:260`) moves the info to J7s.
  - On main, the first tap scrolled, so the second tap needed no scroll and the test passed.
  - With an explicit `scrollIntoViewIfNeeded()` before the tap, FIX-1 also passes (probe with argv[3]=`scroll`).
- **Expected vs actual:** expected info `22: …`, actual `J7s: …`.
- **Assessment:** this is an emulation artifact. A stale compat mouseover after a scroll during a touch tap was not shown to
  happen on a real phone, so I do not report it as a product bug.
  - A sturdier `NashChart` would ignore `mouseenter` from touch, for example by switching on `pointerType` with `onPointerEnter` in `NashChart.tsx:260`.
  - Simplest test-side fix: in `qa/scripts/b4-tester.cjs:343`, call `await cell(m, '22').scrollIntoViewIfNeeded()` before the tap. b4-tester is not in CI.

### T-2 (minor) B-7: an exported 4-decimal string is not a fixed point just below 0.005
- **File:** `src/lib/hands.ts:144-147` (`freqToString`).
- **Repro:** Ranges → Import `AA:0.00495` → Export gives `AA:0.005`. Import that → Export again gives `AA:0.01`.
  In vitest: `rangeToString(parseRange(rangeToString(r)))` for f ∈ {0.00495, 0.00499, 0.004999}.
- **Expected:** export → import → export returns the same text. **Actual:** the value doubles on the second round trip.
  - The cause: `toFixed(4)` rounds up to "0.0050", which is trimmed to "0.005". Re-imported, 0.005 takes the 2-decimal branch and becomes "0.01".
  - AC 2 still holds, because the first trip is within 0.0001.
- **Suggested fix:** use 4 decimals whenever `toFixed(2)` reads `0.00` **or** `Number(f.toFixed(2))` differs from f by more than 0.0001. Simpler option: clamp the 4-decimal output to at most `0.0049`.
- **Test:** `tests/fix1-edge.test.ts` › "export → import → export is stable for the 4-decimal branch". It fails now and is left failing.

### T-3 (minor, a11y) The login popover stays open when focus Tabs out of it, and a later Esc pulls focus back to the header
- **File:** `src/components/Auth.tsx:50-58`. Only `keydown` Escape and `pointerdown` outside close the popover; `focusout` does not.
- **Repro** (fake-Supabase build, any width): click "Đăng nhập", then press Tab 3×.
  - Focus is now on "Preflop RFI (cash, cũ)" in main. The popover is still open (`#auth-popover` not hidden) and covers the top of the page content (y 108–182 on phones).
  - Press Esc: the popover closes and focus jumps back to the header "Đăng nhập" button.
- **Expected:** a non-modal disclosure closes when focus leaves it, without moving focus; or focus stays trapped inside.
  **Actual:** it stays open over content the keyboard user is now in, and Esc moves focus away from where the user is.
- This is not an AC failure: AC 21 only requires Esc and outside-click.

### T-4 (minor, QA docs) The fix1-tester header does not say the fake Supabase URL must be `https://fake-project.invalid`
- **File:** `qa/scripts/fix1-tester.cjs:4-5` (header) vs `:291-293`. The session key is `sb-fake-project-auth-token`, and the REST mock is `/fake-project\.invalid\/rest\/v1\//`.
- **Repro:** build with `VITE_SUPABASE_URL=https://fake-project.supabase.co`, then run the script. The signed-in step crashes with
  `waiting for getByText('Chưa có range đã lưu')`: the `listRanges` request is not mocked, so the list never loads.
- **Working build command:**
  `VITE_SUPABASE_URL=https://fake-project.invalid VITE_SUPABASE_ANON_KEY=x npx vite build --outDir <dir>`.
  With that build: 49/49.

### T-5 (minor, predates FIX-1 and the spec keeps it) A frequency in [0.995, 0.999) exports as `X:1.00`
- **File:** `src/lib/hands.ts:153`.
- **Repro:** Import `99:0.996` → Export gives `99:1.00` → Import → Export gives `99`. The string is not stable, but nothing is lost.
- AC 1 explicitly leaves this behaviour unchanged. I report it only because it looks like T-2.

### T-6 (info, budget) `bundle.index.css` is at the 13 KB limit
- **Sizes:** 13,061 B raw / 3,783 B gz. Main was 11,553 / 3,400, so the change is +1.5 KB raw / +0.38 KB gz. Vite prints `13.06 kB`.
- **Budget:** "≤ 13 KB raw / 3.8 KB gz" passes if KB = 1024 B (13,312) and fails if KB = 1000 B. The gz figure has 17 B of headroom. The perf engineer should rule on this.
- **Other sizes:**
  - index.js: 189,097 / 63,381 B (+1,245 / +483 B vs main). OK.
  - NashChart chunk: +140 B gz. OK.
  - PreflopStudy chunk: +116 B gz. OK.

### T-7 (info, product) Default facing-node landings for each settings hero (8-max, button seat 1, 25bb)

| Hero seat (pos) | RFI | Gặp open raise | Gặp open all-in |
|---|---|---|---|
| 1 (BTN, default) | BTN open | BTN vs CO | BTN vs CO **[tình huống hiếm]** |
| 2 (SB) | SB open | SB vs BTN | SB vs BTN |
| 3 (BB) | SB open (no note) | BB vs BTN | BB vs SB |
| 4 (UTG) | UTG open | BB vs BTN + note "UTG không gặp open → BB" | BB vs SB + note |
| 5 (UTG+1) | UTG+1 open | UTG+1 vs UTG | UTG+1 vs UTG **[hiếm]** |
| 6 (LJ) | LJ open | LJ vs UTG+1 | LJ vs UTG+1 **[hiếm]** |
| 7 (HJ) | HJ open | HJ vs LJ | HJ vs LJ **[hiếm]** |
| 8 (CO) | CO open | CO vs HJ | CO vs HJ **[hiếm]** |

- All of these match AC 13/14.
- Two observations for the PM / poker-critic:
  1. With the **default** settings, "Gặp open all-in" opens on a node marked "tình huống hiếm" (BTN vs CO jam at 25bb). The same happens for every hero from UTG+1 to CO. AC 14 says this is unchanged, but it is the first thing a default user sees on that radio.
  2. A BB hero on RFI is silently clamped to SB with no note. A facing UTG hero, by contrast, now gets "UTG không gặp open → BB". A matching "BB không open → SB" note would be consistent. This is new scope, not a bug.

## Verified OK (exploration details)

- **Header:**

  | Width | Height | Tab strip | Settings chip |
  |---|---|---|---|
  | 390 | 105px | one line; navSW 563 > CW 358, page scrollWidth 390; right-edge mask | truncated to 157px; `title` = full summary |
  | 768 | 105px | one line, no overflow | not truncated |
  | 920 | 56.8px | one row, no mask | truncated to 105px (`⚙ GGPoke…`); `title` = full summary |
  | 1024 | 56.8px | one row, no mask | truncated to 209px |
  | 1440 | 56.8px | one row, no mask | not truncated |

  - At every width the active tab is fully inside the strip for all 6 tabs, and `scrollY` stays 0.
  - Keyboard:
    - Tab order runs through the 6 tabs, the chip, then main.
    - Keyboard focus on the last tab scrolls it into view.
    - Enter activates a tab.
    - Arrow keys do nothing. That matches the spec: roving tabindex is B-72.
  - The save toast moves neither the header, nav nor main (Δ 0 at all widths), stays inside the viewport, and hides after 6 s and on click (fix1-tester).
- **Popover** (390 / 768 / 1440):
  - It opens inside the viewport with focus in `#auth-email`, and the header height does not change.
  - It is on top of page content.
  - Esc, outside click and toggle all work, with focus returning to the button.
  - A sign-in error ("Failed to fetch", network aborted on purpose) shows inside the viewport.
  - Signed in at 390, the email is ellipsised with `title`, and "Đăng xuất" is present.
- **B-8 UI:** every invalid form gets the Vietnamese error, and the error clears after a valid import.
  - Invalid forms tested: `0x1 0b1 0o1 1e0 1e-1 Infinity +0.5 -0 0.5.5 % 50%% 1.5 101% "" ::0.5`, Arabic-Indic and full-width digits.
  - Accepted: `0.5 .5 1 1. 50% 12.5% 0 100% 1.% 0050%`.
- **B-11** (Worker wrapped by an init script that fires an `error` event instead of posting):
  - Equity shows "Worker lỗi: simulated crash", and the button returns to "Tính equity".
  - The next compute spawns worker #2 and succeeds (44.6% / 55.4%).
  - After two crashes in a row it recovers on a 4th worker.
  - No console errors.
- **B-19:** I computed the 8-max BB 0.5bb chart on demand and relabelled the stored file as `8|bb|1`. I injected it into a new context's localStorage, under the shipped key `8|bb|1`.
  - On FIX-1 the shipped values show.
  - On main the stored values show (`…16,12,9.5*…` vs shipped `…20+,15.5,12…`).
- **B-74a:** Equity shows "—" ×2, no `.eq-bar`, and the hint at 390 and 1280.
  - After a result, editing an input resets the rows to "—" and brings the hint back.
  - Invalid input ("ZZ") shows the error and hides the hint.
  - The Nash placeholder and Ranges signed-in empty state pass in fix1-tester.
- **No regressions:** with each tab visited at 390 / 768 / 1440, there was no horizontal overflow, no error boundary and no console or page errors.

## New tests

`tests/fix1-edge.test.ts` (25 tests; 24 pass, 1 fails = T-2):
- **B-7:**
  - 3- and 4-decimal outputs are trimmed and never read 0 (1e-12, MIN_VALUE, 0.00005, …).
  - Several tiny classes survive in one range.
  - Fixed-point stability for typical frequencies (passes) and for the 0.00495–0.004999 band (**fails**, T-2).
- **B-8:**
  - Accepted: leading zeros, `1.%` (= 1%), `.5%`, `100.0%`, `0.%`.
  - Rejected: non-ASCII digits, `.`, `.%`, `%5`, `100.01%`, `1.0001`, `NaN`, a second `:`, U+2212 minus, NBSP, `0_5`, `1n`.
  - The raw token appears in the error.
  - Frequencies work on `+`, `-` and suited/offsuit tokens.
- **B-11:**
  - A crash with nothing pending: the worker is dropped and the next request respawns.
  - All pending requests reject with the default text when the message is empty.
  - Late progress from a dead worker is ignored.
  - Two crashes in a row are handled.
  - An abort after a crash is a no-op.
  - `terminate()` after a crash is harmless.
  - A respawn that throws rejects only that request.
- **B-19:**
  - No shipped key is ever read back.
  - Hand-stored shipped entries do not count against `STORED_CHARTS`.
  - A `none` ante with a stray amount is shipped and not stored.
  - A corrupt list is repaired on write.
- **B-63:**
  - 9-max / 6-max UTG → BB defaults.
  - An explicit opener is kept when UTG becomes the BB.
  - An explicitly picked BB vs SB jam shows no note.
  - Out-of-table `heroFromBb` is clamped.
  - `defaultOpenerOf` for n = 8 / 3 / 2.
  - `facingHeroNote` labels at 9-max and 3-max.

## Scripts added (qa/scripts)
- `fix1-tester-explore.cjs [base] [authBase] [sections]`: covers header widths, popover, Ranges B-7/B-8, B-11 crash, B-19 shadowing, B-63 per seat, empty states and all tabs.
- `fix1-tester-b4tap-probe.cjs [base] [scroll]`: the event trace for T-1.
