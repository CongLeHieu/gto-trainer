# Reviewer — round B-1 (`main...feat/B-1-tournament-settings`)

Scope: src/lib/tournament.ts, src/components/TournamentSettings.tsx, src/lib/db.ts, src/App.tsx, supabase/schema.sql.
Repro script: `qa/scripts/reviewer-B1-repro.ts` (`npx tsx qa/scripts/reviewer-B1-repro.ts`; the last case OOMs node on purpose).
I ran the schema with `qa/scripts/schema-rls-check.sh` against a throwaway local Postgres 16: it applied twice with no errors, A/B isolation held, a forged user_id was rejected, a non-object was rejected, and anon had no access. All checks passed.

## R-1 (critical) Clearing the satellite "Số ghế" input crashes the whole app — CONFIRMED
- Files: src/components/TournamentSettings.tsx:245-246, src/lib/tournament.ts:234 and :131-133
- Cause: `onChange` passes `e.target.valueAsNumber`, which is NaN when the field is empty, to `withPayoutPreset(x, 'satellite', NaN)`. `seats ?? s.seats` keeps NaN because `??` only replaces null and undefined. Then `satellitePayouts(NaN)` calls `Math.max(1, NaN)`, which is NaN, and `Array(NaN)` throws `RangeError: Invalid array length`. The throw happens inside a `setS` updater during render, and the app has no error boundary (grep found none), so React unmounts the whole app.
- Steps: open settings, set Loại giải to Satellite, select the seats number, press Backspace. The page goes blank.
- Large values: typing a big seat count (for example 1000000000) runs `Array(1e9).fill(...)`, and node dies with a heap OOM in the repro. The browser tab will hang or crash.
- Fix: in `satellitePayouts`, and in `withPayoutPreset`/`withFieldSize`, only regenerate when seats is a finite integer between 1 and fieldSize. Otherwise store the raw value and let `validateSettings` report it. Example: `const k = Number.isFinite(seats) ? Math.max(1, Math.min(Math.floor(seats), MAX_FIELD_SIZE)) : 1;` and also keep the NaN in `next.seats` so validation flags it. Add a regression test for `withPayoutPreset(s, 'satellite', NaN)`. An app-level error boundary would also help.

## R-2 (major) A custom field size has no upper bound before payout regeneration, so the main thread freezes and then OOMs — CONFIRMED
- Files: src/lib/tournament.ts:244 (`withFieldSize`), src/components/TournamentSettings.tsx:230-231
- Cause: `withFieldSize` regenerates payouts for any finite value of 2 or more. `MAX_FIELD_SIZE` is only checked later, in `validateSettings`.
- Measured with top15: fieldSize 1e7 takes 283 ms (1.5M places), 1e8 takes 2.5 s (15M places), and 1e9 would need 150M places, which means OOM. Each keystroke regenerates, so typing "1000000000" freezes about 3 s and then crashes the tab.
- Fix: regenerate only when `fieldSize <= MAX_FIELD_SIZE` and the value is an integer. Do the same clamp for seats (R-1).

## R-3 (major) Sync on sign-in or reload always lets the remote copy win, so newer local saves are silently lost — PLAUSIBLE (traced; not run in a browser)
- File: src/components/TournamentSettings.tsx:48-67 (together with `save` at :69-79)
- Cause: `useUser` emits INITIAL_SESSION on every page load, so this effect runs on every load for a signed-in user. Whenever the remote row is valid, it replaces local. Local storage has no timestamp, and `updated_at` is never read, so there is no way to tell which copy is newer.
- Scenario A: you are signed in and press Lưu while the network or Supabase is down. The UI says "Đã lưu trên máy này; lỗi lưu lên tài khoản…". On the next reload, the older remote row overwrites the local save you were told was kept.
- Scenario B: you change settings while signed out, then sign in through the magic link. Your just-saved choice is replaced by the old account copy. The comment calls this intended, but nothing tells you it happened.
- Fix: store `updatedAt` in the serialized envelope (local and remote). On sync, keep whichever is newer and upload local if local is newer. At minimum, mark local as "dirty" when the remote save fails and push it on the next sync instead of pulling.

