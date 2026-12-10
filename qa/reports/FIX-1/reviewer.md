# FIX-1 code review (reviewer)

Scope: `git diff origin/main...HEAD -- src` on `fix/backlog-bugs-1` (worktree `/home/user/wt-fix-1`, HEAD 4d52373). Spec: "### Parallel package FIX-1" in docs/BACKLOG.md.
How I checked: read the diff and the surrounding code; ran `tests/fix1.test.ts` (16/16 pass); built the branch twice into the scratchpad (once in local mode, once with dummy `VITE_SUPABASE_*` so the sign-in popover renders); drove both builds with Playwright on throwaway ports 4189 and 4191 at 320, 390, 700, 901, 960, 1024, 1100 and 1280 px, with fine and coarse pointers; measured the CSS bench-style (`size/1024`, `gzipSync` default); and ran `git merge-tree` against `origin/feat/B-58-my-table`. Nothing under `src/` was modified.

There are no critical findings. The lib changes (B-7, B-8, B-11, B-19, B-63) are correct for every input I tried. All the problems are in the B-70 header and in the CSS budget.

---

## R-1 (major): between 901 and about 1000px, the signed-in header overlaps the tab strip. CONFIRMED

`src/styles.css:26` sets `.hdr-tools { flex: 1 1 0; min-width: 0; justify-content: flex-end }`. Line 28 sets `.hdr-user { flex: none; max-width: 16em }`.

Above the 900px breakpoint, `.hdr-tools` only gets the width left over after the h1 and the 6 tabs, which is about 200px at 960px. The signed-in block (`.hdr-user`) does not shrink and is up to 16em (about 208px). The settings button is a min-width:0 flex item with 26px of padding and border. So the content overflows `.hdr-tools`. With `justify-content: flex-end`, the overflow goes to the start side, which puts it on top of the nav.

Measured with a signed-in `.hdr-user` and an email of 33 or more characters:

| viewport | nav right edge | settings button left / width | result |
|---|---|---|---|
| 901 | 703 | 643 / 26 | overlaps the last tab by 60px, settings label gone |
| 960 | 703 | 702 / 26 | touching; only "⚙" padding visible |
| 1024 | 703 | 719 / 73 | OK but heavily truncated |

Local mode and signed-out mode do not overflow (the chip is 72px). Smoke only checks 1280 and 390, so it does not catch this.

- **Failure:** a signed-in user on a 1024 laptop window that is not maximised, or a tablet in landscape (around 960px), sees the settings chip sitting over "ICM" / "Push/Fold". The settings button shrinks to an unlabeled 26px box.
- **Fix (both lines are cheap):**
  1. Let the email shrink before the settings button collapses: `.hdr-user { flex: 0 1 auto; min-width: 0 }`. `.hdr-email` already has the ellipsis.
  2. Replace `justify-content: flex-end` with `margin-left: auto` on the first child (`.hdr-tools > :first-child { margin-left: auto }`). Overflow then goes to the end side and never covers the nav.

  As an alternative, raise the 900px breakpoint to about 1040px. Add a smoke or fix1-tester case at 960px with a long fake email injected into `.hdr-user`.

## R-2 (major): the sign-in popover (z-index 60) draws on top of the modal settings drawer (z-index 50). CONFIRMED

`src/styles.css:30` gives `.hdr-popover` and `.hdr-toast` `z-index: 60`. `.drawer-backdrop` (line 86) is `position: fixed; z-index: 50`. The popover only closes on a document `pointerdown` or Escape (`src/components/Auth.tsx:50-58`). Opening the settings dialog with the keyboard (Enter on `button.settings-btn`, or a tool link that calls `openSettings`) leaves the popover open.

- **Repro (390x844 and 1280x844):** click "Đăng nhập", Shift+Tab to the settings chip, press Enter. Then `document.elementFromPoint(<popover centre>)` returns `#auth-email`. In the screenshot, the email form floats over the drawer's "ICM, solver và study…" intro, above the modal backdrop. The input is outside the dialog's focus trap but can still be clicked.
- **Fix:** close the popover when the dialog opens. The cleanest way is for `SignIn` to read `TournamentCtx.dialogOpen` and `setOpen(false)` when it is true. Also put the header layers below the backdrop (`z-index: 40`; the spec only requires them to be above the sticky drawer footer, which is `z-index: 1`).

