# B-66a / B-66b code review (reviewer)

Scope: `git diff origin/main...HEAD` on `feat/b66a-lazy-supabase` (4 commits), against docs/specs/B-66a.md and CLAUDE.md.
Installed supabase-js / auth-js: 2.120.0.

Verdict: the lazy-load change is correct. The startup decision matches what auth-js reads, a stored session is not lost,
the listener attaches correctly when the client loads after mount, and there are no new unhandled rejections. The
sign-out bug the developer reported is real and also happens on main. R-1 gives its root cause; fix it in its own
change. There are 3 minor findings that are specific to B-66a.

## Findings

### R-1 (major, pre-existing on main): signing out while a beginner-prefs `updateUser` is in flight brings the session back. CONFIRMED
- Files: `src/components/Auth.tsx:31-32` (`flushBeginner()` then `signOut()`, not awaited); `src/lib/beginnerAccount.ts` (`accountSync`: fire-and-forget write, 1 s debounce); `src/components/beginnerSync.ts:15-19` and `src/components/beginner.ts:48`. These comments assume "queued ahead of a sign-out by supabase-js", which is false.
- Root cause: auth-js 2.120 uses the lockless path by default (`GoTrueClient.js:154` `this.lock = null`; `updateUser`/`signOut` only serialise `if (this.lock != null)`, lines 2849 / 3441). So `updateUser` and `signOut` run at the same time. When `_updateUser` succeeds it calls `this._saveSession(session)` and then `USER_UPDATED` with no check. If its response arrives after `signOut` has removed the session, it writes the old session back to localStorage. `useUser` then gets `SIGNED_OUT` followed by `USER_UPDATED(session)`, so the header shows the user as signed in again.
- Why "within ~1 s of sign-in": at sign-in `startSync` pushes the merged prefs, and `accountSync` debounces that write by 1 s. If the user signs out during that second, `flushBeginner()` sends the PUT /user immediately, right before POST /logout. The same race happens after any beginner-pref change (debounce pending), and whenever a debounced write is already in flight at sign-out. In that last case `flush()` has nothing to flush and the write still races.
- Failure scenario: a user signs in on a shared computer, toggles beginner mode (or has prefs that differ from the account), and clicks "Đăng xuất" within a second. The header returns to the email. localStorage keeps the (server-revoked) session. After a reload the user is still signed in until the access token expires (≤ 1 h; PostgREST checks only the JWT, so RLS reads and writes as that user keep working). Then the refresh fails.
- Repro: `node qa/scripts/b66a-signout-race.mjs` uses the real supabase-js 2.120, a fake fetch (PUT /user 150 ms, logout 30 ms) and memory storage. Output: `SIGNED_IN -> INITIAL_SESSION -> SIGNED_OUT -> USER_UPDATED:session`, the stored session is still present after sign-out, and `getSession()` reports SIGNED IN (exit 1). The B-66a tester script works around it (`qa/scripts/b66a-tester.cjs:106-108` waits for the PUT before signing out).
- Fix: in `accountSync`, keep the in-flight write promise and make `flush()` return a promise that settles when both the pending and the in-flight writes settle. In `AuthBox.signOut`, `await flushBeginner()` (bounded, e.g. `Promise.race` with a 3 s timeout) before `auth.signOut()`. As a backstop, after `signOut()` check `getSession()` and, if a session reappeared, call `signOut({ scope: 'local' })`. Fix the three comments. Add a regression test in `tests/` for the accountSync "flush awaits in-flight write" behaviour (the CLAUDE.md lib-fix rule). The repro script can be the integration check.

### R-2 (minor, B-66a): an `onReady` callback that throws makes every later `getSupabase()` fail. CONFIRMED
- File: `src/lib/lazyClient.ts:17-25`. The waiters run inside the fulfilment handler of `load().then(onOk, onErr)`. `onErr` does not catch a throw from `onOk`, so `loading` stays a rejected promise for good, `value` is set, and every `get()` (all db functions, sign-in, sign-out) rejects with that error. It is not a `SupabaseLoadError`, and retrying does not help.
- Scenario: today's only waiter (`useUser`) does not throw, so this is latent. Any future `onSupabaseReady` subscriber that throws (or `onAuthStateChange` throwing on some platform) would permanently break accounts for the tab.
- Repro: `node --experimental-strip-types qa/scripts/b66a-lazyclient-waiter-throw.mts` prints `get rejected: listener threw` three times, with `current(): client` and `loads: 1`.
- Fix: run each waiter in its own `try { w(v) } catch (e) { queueMicrotask(() => { throw e; }) }` (or `reportError`), so a throwing waiter cannot reject the shared promise. Add a unit case.

### R-3 (minor, B-66a): when the startup load fails for a returning signed-in user, they appear signed out with no explanation. PLAUSIBLE
- Files: `src/main.tsx:11` (`.catch(() => {})`) and `src/components/Auth.tsx` (the error only shows inside the closed sign-in popover).
- Scenario: a user with a stored `sb-…-auth-token` opens the site on a flaky connection, and `supabaseClient-*.js` fails while index.js loaded. The header shows "Đăng nhập", and the drill quietly records to local history (`uid` undefined in DrillRun) instead of the account. Before B-66a this state could not happen, because supabase-js was in index.js. The session itself is not lost: it is untouched in storage and restored after "Thử lại" or a reload.
- Fix: remember the failed startup load (e.g. a small store set in the `main.tsx` catch). In that state, have `AuthBox` show the `SUPABASE_LOAD_MSG` chip and "Thử lại" in the header instead of a plain "Đăng nhập".

