# B-66a / B-66b tester report

Worktree `/home/user/wt-feat-b66a-lazy-supabase`, branch `feat/b66a-lazy-supabase` @ 2c65edf, compared with origin/main @ beb5942.
Builds: local (no env, `dist/`), dummy env (`VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy`), and origin/main with the same dummy env (for the A/B checks). Preview on port 4173 only (killed at the end). All Supabase traffic was answered by `page.route` fakes.

## Summary

| Check | Result |
|---|---|
| `npx tsc -p .` | pass |
| `npm run typecheck:tests` | pass (with the new test file too) |
| `npm test` | pass: 72 files / 1308 tests (before the new file); new file 7/7 pass |
| `npm run build` (no env) | pass; no `supabaseClient` chunk; index 191.6 KB / 64.6 KB gz |
| build with dummy env | pass; index 196.9 KB / 66.4 KB gz, lazy `supabaseClient-*.js` 232.1 KB / 60.6 KB gz (origin/main with the same env: index 428.3 KB / 126.4 KB gz) |
| local build: smoke 143/143, b66-tester 87/87, b81-tester all pass, fix3-tester 37/37, b5-tester 63/63, b6-tester 76/76 | pass |
| dummy-env build: b66a-tester 21/21, smoke 143/143, b66-tester 87/87, b81-tester all pass, fix3-tester 37/37, b5-tester 63/63, b6-tester 75/75 (the check count changes with the random spot) | pass |
| Anonymous: every tab, Ranges (paint, signed-out hint), Tournament settings save, beginner toggle on/off, drill answer, "Báo cáo phiên", "Phiên mới", history "Báo cáo", reload: chunk never requested, 0 Supabase requests, 0 errors | pass |
| Keyboard focus on "Đăng nhập" prefetches the chunk (1 request) | pass |
| Signed-in restore (stored `sb-example-auth-token`): header shows the account (~210 ms vs ~190 ms on main); Ranges list / save (POST) / delete (DELETE); settings load (GET) and save (upsert); beginner toggle → `PUT /auth/v1/user`; drill decision → `POST drill_decisions`; history `GET drill_decisions`; chunk loaded once; 0 errors. Same results on origin/main | pass |
| Magic-link hash (`#access_token=…`, also on a `/ranges` path): signed in, tokens stripped from the URL | pass |
| `#error=access_denied&error_code=otp_expired…` and `?code=abc` (no verifier): chunk loads, no errors, user stays signed out (same as origin/main) | pass |
| Chunk aborted, anonymous: submit shows "Không tải được module tài khoản… Thử lại" (one alert, no "Lỗi đăng nhập", no hang); "Thử lại" while still offline requests again and keeps the error; back online, submit sends the link and clears the error | pass |
| Chunk aborted, stored session: falls back to the signed-out header, all tabs / drill / settings / beginner work, no unhandled rejection; opening "Đăng nhập" shows the error; "Thử lại" restores the stored session (header shows the account) | pass (see T-4) |
| Slow chunk (3 s), anonymous: open + submit twice during the wait → the chunk is requested once, "Đã gửi link" after ~3.4 s, 0 errors | pass (see T-3) |
| Slow chunk (3 s), stored session: popover opened during the wait closes on sign-in, Ranges list appears without a reload, 0 errors | pass (see T-2) |
| Console errors / pageerror / unhandledrejection in every scenario except the expected failed chunk fetch | none |
| Developer's note: sign-out soon after sign-in leaves the user signed in | **confirmed, also on origin/main** (T-1) |

## Findings (highest severity first)

### T-1 (major, existing bug on origin/main, not a B-66a regression): signing out within ~1.2 s of sign-in leaves the user signed in
- Repro (dummy-env build, script `qa/scripts/b66a-tester-explore.cjs <url> signoutsweep`): seed a valid `sb-example-auth-token` session whose `user_metadata` has no `gto_beginner` → load → once `.hdr-user` shows, wait N ms → click "Đăng xuất" → wait 2 s.
- Expected: signed-out header and the `sb-example-auth-token` key removed.
- Actual: the header still shows the email and the session key is stored again (still signed in after a reload). Times the user stayed signed in, out of 4 tries:

  | gap after the header shows | 0 ms | 100 ms | 300 ms | 600 ms | 900 ms | 1200 ms |
  |---|---|---|---|---|---|---|
  | this branch | 4/4 | 3/4 | 2/4 | 4/4 | 4/4 | 0/4 |
  | origin/main | 3/4 | 4/4 | 4/4 | 4/4 | 4/4 | 0/4 |

  Request order in a failed run: `PUT /auth/v1/user` (the beginner-prefs write, flushed by sign-out), then `POST /auth/v1/logout`. After that the app makes `GET tournament_settings` / `GET drill_decisions` requests again, because it signed back in.