## R-3 (minor): focus can leave the popover while it stays open, and a later Escape anywhere pulls focus back to the header. CONFIRMED

`src/components/Auth.tsx:46-59` has no focusout handling. After opening the popover, 3 Tab presses move focus to a control outside it, and the popover stays open (`hidden=false`, `aria-expanded=true`). At 390px it covers y 100 to 166 of the page, which is the top of the tab content. The `keydown` listener is still on `document`, so the next Escape pressed anywhere (for example inside another Esc-aware control) closes the popover and calls `btn.focus()`. This moves focus away from where the user is working.

- **Fix:** add a `focusout` listener on the box: if `e.relatedTarget` is outside `box`, call `setOpen(false)` without moving focus. Only move focus back on Escape when `box.contains(document.activeElement)`.

## R-4 (minor): save failures in the toast disappear after 6 s or on any click, and they are styled as success. CONFIRMED (by reading the code)

`src/components/TournamentSettings.tsx:219-226,234`. `save()` can return `Đã lưu trên máy này; lỗi lưu lên tài khoản: <message>` or the "phiên bản mới hơn … không bị ghi đè" warning. Both now get the auto-hide toast, which closes after `STATUS_MS` or on any click anywhere, including a click on the toast itself, so the text can't be selected. Both are still rendered with the green `.ok` class.

Before B-70 the message stayed until the dialog was reopened. Now a user who clicks anything in the next moment never sees that the account sync failed.

- **Fix:** auto-hide only the plain success strings. For a status containing `lỗi` or `không bị ghi đè`, use `.warn` and keep it until the next settings open (or add a close "×"). Also skip `hide` when the click lands inside the toast.
- **Related (PLAUSIBLE):** `role="status"` is mounted together with its text. Some screen readers do not announce a live region that is inserted already filled. A persistent empty `<span role="status">` that receives the text is more reliable. The same applies to the popover `msg` (`Auth.tsx:78`).

## R-5 (minor, budget): `index.css` is at 98.1% of its raw budget. B-58 has about 245 bytes of headroom. CONFIRMED

These are bench-style numbers for this branch: `bundle.index.css.raw` = 12.755 KB against a 13 KB budget (98.1%), and `.gzip` = 3.675 KB against 3.8 KB (96.7%). FIX-1 adds about 1.43 KB of minified CSS: `styles.css` minifies to 11,486 bytes on main and 12,913 bytes on this branch. `bench/check.mjs` already warns above 97%.

B-58 adds a DrillTable UI. If any of its CSS goes into `styles.css`, the raw budget fails.

Suggested trims, in order of yield:

1. **Move the Nash chart rules (`.nc-*`, about 0.95 KB minified) into `src/components/NashChart.css`,** imported by `NashChart.tsx`. NashChart is already a lazy chunk, so its CSS becomes a lazy asset like `PreflopStudy.css`. NashChart.tsx is not a B-58 file, so this fits FIX-1. This alone brings raw to about 91%.
2. **Tell B-58 to put the DrillTable styles in a lazy `DrillTable.css`** imported by the new `DrillTable.tsx`, not in `styles.css`. Later (FIX-2 or B-58), the existing `.dr-*` rules (about 3.5 KB minified, used only by lazy Drill chunks) can move to a `drill.css` the same way.
3. Small trims inside the FIX-1 diff, about 0.25 KB together:
   - `.nc-placeholder span` (line 117) repeats most of `.cell`. Add `.nc-placeholder span` to the existing `.cell` selector and keep only `color` and `font-size`. The span is not `.cell`, so the QA selectors are unaffected.
   - `.hdr-toast` (line 31) repeats the panel look. Give it `className="panel"` the way the popover does, and keep only `padding: 6px 10px`.
   - `.eq-row { row-gap: 4px }` (line 56) can go. `.row`'s `gap: 8px` already works, and the 3px track still sits under the input.
   - Merge `@media (pointer: coarse) { header button { min-height: 40px } }` into the existing coarse block at line 111. This saves one at-rule, but the spec wanted the header CSS kept together, so it is optional.

## R-6 (minor): the popover's status message is lost if the popover is closed before the OTP call returns. PLAUSIBLE

`Auth.tsx:64-78`: `signInWithOtp` is awaited while the user can press Esc or click outside. "Đã gửi link đăng nhập tới email" or the error then goes into a `hidden` div. The user only sees it by reopening the popover.

