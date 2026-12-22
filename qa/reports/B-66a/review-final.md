# B-66a final review (code review, simplify, security)

Scope: `git diff origin/main...HEAD` on `feat/b66a-lazy-supabase` (lazy supabase-js, startup detection, inline head preload,
sign-out after flush with backstop, header load states, beginner sync, B-66b bench).

## Pass 1: code review (correctness)

| ID | Finding | Status |
|----|---------|--------|
| C-1 | `signOutAfter` backstop matched only the user id. Scenario: a beginner-prefs `updateUser` outlives the 3 s wait, the same user signs in again (magic link in another tab, shared localStorage) before it answers, and the late PUT fails (the token it carries was revoked, 401), so auth-js saves nothing. The deferred backstop then sees a session of the same user and runs `signOut({ scope: 'local' })`, which removes the *new* session (and broadcasts SIGNED_OUT to the other tab). | **Applied** (`src/lib/signOut.ts`): the backstop only removes a session of the same user that does not expire later than the signed-out one. A late `updateUser` saves the session it started with (same or earlier `expires_at`), so the R-1 backstop still works; a sign-in issued later is kept. Regression test `review C-1` in `tests/b66a-fixer.test.ts`, which uses real supabase-js. It fails on the old code. |
| - | A different user signing in during the backstop window | Not a bug: the user-id check already excluded this. |
| - | Can sign-out hang? | Bounded. The wait for writes is capped at 3 s, `getSession` is lockless (auth-js 2.120, no `lock` option), and `getSupabase()` has already resolved for a signed-in user. Only `auth.signOut()`'s own fetch has no timeout, and that is the same as before this change (pre-existing). |
| - | Concurrent `getSupabase` / retries | Memoised through `loading ??=`. A failed load clears it, so the next call retries. `restoreSession` returns early once the client is loaded. The `useUser` listener (`onReady`) survives a failed load and attaches on the retry. |
| - | `restoring` stuck | Checked these cases: the chunk loads before the `useUser` effect (`onReady` fires at once); StrictMode resubscribe (INITIAL_SESSION is emitted to every new subscriber); an invalid or expired stored session (INITIAL_SESSION fires with null, so the state returns to idle); env set but no stored session (no startup load, so the state stays idle); a failed load (state `failed`, with Thử lại). Rejected (not realistic): `createClient` can throw on a malformed `VITE_SUPABASE_URL`, which would leave the state at `restoring`. That is a static deploy misconfiguration, not a runtime path. |
| - | Inline head script | Wrapped in an outer try/catch, with a separate try around the `localStorage` read (privacy modes). It is ES5 apart from `URL`/`URLSearchParams`, and those are inside the try. It is emitted first in `<head>`, and `<meta charset>` stays within the first 1024 bytes (about 600). The href is `base + chunk.fileName`, which resolves to the same absolute URL as the dynamic import. The credentials mode matches: no `crossorigin` gives same-origin, the same as `import()`. |
| - | Vite plugin activation | `apply: 'build'`, and the plugin emits nothing unless the `supabaseClient` chunk exists, which happens only when the env is set. Verified: the normal build has 0 `modulepreload` and the dummy-env build has the script. |
| - | a11y | The restore chip has `role=status`, the failed chip has `role=alert` plus sr-only detail, the buttons are real `<button>`s with `aria-busy` while busy, and focus returns to submit after the send. No new issues. |

## Pass 2: simplify

No change. The repeated `if (!supabaseConfigured) ...; await client.get()` in `db.ts` is required: the constant check is what lets a build without env drop the query code. `storageKeys()` in `main.tsx` and the inline script's key read run in different contexts (bundle and pre-bundle). The inline script is already built from the same constants as `shouldLoadAuthAtStartup`. No dead code or needless state found. index.js gz did not grow (see below).

## Pass 3: security

- The inline script interpolates only constants: `SESSION_KEY.toString()`, `JSON.stringify(CALLBACK_PARAMS)` and `JSON.stringify(base + chunk.fileName)`, all build-time. Nothing comes from user or URL input. Values are JSON-encoded, and a Vite chunk file name cannot contain `</script>`.
- No logging of tokens or sessions in the new code: there are no `console.*` calls in db/signOut/lazyClient/authBoot/Auth. `reportError` only reports exceptions thrown by callbacks.
- Sign-out guarantees: the R-1 backstop is kept, and C-1 narrows it so it cannot remove a newer session. A failed server sign-out keeps the session and shows the error, as before.
- The bench env uses only the dummy `https://example.supabase.co` / `dummy`. No secrets.
- Analytics hash stripping is unaffected: `VercelInsights` is untouched, and the startup detection only reads the URL.
- QA scripts: their regexes are fixed literals, `spawn`/`spawnSync` in the bench take fixed argv arrays, and the fake tokens are test fixtures. Nothing builds commands or regexes from input.

## Checks

- `npx tsc -p .` and `npm run typecheck:tests` passed.
- `npm test`: 80 files, 1436 tests passed (`tests/b66a-fixer.test.ts` now has 28).
- `npm run build` passed. index.js is 63.10 KiB gz (gzip -9; Vite reports 64.81 kB) against a 63.15 KiB ceiling.
- Dummy-env build (`VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy`): index.js is 65.41 KiB gz against a 65.45 KiB ceiling. supabaseClient is 60.58 kB gz.
- Browser, port 4173:
  - `smoke.cjs` on the normal build: 151/151.
  - `b66a-tester.cjs` on the dummy-env build: 23/23.
  - `b66a-tester-explore.cjs` on the dummy-env build: 57/57.
