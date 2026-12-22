# B-66 beginner mode: code review (reviewer)

Scope: `git diff origin/main...HEAD` on `feat/b66-beginner` (7 commits, 80de3bc), checked against `docs/specs/B-66.md` and CLAUDE.md. I did not change anything in `src/`.
Repros (all under `qa/`):
- `qa/scripts/b66-reviewer-timebank.cjs`: Playwright. Needs a preview server; I built into a scratch outDir and served it on port 4177.
- `qa/scripts/b66-reviewer-shell.cjs`: Playwright, same server.
- `qa/scripts/b66-reviewer-sync.test.ts`: vitest. Run with `npx vitest run qa/scripts/b66-reviewer-sync.test.ts --dir qa/scripts`. Its assertions pass, which means the bug is present.

## R-1 (major): the drill timebank keeps running while "Thuật ngữ" or a term popover is open, so the hand times out and is scored as a mistake. CONFIRMED
- Files: `src/components/DrillTab.tsx:239-244`. The clock is only paused for `useSettingsDialogOpen()`, plus 'hidden' and 'view'. Nothing in `beginner.ts`, `Term.tsx` or `Glossary.tsx` calls `clockPause`.
- Scenario: speed mode on with a 5 s timebank (or Level 4, which forces a timebank). Start a drill, then click the header `?` (or the `EV mất` / `Accuracy` term on the drill page) and read for 6 s.
  - Repro output, dialog: `Quyết định: 1 · Accuracy: 0.0/100`, "Mistake 77: hết giờ, tính fold".
  - Repro output, popover: "Mistake 65o: hết giờ, tính shove".
  - With the dialog this is clearly a bug. The dialog is modal (`showModal`), so the user cannot answer at all while the timer runs. The answer is saved to history and to Supabase, and it counts toward level up/down.
- Fix: in `components/beginner.ts`, expose the glossary dialog open state (and the term-popover open state) as a pause source, for example `withRun((m) => m.clockPause('glossary', open))` driven from DrillTab, the same way `blocked` is. At minimum, do this for the modal dialog. For popovers, either pause the clock too, or leave it running on purpose and document that.

## R-2 (major): an `on` change that never reaches the account is undone at the next load. This happens when the 1 s debounce is cut short by a reload, tab close or sign-out, or when the write fails. CONFIRMED
- Files:
  - `src/components/beginnerSync.ts:12,15`
  - `src/lib/beginner.ts:48-50`: `mergePrefs` always gives the account `on` priority.
  - `src/components/beginner.ts:50-61`: the effect cleanup cancels the pending timer.
- Scenario: a signed-in user clicks `Tắt chế độ người mới` (or unchecks the box) and reloads or closes the tab within 1 s. The timer is dropped and `updateUser` never runs. On the next load, `useUser` returns the stored session, whose `user_metadata.gto_beginner` still says `on: true`. `startSync` then merges with the account first, and beginner mode comes back on. The same happens after an offline or 401 write: the spec says "the device copy still holds", but it holds only until the next reload. `b66-reviewer-sync.test.ts` reproduces both paths through the real `startSync`.
- Related: "Hiện lại các giới thiệu" (`seen: []`) is undone the same way. It is also undone by any other device that still has tabs in `seen`, because the merge takes the union. That second part follows the spec, but it should be stated.
- Fix: keep a "pending" marker in the device copy, for example `{on, seen, dirty: true}` or a `t` timestamp, kept out of the account payload. On sign-in, if the device copy is dirty, the device `on` wins and gets pushed. Also flush the pending write on `pagehide` / `visibilitychange: hidden` instead of only cancelling it. Add a regression test that calls `startSync` itself.

