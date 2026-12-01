# B-1 /simplify cleanups

Branch `feat/B-1-tournament-settings`. These are quality-only changes. Nothing was committed by this agent. Note: while this agent worked, something outside it auto-committed and pushed the working tree as "WIP B-1: simplify cleanups in progress" (3ea47f7, 930f590). The only untracked path is `qa/reports/B-1-simplify/`.

| # | Item | Status | Files | Tests |
|---|------|--------|-------|-------|
| 1 | Modal shell rendered eagerly, form lazy-loaded | done | `src/components/TournamentSettings.tsx`, `TournamentSettingsDrawer.tsx`, `TrainerTab.tsx` | browser scripts + probe (below) |
| 2 | Local copies keyed by owner; remove `ownerId` envelope field and the `'reset'` action | done | new `src/lib/settingsStorage.ts`, `TournamentSettings.tsx`, `tournament.ts` | `tests/b1-fixes.test.ts` "local copies per owner" (6 tests, replace the ownerId/syncAction-owner tests) |
| 3 | `serializeSettings` returns the envelope; `commitLocal`; db takes userId | done | `tournament.ts`, `db.ts`, `TournamentSettings.tsx`, `bench/core.bench.ts` | `tests/b1-simplify.test.ts` |
| 4 | `readStoredSettings` migrate, then regenerate, then validate once; memoized `presetPayouts` | done | `tournament.ts` | `tests/b1-simplify.test.ts` |
| 5 | Single-line paste scanner | skipped (see note) | none | none |
| 6 | Drawer: `applyList`, remount via `key`, `validField`, seats, field-size commit, `useMemo` | done | `TournamentSettingsDrawer.tsx`, `tournament.ts` | `tests/b1-simplify.test.ts` (validField / FIELD_SIZE_ERROR) |
| 7 | `tournament.ts` tidy-ups | done | `tournament.ts` | `tests/b1-simplify.test.ts` |
| 8 | schema check defined once | done | `supabase/schema.sql` | none (idempotent `do $$` form kept) |
| 9 | Shared test and bench helpers | done | `tests/helpers.ts` + 4 test files; `bench/common.mjs` (+ `.d.mts`), `harness.ts`, `app.bench.mjs`, `check.mjs` | none |

## Notes per item
1. `SettingsDialog` is the shell. It draws the backdrop, which closes only when the press and the release both land on it. It has `role=dialog`, `aria-modal`, the title and the ✕ button, and one window keydown handler that handles both Esc and the Tab trap. On open, focus moves to the first focusable element (✕, the same as before). `close()` in the opener puts focus back on the header button. Only the form body is lazy, inside `ErrorBoundary` and `Suspense` with the fallback `<p>Đang tải…</p>`. The context exposes `dialogOpen`/`setDialogOpen`, and `useSettingsDialogOpen()` drives TrainerTab's shortcut guard. The `querySelector('[aria-modal]')` check is gone.
2. Local copies are stored under `gto.tournamentSettings:<uid>` and `gto.tournamentSettings:anon`.
   - **Sign-in:** the app shows the account's own copy at once. If the account has none yet, it adopts the anon copy (the anon key is moved, so the next account never gets it). If there is no copy at all, it shows defaults. It never shows another account's copy. `syncAction(local, remote)` is now plain newer-wins, plus `blocked` when the remote copy is from a newer version or unreadable.
   - **Legacy key:** the old unkeyed key is migrated once at startup, to `:<ownerId>` if the copy has an owner, otherwise to `:anon`. It does not overwrite an existing copy, and the legacy key is then removed.
   - **Tests:** the "never push another account's copy" guarantee is now tested against `loadAccountCopy`/`migrateLegacyCopy` with an in-memory store.
   - **QA scripts:** `qa/scripts/b1-tester.cjs`, `qa/scripts/tournament-settings.cjs` and `bench/app.bench.mjs` now read and write the `:anon` key, because the internal storage key changed.
   - **Visible nuance:** `useUser()` starts as `null`. So a signed-in user reloading the page briefly sees the anon copy (or defaults) until `INITIAL_SESSION` arrives, a few milliseconds later. Before this change, the single shared copy was shown straight away.
3. Each save builds the envelope once and stringifies it once. The size check uses that stored string. The upload sends the object, with no `JSON.parse` round-trip. `loadTournamentSettings(userId)` and `saveTournamentSettings(userId, settings)` no longer call `getSession` each time. The new `currentUserId()` helper is used by `saveDrill`. The pull and save paths share one `commitLocal(settings, updatedAt, { owner, replaced })`.
4. The order is now: v1 field defaults, then regenerate a non-custom table, then set v1 `playersLeft`, then a single `validateSettings`. To keep `tests/tournament.test.ts` (v1 `[0.9]` → null) passing, a v1 generated table must still pass the cheap `payoutErrors` shape check first.
   - **Behaviour change:** a v1 copy whose old table was a valid shape but had more places than the field (or the wrong seat count) used to be rejected. It is now accepted with a regenerated table.
   - **Cache:** `presetPayouts` keeps up to 16 results keyed by (preset, fieldSize, seats). The cached arrays are frozen, so an accidental in-place edit throws.