## R-4 (minor) The sign-in upload can race with a user save and leave the remote copy stale — PLAUSIBLE
- File: src/components/TournamentSettings.tsx:55-60
- Cause: `seq`/`cancelled` are checked once, before the `else` branch starts `saveTournamentSettings(settingsRef.current)`. If you press Lưu while that upload is in flight, two upserts run at the same time. If the older one lands last, remote holds the older settings and local holds the newer ones. With R-3, the next reload then reverts local too.
- Fix: send uploads through one serialized promise chain, or use a conditional upsert on `updated_at` on the server.

## R-5 (minor) If the remote copy is invalid or from another version, it gets overwritten — PLAUSIBLE
- File: src/components/TournamentSettings.tsx:54-60
- Cause: `deserializeSettings` returns null for both "no row" and "row exists but invalid, or `v` ≠ 1". Both cases upload local and overwrite the row. A future client that writes `v: 2`, or tighter validation, would make an older client open on another device destroy the newer data.
- Fix: tell "no row" apart from "unreadable row". Only upload when there is no row, or when the row's `v` is at most `SETTINGS_VERSION`.

## R-6 (minor) Satellite plus "Tự nhập (dán bảng)" is a dead end — CONFIRMED
- Files: src/lib/tournament.ts:235 and :282-286, src/components/TournamentSettings.tsx:239 and :243
- Cause: for a satellite event the payout dropdown offers "custom". `withPayoutPreset(s, 'custom')` deletes `seats`, but satellite validation always requires an integer `seats`, and the seats input only renders when `payoutPreset === 'satellite'`.
- Result: "Satellite phải có số ghế (seat) nguyên ≥ 1" appears, Save stays disabled, and the user cannot fix it in place.
- Fix: keep `seats` (and show the input) whenever `eventType === 'satellite'`, or hide "custom" for satellites.

## R-7 (minor) Payout paste misreads amounts of a million or more, and single-line thousands separators — CONFIRMED
- File: src/lib/tournament.ts:160-164
- Cause: `/(\d),(\d{3})\b/g` matches without overlap. "1,234,567" becomes "1234,567", and the last-number rule then picks 567.
- Example: `1. $1,234,567 / 2. $800,000 / 3. $500,000` parses as 1st 0.04%, 2nd 61.5%, 3rd 38.4% with an "ok" note. Validation then shows a confusing "phải giảm dần" error.
- Single-line input "1,000 500 250" is split at the comma and fails with "phải lớn hơn 0".
- Fix: strip separators in a loop, or use `/(?<=\d),(?=\d{3}\b)/g` (lookarounds). When the line splits on whitespace, avoid also splitting on a comma that is followed by 3 digits.

## R-8 (minor) `validateSettings` accepts prototype keys as payoutPreset — CONFIRMED
- File: src/lib/tournament.ts:263
- Cause: `s.payoutPreset in PAYOUT_LABELS` is true for "toString", "constructor" and similar keys. Stored data with `payoutPreset: "toString"` deserializes as valid.
- Effect: changing the field size then calls `PAYOUT_CURVES['toString']` (a function), which produces `payouts = []`. Any future consumer that reads `PAYOUT_CURVES[preset].itm` gets undefined.
- Fix: use `Object.hasOwn(PAYOUT_LABELS, s.payoutPreset)` or an explicit list.

## R-9 (minor) NaN in controlled number inputs, and a drawer that misses the sync — PLAUSIBLE
- NaN inputs (TournamentSettings.tsx:184-189, 211-212, 274-275): clearing the bounty, ante or open-size inputs stores NaN, and the inputs then render `value={NaN}`. React logs a "Received NaN for the `value` attribute" warning in dev. Fix: render `''` when the value is not finite, as the field-size input already does.
- Stale drawer (:113, `useState(initial)`): if the drawer opens before the sign-in sync finishes, it keeps the pre-sync settings. Saving then overwrites the remote copy that was just loaded without telling the user. Fix: block or refresh the drawer while the sync is pending, or warn when `c.settings` changes while it is open.

## Schema review (no findings)
- `tournament_settings`:
  - `user_id` is the primary key and defaults to `auth.uid()`.
  - One FOR ALL policy, using `(select auth.uid()) = user_id` in both USING and WITH CHECK. This blocks forged inserts and moving a row to another user (verified).
  - RLS is enabled; anon is revoked; authenticated gets explicit grants. Upsert works because UPDATE is granted.
- Idempotency: the table uses `if not exists`, the policy uses drop/create, and the constraint is added in a guarded DO block. Verified by applying the schema twice.
- Note: the 2 MB `octet_length` limit per row is generous but bounded. It is fine for one row per user.