## R-3 (minor-major): the term popover's loading/failed shell cannot be reached or closed with the keyboard, and it ignores the close rules. CONFIRMED
- File: `src/components/Term.tsx:56-64`.
- Scenario: block the Glossary chunk (offline, or a redeploy removed the hashed chunk) and open `EV mất` with Enter. Repro output:
  - The shell shows `Không tải được — thử lại Đóng`, but focus stays on the trigger.
  - Tab goes to the page (`Đã hiểu`), not into the shell. The shell is portalled at the end of `<body>`, so a keyboard user cannot reach Retry or Đóng.
  - Esc does nothing (`after Esc, shell count: 1`).
  - A pointerdown outside does nothing (`after outside click, shell count: 1`).
  - Scroll and resize leave it floating at the position computed at render time.
  - It has no vertical flip or clamp: `top: r.bottom + 6`, so near the bottom of the viewport it goes off-screen, which breaks AC6.
  - In the normal "Đang tải…" state on a slow network the same gaps apply, until the chunk arrives.
- This breaks spec §3 (focus moves into the popover; closes on Esc, outside pointerdown, Tab out, scroll and resize). AC5 also requires Esc to return focus to the trigger.
- Fix: move the listeners and focus logic into a small shared hook in the index chunk (it is about 15 lines) and use it in both the shell and `Popover`. Alternatively, give the shell `tabIndex=-1` with focus on mount, plus a keydown listener (Esc and stopPropagation) and an outside-pointerdown close.

## R-4 (minor): the header `?` fails silently when the chunk does not load, and on a slow network the dialog can pop open long after the click. CONFIRMED (silent failure) / PLAUSIBLE (late open)
- File: `src/components/beginner.ts:88-92`. `openGlossary` swallows the rejection, and nothing tells the user that a load is in progress.
- Scenario: offline, clicking `?` does nothing (repro: `dialog open after ? with chunk blocked: 0`). On a 3G network, the user clicks `?`, gets no feedback, moves on to a drill hand, and a modal opens over the hand a few seconds later. Combined with R-1, this costs them the hand.
- Fix: set `aria-busy` or show a small spinner on the button while loading, and show an inline error or a toast with "thử lại" when the load fails. Drop the late open if focus has moved elsewhere since the click.

## R-5 (minor): a device's default `on` value gets written to the account as if the user had chosen it, and it overrides other devices. PLAUSIBLE
- Files: `src/components/beginner.ts:20-25` with `beginnerSync.ts:15-17`.
- Scenario: an existing user's laptop has app data, so its default is OFF. The user signs in on a new phone first, after release. The phone has fresh storage, so its default is ON, and `startSync` writes `{on: true}` to the account. When the laptop next signs in, the account `on` wins, and the experienced user's laptop now shows intros and term buttons. This goes against the spec's intent that a returning user starts with beginner mode off. The outcome depends on which device loads first.
- Fix: only write `on` to the account once the user has explicitly toggled it. For example, store `on` as `undefined` until it is chosen and keep the default local only. Then the account `on` is "set" only by a real choice.

## R-6 (minor): `<Term>` renders a `<button>` inside `<label htmlFor="hu-stack">`, which is invalid content. PLAUSIBLE (spec-level; I did not measure screen-reader impact)
- File: `src/components/SolverTab.tsx:72`.
- The HTML label content model forbids labelable descendants other than the labelled control, and `<button>` is labelable. Browsers do skip label activation for interactive descendants, so clicking still works. But the slider's accessible name now comes from a label that contains a button. Some AT/browser combinations announce the slider as "Stack hiệu dụng button…", or compute the name inconsistently.
- The `htmlFor`/`id` part of the change is a good fix: the slider had no label before.
- Fix: keep `<label htmlFor="hu-stack">Stack hiệu dụng: <b>…</b></label>` as plain text and put the `<Term>` next to it, for example a trailing `<Term id="effective-stack">(?)</Term>` or the term in the panel's intro sentence. Or use `aria-labelledby` on a span plus a separate Term. Extend the static test in `tests/b66.test.ts:80` to cover `<label`.