### R-4 (minor, B-66a): "Thử lại" cannot recover from a stale-deploy 404, and the message points at the network. PLAUSIBLE
- File: `src/lib/db.ts:12` (`… (kiểm tra kết nối mạng)`) and `Auth.tsx:77` (retry re-imports the same URL).
- Scenario: an anonymous tab was opened before a production deploy, and the user clicks "Đăng nhập" afterwards. The old `supabaseClient-<hash>.js` is no longer served from the production alias unless Vercel skew protection is on. The import 404s, and "Thử lại" asks for the same URL again forever. Before B-66a this could not fail, because the code was in index.js. The other lazy chunks (lazyRetry) behave the same way.
- Fix: change the message to "… (kiểm tra kết nối mạng hoặc tải lại trang)", or offer a reload after a second failure.

### R-5 (minor, behaviour change, acceptable): tabs that never loaded the client no longer follow a sign-in made in another tab. PLAUSIBLE
- Before, every tab had the client, and auth-js's BroadcastChannel (`GoTrueClient.js:267`) pushed `SIGNED_IN` to all of them. Now an anonymous tab that has not loaded the chunk stays "Đăng nhập" (and the drill keeps local history) until reload or hovering the button. Sign-out still reaches every signed-in tab, because those tabs load the client at startup. Mention it in the spec's Risks section or accept it as is. No code change needed.

## Checked, no issue
- Startup detection (`src/lib/authBoot.ts`) matches auth-js 2.120:
  - The storage key is `sb-${hostname.split('.')[0]}-auth-token` (supabase-js `index.mjs:758`), and `-code-verifier` / `-user` keys are correctly excluded.
  - `parseParametersFromURL` reads both the hash and the query. Implicit-flow detection uses `access_token|error|error_description|error_code` (`_isImplicitGrantCallback`).
  - PKCE uses `code`, plus a stored verifier, so the startup decision is a superset of what auth-js treats as a callback.
  - Nothing in `src` changes `location.hash` or the query before the chunk loads (the skip link calls `preventDefault`).
- No stored-session loss: `_initialize` only reads or removes the stored session after it loads, the same as before. A load failure leaves storage untouched.
- `useUser`: `onSupabaseReady` handles the cases "already loaded" (synchronous) and "loads later" (waiter), and StrictMode double effects (the waiter is removed by `stop()`). The subscription made after mount still gets `INITIAL_SESSION`, because auth-js emits it per subscriber.
- Races in `getSupabase`: concurrent callers share one promise. A failure resets `loading` so the next call retries (unit-tested).
- Sign-out ordering vs flush: the B-66a change keeps the same order as main. `loadedSupabase()` is non-null whenever a sync exists (signed in implies loaded), and a null client would throw inside accountSync's `try` and be ignored. R-1 is the only problem here, and it is pre-existing.
- Drill save path (DrillRun.tsx:339-350, DrillTab.tsx:175-180): these calls are only made with a `uid`, which can only come from the loaded client, so `SupabaseLoadError` cannot reach them in practice. Their existing `.catch` / rejection handlers would show `e.message` (Vietnamese) if it did. RangesTab / SessionReport / TournamentSettings catch paths are unchanged and gated on the user.
- Unhandled rejections: `main.tsx`, `prefetchSupabase`, `load()`, the submit `try/catch` and `signOut` `try/catch` all handle rejection.
- Security: nothing new is logged, there are no tokens in code, the analytics hash stripping is unchanged, and the new UI text is static (no XSS). The bench dummy env (`https://example.supabase.co`, `dummy`) is not a secret, and `bench/results/` is gitignored.
- Build (my own run, dummy env): `index-*.js` is 198,612 B (194.0 KiB), has no GoTrue/Postgrest/Realtime code, and has no modulepreload of the supabase chunk in index.html. `supabaseClient-*.js` is 232,052 B. These match the spec.
- Bench B-66b: the chunk-name regex handles hashes that contain `-`, and it fails loudly if it does not find exactly one chunk. The budgets (205/67 vs 194.0/64.8; 261/68 vs 226.6/59.2) are consistent with the local index budget headroom. process.env overrides any `.env.local`.
- Tests: `tests/b66a.test.ts` (lazyClient, authBoot, db through a mocked chunk with the same queries, load failure then retry, static-import guard) and the updated mocks pass (62/62 across b66a / b66-tester / ux1). The browser script covers anonymous, click, hover, stored session, magic-link hash and chunk abort.
- Trivial doc inconsistency: the spec's Design section says `beginnerSync.ts` writes through `getSupabase()`, but the code (correctly) uses `loadedSupabase()`.

## Repro scripts
- `/home/user/wt-feat-b66a-lazy-supabase/qa/scripts/b66a-signout-race.mjs` (R-1)
- `/home/user/wt-feat-b66a-lazy-supabase/qa/scripts/b66a-lazyclient-waiter-throw.mts` (R-2)