- **Fix:** keep the popover open while a request is in flight, or show `msg` next to the button when the popover is closed.

---

## Areas checked with no finding

- **hands.ts B-7:**
  - `freqToString` never emits `0.0000`: the 0.0001 floor means the smallest output is `0.0001`, and trimming can't leave a bare `0.`.
  - 0.004 gives `0.004`, 0.0049 gives `0.0049`, 0.00004 gives `0.0001`. Values of 0.005 and above keep 2 decimals.
  - Already on main and unchanged: values in [0.995, 0.999) export as `:1.00` and re-import as 1. This is within the spec's 0.005 tolerance.
- **hands.ts B-8:** `FREQ_RE` matches AC 4 exactly. `\d` is ASCII without the `u` flag. `1.` and `.5` are valid; `.`, `%`, `+0.5`, `-0`, `1e0`, `0x1` and `Infinity` are rejected. The `[0,1]` / `[0,100]` bounds are unchanged.
- **workerClient B-11:**
  - `crash` calls `failAll` before `stop`. Rejections settle in microtasks, so any `computeLatest` continuation (`ch.next`) runs after `worker = null` and spawns exactly one fresh worker (`??=`). There is no double spawn: the eager start and `post` share the same `??=`.
  - Late `onmessage`, `onerror` and `onmessageerror` events from a replaced worker are ignored by the `w === worker` checks.
  - A worker that fails to load now fails each request once, with no retry loop.
  - The chart pool still stops every client after one crash.
  - Two older edge cases are unchanged and outside this scope: `abort` re-posting when `spawn()` throws, and a chart-pool feed whose resolve was already queued when `stopPool` ran.
- **chartStorage B-19:** `read` filters `SHIPPED_KEYS`, so lookups miss and the next `storeChart` write drops old shipped entries. `storeChart` of a shipped key returns before writing. The only consumer is `NashChart.tsx:61`, which falls through to the shipped loader.
- **preflopStudy B-63:**
  - `requestedHero` clamps to [0, n-1], and `nodePositions` then clamps facing heroes to [1, n-1]. So `shown !== asked` happens only for the UTG→BB case, and `facingHeroNote` can't fire wrongly.
  - Checked n = 2 (SB→BB, opener 0), n = 3 (BTN→BB; BTN for vsRaise, SB for vsJam) and a 9-max `heroFromBb = 8` carried to 8-max (it clamps to UTG, then BB).
  - An explicit opener is still clamped below the new hero.
  - The `useMemo` deps (`heroDefault`) are correct.
- **Tab strip:** `useTabStrip` only changes `nav.scrollLeft`, so the page never scrolls. It has no listeners or observers, so nothing leaks. At 390px every active tab ended up inside the strip, with the last tab clear of the 24px fade.
- **Header sizes:** fine pointer gives 94px at 390 and 57px at 1280. Coarse pointer gives 105px at 320 and 390 in both auth modes. `scrollWidth` equals the viewport width in every case. The nav has one `offsetTop` at all tested widths.
- **Empty states:**
  - Equity: "—" before any result, blank for rows left out of the result, bar width = equity.
  - Ranges: `saved === null` until loaded, so "Chưa có range đã lưu" does not flash before the list arrives.
  - Nash chart: the placeholder is `aria-hidden`, has no `.cell` or `.nc-grid`, and is never shown for shipped setups.

## Mergeability with origin/feat/B-58-my-table

- `git diff origin/main...origin/feat/B-58-my-table --stat`: B-58 currently changes only `docs/BACKLOG.md`.
- The only file both branches touch is `docs/BACKLOG.md`. `git merge-tree` reports one text conflict there, which is the expected one; the spec says to keep both "## Next" sub-sections.
- FIX-1 is based on the current `origin/main` (eddee64) and merges into main cleanly.
- Future risk:
  - `smoke.cjs`: FIX-1 edits only the header block (around line 26) and the preflop footer regex (around line 567). B-58's planned edits (drill, push/fold and ICM sections) are elsewhere, so git should merge them.
  - `styles.css`: FIX-1's header CSS sits at the top (lines 20-39), as the spec asked. The real collision is the CSS budget (R-5), not the text.
  - `bench/budgets.json`: if the CSS budget is raised in either branch, the other must re-check `bundle.index.css.*`.