5. **Skipped.** A one-pass token scanner does not behave the same as the current split-then-`lastNumberToken` approach. In particular:
   - A junk item ("abc") currently fails with "Không đọc được số trong dòng …"; a scanner would silently skip it.
   - "1x2" currently yields only the last number in the item.
   - The comma-split rules depend on locale.

   `LOOKS_LIKE_PLACE` also cannot be swapped for `PLACE_PREFIX`, which would treat "50 30 20" as a table row. Matching the current behaviour would mean writing the same split logic by hand, which is no simpler.
6. Drawer changes:
   - The form state is in `SettingsForm`, remounted through `key` on site preset, "Mặc định", account-sync reload and "Dùng bản từ tài khoản". Because remounting would lose focus, the site select and the "Mặc định" button take `autoFocus` after their own reload.
   - Stacks and bounties share one `applyList(key, text)`; their errors are derived from the text.
   - `errors` uses `useMemo(validateSettings)`, de-duplicated.
   - **Field size:** only valid values reach `s.fieldSize`. Values up to 10,000 apply immediately. Larger ones apply after a 250 ms pause or on blur; Save also applies a pending value. An invalid value stays as a draft and shows the same `FIELD_SIZE_ERROR`, now exported from the lib.
   - Because the field is always valid, satellite seats follow the field only through the lib's `withFieldSize` rule (seats equal to the old default follow), and `seatsTouched` is gone. **Corner case:** a seat count the user typed that happens to equal the default now also follows the field.
7. Changes in `tournament.ts`:
   - `payoutErrors` is a single loop shared by the validator and the v1 reader.
   - `SB_LABELS`, `ANTE_DEFAULTS` and `ANTE_MAX` (replacing `MAX_CLASSIC_ANTE`) are shared by the validator and the drawer.
   - `SITE_BUNDLES` is built from a `BASE` spread.
   - The `t` alias and the unreachable `!sep` branch are removed from `parseNumberToken`.
   - The duplicated bounty-count push and the hero/button pushes are merged.
   - Internal `setPayoutPreset`/`setFieldSize` mean `withDefaultPlayersLeft` runs once per public `with*`.
   - These are no longer exported (no external users): `MAX_STACK_BB`, `PayoutCurve`, `referenceFirstShare`, `SMALL_FIELD_MAX`, `ParsedPayouts`, `STAGE_AVG_STACK_BB`, `paidCount`, `SyncAction`. `defaultSeats` stays exported because `qa/scripts/pc-tournament-B1.ts` uses it.
8. The `create table` no longer has the inline constraint. The `do $$` add-if-missing block is now the only definition, with a comment saying it backs `MAX_SETTINGS_BYTES` = 500,000 characters (2 MB is the server-side backstop).
9. `sum`, `round`, `ok`, `nonIncreasing`, `idx` and `labels` now live in `tests/helpers.ts`; `core.test.ts` uses `idx`. In bench, `fmt`, `median` and `createRecorder` live in `bench/common.mjs`, with types in `common.d.mts`.

## Verification
- `npx tsc -p .`: OK.
- `npm test`: 8 files, 184 tests passed. This includes the new `tests/b1-simplify.test.ts` (10 tests) and the rewritten ownership tests; no test was weakened.
- `npm run build`: OK. The drawer chunk is 10.46 KB, gzip 3.69 KB.
- Against `vite preview :4173`:
  - `qa/scripts/smoke.cjs`: 69/69.
  - `qa/scripts/b1-tester.cjs`: 60/60.
  - `qa/scripts/tournament-settings.cjs`: all PASS, no console errors.
- An extra probe confirmed these with no console errors:
  - Legacy migration works.
  - Focus stays on the site preset select and the "Mặc định" button after a reload.
  - "Đang tải…" fallback shows inside the dialog while the chunk is delayed; Esc closes it during loading; R is blocked while it is open.
  - Typing 100000 applies after the pause, and satellite seats follow; typed seats are kept.
- `npm run bench -- B-1-simplify`: 0 budget failures. Results are in `qa/reports/B-1-simplify/bench-results.json`.
  - The `settings.deserialize` / `settings.keystroke` / `settings.validate` micro-benchmarks dropped 55–91%. Part of that is the `presetPayouts` cache: after warm-up these benchmarks measure cache hits.
  - The "REGRESSION" flags are on code this change did not touch (equity, pushfold, worker start-up, Ranges tab) and are run-to-run noise. `payouts.generate` at N10/N100 is sub-0.01 ms noise.
