# B-66 final review (code review, simplify, security)

Worktree `/home/user/wt-feat-b66-beginner`, branch `feat/b66-beginner`, diff `origin/main...HEAD` (after the fix round, 5ed61de).
Not touched: `src/lib/drill*.ts`, worker files, `supabase/schema.sql`, "## Next" in `docs/BACKLOG.md`, and DrillTab.tsx beyond its existing pause line.

## Pass 1: code review (correctness)

No concrete failure found. What was traced:

| Area | Scenario traced | Result |
|---|---|---|
| Prefs default / merge | fresh device (defaultOn), legacy `gto.*` keys, device `chosen` vs account `on`, `pending` wins at sign-in, union of `seen` | correct (mergePrefs + tests) |
| Pending / ack | change A, then B while A is in flight; A fails after B was sent; A, B, back to A while A is in flight | `sent` / `acked` bookkeeping holds; `synced()` drops `pending` only when the current prefs equal the acked copy |
| Flush / sign-out | flushBeginner before `auth.signOut`; effect cleanup cancels the timer after the flush; pagehide / visibilitychange listeners removed with the same function refs | correct |
| Sign-in race | prefs changed before the sync chunk loads (sync null): change stays `pending`, startSync reads `store.get()` at load; uid change while the chunk loads (`live` guard) | correct |
| Glossary-open store / drill pause | popover open then Term unmounted (tab switch, intro dismissed, mode off): Term's effect cleanup closes it. A tab click is preceded by a pointerdown that closes the popover, so DrillTab commits `reading=false` before it unmounts; if DrillTab ever unmounted with `reading=true`, its effect re-runs with the current value on remount, so `'glossary'` cannot stay in the pause set past the next mount. The dialog is modal (no tab switch while open) and closes through the native `close` event | cannot stay stuck |
| Popover focus / close | toggle on the same trigger, pointerdown elsewhere, click on popover text (focus goes to the tabindex=-1 root), window blur (activeElement kept), "Xem trong Thuật ngữ" (popover unmounts before or after the load check: both paths open the dialog) | correct |
| Lazy chunk failure | header button: `!` and retry (memoImport resets on failure; `lazy(loadGlossary)` only renders after a successful load); popover: retry button resets to loading | correct |
| a11y | `aria-expanded` / `aria-controls` on terms, popover `role=dialog` labelled by the term or the trigger text, modal `<dialog>`, focus return | fine |

Noted, not changed: after a failed chunk load the popover makes one extra automatic attempt (the effect re-runs when `chunk` becomes `'error'`; the second `setChunk('error')` is a no-op, so no loop). Harmless, and the retry-on-next-term behaviour depends on it.

## Pass 2: simplify

| Finding | Status |
|---|---|
| The prefetch closure `() => { loadGlossary().catch(() => {}) }` was written twice (idle prefetch hook, header button hover/focus) | applied: one `prefetchGlossary` in `beginner.ts` |
| `useGlossaryDialog` was an alias of `glossaryDialog.use`, used once | applied: removed, TabIntro calls `glossaryDialog.use()` |
| `useGlossaryOpen` duplicates `isGlossaryOpen` (test seam) | tried and rejected: index.js grew 64.60 → 64.63 KB gz (isGlossaryOpen would no longer be tree-shaken) |

index.js: 191.61 → 191.58 KB raw, 64.60 KB gz (unchanged, budget 65).

## Pass 3: security

| Check | Result |
|---|---|
| `user_metadata.gto_beginner` (user-writable) | read only through `readPrefs`: strings capped at 4 × 120 chars before `JSON.parse`, `on` must be boolean, `seen` an array of at most 6 known unique tabs, other keys dropped; never rendered (only `.includes` / booleans). Written copy is `accountPrefs` (≤ 120 bytes, tested) |
| XSS | no `dangerouslySetInnerHTML`; glossary text is static; `innerHTML` only in QA scripts with constant strings |
| Secrets / tokens | none logged or stored by the diff; QA script only sets a dummy `sb-x-auth-token` = `{}` to test defaultOn |
| qa/scripts | `new RegExp` in b66-tester.cjs is built from the script's own constant term ids; `bench/app.bench.mjs` spawns `vite preview` with fixed args; no shell commands from input |

No findings.

## Checks

- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: 71 files, 1294 tests passed
- `npm run build`: pass; index.js 191.58 KB / 64.60 KB gz; Glossary.js 9.02 / 4.60 KB gz
- port 4173 (stopped afterwards): `smoke.cjs` 143/143, `b66-tester.cjs` 87/87
- No screenshot changes outside `qa/reports/B-66`.