## R-7 (minor): the popover detaches from its trigger when an inner container scrolls. PLAUSIBLE
- File: `src/components/TermPopover.tsx:40,45`. `addEventListener('scroll', onMove)` listens on `window`, and scroll events from overflow containers do not bubble there. The `% pool` `<th>` in the ICM table and the Study tables sit in horizontally scrollable wrappers at 390 px.
- Scenario: at 390 px, open the `% pool` popover, then swipe the table sideways. The popover stays put while its trigger moves away.
- Fix: `addEventListener('scroll', onMove, { capture: true, passive: true })` on `document`.

## R-8 (minor): each successful prefs write re-renders the whole App tree. PLAUSIBLE
- `supabase.auth.updateUser` emits `USER_UPDATED`. `useUser` (`Auth.tsx:14`) then stores a new `user` object, and App re-renders everything that takes `user` as a prop, including TrainerTab and DrillTab. The effects are keyed on `user?.id`, so nothing reloads. The cost is one full render per debounced change, about 1 s after a toggle or dismiss.
- Fix: optional. Keep `user` stable when only the metadata changed, or ignore it. Noted so nobody later adds a `[user]`-keyed effect.

## R-9 (minor): the sync test re-implements `startSync` instead of calling it. CONFIRMED (by reading)
- File: `tests/b66.test.ts:176-188`. The "sign-in on a new device" case rebuilds the `known` / `mergePrefs` / `push` sequence by hand, so a regression in `beginnerSync.ts` would not be caught, for example a dropped `sync.known(account)` (which writes back every sign-in) or a change in merge order. Nothing covers `useBeginnerSync` cleanup (sign-out cancels the writer) or the loading shell.
- Fix: test `startSync` with `vi.mock('../src/lib/db')`, as `qa/scripts/b66-reviewer-sync.test.ts` does, and add the R-2 regression there.

## Checked, no finding
- **Metadata safety:**
  - `readPrefs` is strict. It caps the string at 480 chars, checks the `seen` length before building the Set, accepts only known unique tabs, and does not throw on junk or `__proto__` keys.
  - The account value only ever feeds booleans and enum tabs into the store. Nothing from metadata is rendered.
  - The payload is canonical and at most ~76 bytes.
  - Nothing logs tokens or errors (failures are swallowed on purpose).
  - `supabase/schema.sql` never reads `user_metadata`, so this user-writable claim is not used in RLS.
  - There is no `dangerouslySetInnerHTML` anywhere in `src`. Glossary text is static.
- **`accountSync`:** debounce, dedupe against the last known account copy, rollback on failure only when `last` is unchanged, and out-of-order failures are all correct.
- **Sign-out:** the effect cleanup clears `push` and cancels the timer. User switching is guarded by `live`, and StrictMode double-run is fine.
- **`moduleStore` `getServerSnapshot`:** this is harmless. The app uses `createRoot`, so the third argument only matters for `renderToString` in tests. `browserStore` and `storageKeys` catch a missing `localStorage` under node.
- **Drill keys:** the popover and dialog use native `keydown` listeners with `stopPropagation`. Space or Enter on a focused `.term` button is treated as native by `isNative()` in `DrillTab.tsx:257`, so it never deals the next hand.
- **Dialog:**
  - `showModal` is guarded against the StrictMode double effect.
  - `onClose` leads to `closeGlossary`, which restores focus to the opener or the header button.
  - Deep-link focus works because the search starts empty on mount.
- **`React.lazy(loadGlossary)`:** it only renders after `loadGlossary` has resolved, so the lazy failure cache cannot stick.
- **Term popovers:** the one-at-a-time rule holds. Outside pointerdown is checked against the trigger, so clicking the trigger again toggles the popover cleanly. The Term unmount and `on` change cleanup closes an open popover.
- **Bundle (for the perf engineer):** my local build measures `index-*.js` at 189.47 KB raw / 63.93 KB gz. That is more than the 186.59 / 62.43 in `_doc_b66`, and only about 1.1 KB gz under the 65 KB cap. Please re-measure on the branch head.
