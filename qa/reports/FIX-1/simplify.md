# FIX-1 — /simplify pass on `git diff origin/main...HEAD -- src`

These are quality-only changes, left uncommitted in the working tree of `fix/backlog-bugs-1`. None of the files reserved for B-58 were touched.

## Applied

| # | Item | Change | Files |
|---|------|--------|-------|
| 1 | Auth popover | Kept React; the native Popover API was not used (see Skipped). The `'show'`/`'focus'` state is now a boolean. The button calls `toggle()`, which opens with `flushSync` and then focuses the email field; a late result (R-6) only calls `setOpen(true)` and does not take focus. There is one `close(e?)` helper. After an outside pointerdown it refocuses the button only if focus fell to the body; after Esc or the toggle it focuses the button directly; after a focusout it never moves focus. The light-dismiss listeners moved into `useDismiss`, which fires at most once per opening, so `onDown` and `onFocusOut` can no longer both act on one click. | `src/components/Auth.tsx` |
| 2 | Dismiss hook | New `useDismiss(ref, onClose, { active, timeoutMs? })`. It handles Esc, a pointerdown outside `ref`, focusout to a control outside `ref`, and an optional timeout. `onClose` gets the triggering event. Both the popover and the save toast use it. | `src/components/useDismiss.ts` (new) |
| 3 | Toast warn flag | `save` now resolves to `SaveStatus { text, warn }`, built with a `saved(text, warn?)` helper. The three "; …" messages set `warn: true`, and the toast reads `status.warn` instead of `includes(';')`. `save` has only one consumer (the header). | `src/components/TournamentSettings.tsx` |
| 4 | Success toast | The hand-written effect is gone: no global capture `click` listener and no contains-check of its own. It is now `useDismiss(toast, hide, { active: !!status && !status.warn, timeoutMs: STATUS_MS })`. The toast keeps a ref because the shared hook needs one for its outside test. | `src/components/TournamentSettings.tsx` |
| 5 | Preflop hero note | `facingHeroNote` is replaced by a pure `heroNote(n, kind, asked, shown)`. The component calls it with `requestedHero(...)` (now exported) and the memoized `node.hero`, so `preflopNode` is no longer computed a second time per render. The tests keep the same assertions through a `facingHeroNote` helper in `tests/helpers.ts`; it composes `heroNote`, `requestedHero` and `preflopNode` exactly as the component does. | `src/lib/preflopStudy.ts`, `src/components/PreflopStudy.tsx`, `tests/helpers.ts`, `tests/fix1.test.ts`, `tests/fix1-edge.test.ts` (imports only) |
| 6 | EquityTab | Uses `pct(eq, 1)`, in the visible cell and in the sr-only summary, imported from `./display` like the other tabs. | `src/components/EquityTab.tsx` |
| 7 | useTabStrip | Took the fallback: the 24px is now the CSS variable `--nav-fade`, defined in the ≤900px media block and used for `padding-right` and the mask. `useTabStrip` reads it with `getComputedStyle`; on desktop, where there is no fade, it reads 0. | `src/App.tsx`, `src/styles.css` |
| 8 | RangesTab | The two effects are now one: `useEffect(() => { setSaved(null); refresh(); }, [user?.id])`. | `src/components/RangesTab.tsx` |
| 9 | chartStorage | The `storeChart` shipped-key guard stays, with a comment marking it as defensive. | `src/lib/chartStorage.ts` |
| 10 | CSS | **Not as asked.** There is no variable for `.eq-track`. The duplicated 56px was removed by a different method: `flex: 0 1 100%; margin-left: 56px` puts the track on its own line and shrinks it by the indent, so 56px now appears once and a variable would have only one use. Rendered width is unchanged; the fix1-tester equity checks pass. The mask was rewritten as `linear-gradient(to left, transparent, #000 var(--nav-fade))`, which looks the same and has no `calc`. Equivalent shorthands: `.hdr-tools { flex: 1 }`; `.hdr-user` drops the default `flex: 0 1 auto`; the `flex: none; white-space: nowrap` rule is shared by the nav buttons and `.hdr-chip`/`.hdr-auth`. | `src/styles.css` |

## Skipped and why
- **Native Popover API (item 1).** A `popover` element renders in the top layer, so it is positioned against the viewport, not the header. Keeping it under the "Đăng nhập" button would need CSS anchor positioning, which Safari and Firefox do not fully support, or JS positioning. Either is more code than the React version. The settings drawer is not a top-layer dialog, so R-2 would still need a `hidePopover()` effect. The `:has()` rule that hides the toast and the `hidden` checks would also need rework.
- **`scrollIntoView` plus `scroll-padding-inline` (item 7).** `block: 'nearest'` scrolls the page when the nav is only partly visible vertically, for example when a tab is clicked after a small scroll. That breaks "never the page". fix1-tester only checks from `scrollY = 0`, so it would not catch this. I used the CSS-variable fallback instead.
- **Dropping the `:has()` toast rule (item 10).** Steps 2–4 do not make it unnecessary:
  - Opening the popover with the keyboard has no pointerdown, so a success toast stays.
  - A warn toast is never light-dismissed, and it can appear while signed out ("thiết lập quá lớn để lưu lên tài khoản").
  - Both popups sit at the same spot, so the rule is still needed.

## Behaviour notes
- **New: Esc now closes a success toast.** This comes from the shared hook. Warn toasts are unaffected.
- **Changed: a success toast now closes on pointerdown outside it.** Before, it closed on a capture-phase `click`.
- Neither change is covered by a check; all checks pass.

## Checks
- `npx tsc -p .`: OK.
- `npm test`: 53 files, 969 tests passed.
- `npm run build`: OK.
- **CSS size (built):**
  - `index.css`: 12,244 B before, 12,222 B after.
  - `NashChart.css`: 823 B, unchanged.
  - `PreflopStudy.css`: 1,904 B, unchanged.
  - Total: 14,971 B before, 14,949 B after (−22 B).
  - Source `src/styles.css` grew by 60 B, all of it comments.
- **Browser scripts** against `npx vite preview --port 4178`; the fake-Supabase build (`VITE_SUPABASE_URL=https://fake-project.invalid`) ran on 4179:

  | Script | Result |
  |---|---|
  | `smoke.cjs` | 150/150 |
  | `fix1-tester.cjs` 4178 + 4179 (auth popover, R-2/R-3/R-4/R-6, signed-in) | 61/61 (1 SKIP: Ranges empty state in local mode, also skipped on the baseline) |
  | `fix1-tester.cjs` 4178 only | 34/34 |
  | `ux1-tester.cjs` | 70/70 |
  | `b6-tester.cjs` | 78/78 |
  | `b4-tester.cjs` | 68/68 |
  | `p3-tester.cjs` | 31/31 |
  | `p3b-tester.cjs` | 27/27 |

  - **Intermediate failure, fixed before the final runs.** One run of fix1-tester failed the phone header-height checks (122.5px against a 112px limit). The cause was my own bad edit, which dropped `flex: none; white-space: nowrap` from the nav buttons. After the fix the header is back to 40px tabs and the final runs above all pass. The baseline build also passed 61/61.
- **Artifacts.** `qa/reports/B-6/tester-mobile.png` was overwritten by b6-tester and restored with `git checkout`. b4-tester writes its screenshots to `/tmp`. Ignored `*-results.json` files were regenerated.