- Cause (the reviewer's node repro `qa/scripts/b66a-signout-race.mjs` gives the same event order, `SIGNED_OUT` → `USER_UPDATED:session`): when the user signs in, `startSync` queues an account write that is debounced by 1 s (`src/lib/beginnerAccount.ts:20`, `delayMs = 1000`). `signOut` flushes it first (`src/components/Auth.tsx:31` `flushBeginner()`) and does not wait for it. The `updateUser` response arrives after `signOut`, and auth-js saves the session again and emits `USER_UPDATED`. This was introduced by B-66 (beginner sync), not by B-66a. The lazy chunk does not change the timing.

### T-2 (minor, caused by B-66a): until the lazy chunk loads, a returning signed-in user is treated as anonymous, and data saved in that time goes to anonymous storage
- Repro: stored session plus a 4 s delay on the `supabaseClient-*.js` route (`… slow`, scenario 5c) → start a drill right away and answer one spot before the header switches.
- Actual: the decision is written to `gto.drillHistory:anon` (and `gto.drillLevel:anon`). No `POST /rest/v1/drill_decisions` is made, and the decision does not reach the account after sign-in. Also during the wait: the header shows "Đăng nhập", and Ranges shows "Đăng nhập để lưu range". Both correct themselves once the chunk arrives.
- Expected / origin/main: the restore takes about 190 ms (localStorage read, no download), so this cannot happen in practice. With B-66a the restore waits for a ~60 KB gz download, which can take seconds on a slow mobile link.
- The spec's Risks section accepts the header flash but does not mention that data is saved anonymously in that window. Low likelihood, because the user has to finish a drill decision before about 60 KB downloads. Where: `src/main.tsx:11` (startup load), `src/components/DrillRun.tsx:335` (the `!uid` → `appendLocal` branch). Possible fixes: show a "restoring session" state while a stored session key exists and the client is not ready, or add `<link rel="modulepreload">` for the chunk when `shouldLoadAuthAtStartup` is true. The second fix only reduces the window.

### T-3 (minor UX, caused by B-66a): no busy feedback while the account module loads after "Đăng nhập" is submitted
- Repro: anonymous user, 3 s delay on the chunk → click the header "Đăng nhập", type an email, click the form's "Đăng nhập" twice.
- Actual: for ~3.4 s the popover shows only `Email / Đăng nhập`, with no status, a button that stays enabled, and no `aria-busy`. Then "Đã gửi link…" appears and **2** `POST /auth/v1/otp` requests are sent (two emails).
- On origin/main a double submit also sends 2 OTPs, so the double send is an existing issue. The new part is that the silent window now includes the chunk download. The hover prefetch hides this on desktop, but not on touch, where `pointerenter` fires right before the click. Where: `src/components/Auth.tsx:91-104` (submit handler, no pending state).

### T-4 (minor UX / info): a failed startup restore is silent
- Repro: stored session, chunk request aborted → load.
- Actual: the header shows "Đăng nhập" as if the user were signed out. No error appears until they open the popover, which then shows the load error. "Thử lại" works and restores the session. Meanwhile drills and settings save as anonymous (as in T-2). This is acceptable for an offline device and only noted. Other lazy chunks behave the same way after a redeploy (a 404 chunk keeps failing until a reload, and the message says to check the network).

### Info (pre-existing, out of scope)
- Expired magic link `#error=access_denied&error_code=otp_expired&error_description=…`: no message for the user and the hash stays in the URL. Same on origin/main.
- The reviewer's `qa/scripts/b66a-lazyclient-waiter-throw.mts` (an `onReady` callback that throws makes `get()` fail for good) was not reproduced in the UI. The only subscriber (`useUser`) does not throw. Not tested further here.

## New tests / scripts (added, no `src/` changes)
- `tests/b66a-tester.test.ts` (7 tests, all pass):
  - `shouldLoadAuthAtStartup` edge syntax: a PKCE verifier key alone, an empty ref, prefixed or uppercase keys, and a ref containing dashes. Callback params with empty values, in the query or the hash, matched by exact name (`codex`, `my_access_token` and `#/ranges` do not count), plus an empty href.
  - `lazyClient`: waiters fire once and in subscription order, and a waiter added inside a waiter runs at once. A waiter subscribed before two failed loads fires once, after the retry succeeds. Concurrent `get()` calls during one failing load share one load and one rejection.
  - `db.ts`: a data call that races the startup `getSupabase()` shares one client. An `onSupabaseReady` that unsubscribes while loading never fires. `onSupabaseReady` never starts a load by itself.
- `qa/scripts/b66a-tester-explore.cjs`: Playwright exploration with scenarios `anon`, `restore`, `callback`, `abort`, `slow`, `signoutsweep`, `signout`. Usage: `node qa/scripts/b66a-tester-explore.cjs <baseUrl> [scenario-prefix]`. It runs on origin/main builds too, where the chunk checks do not apply. Expected outcome on both builds: the `signout*` checks fail (T-1), everything else passes.
- A `qa/reports/B-6/tester-mobile.png` screenshot that b6-tester changed by accident was reverted. No other files outside `qa/` and `tests/` were touched.
