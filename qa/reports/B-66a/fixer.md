# B-66a fixer report

Worktree `/home/user/wt-feat-b66a-lazy-supabase`, branch `feat/b66a-lazy-supabase`. The starting point was the merge e8920ee (origin/main with DRILL-1 merged in). Before any change I ran tsc, typecheck:tests and tests (79 files / 1408 tests), and all three passed, so the db.ts merge is fine.
The fix commit is 3d6059d. No drill files, worker files or `supabase/schema.sql` were touched.

## Findings

| ID | Severity | Status | Files changed | Test |
|---|---|---|---|---|
| R-1 = T-1: sign-out while a beginner-prefs `updateUser` is in flight restores the session | major | fixed | `src/lib/beginnerAccount.ts` (`flush()` returns a promise that settles when the pending write and every in-flight write have settled; it never rejects). `src/lib/signOut.ts` (new: `signOutAfter`). `src/components/Auth.tsx` (signs out via `signOutAfter`; the button is disabled and reads "Đang đăng xuất…" while it runs). `src/components/beginner.ts` and `beginnerSync.ts` (types, plus the 3 misleading comments) | `tests/b66a-fixer.test.ts`: the flush cases, and the race using the real supabase-js 2.120 with a fake fetch and in-memory storage. In the race the PUT takes 150 ms and the logout 30 ms. One case waits for the write; one case is the backstop (wait 0 ms, the session comes back, then it is removed again). Also: no write pending, and a failed logout keeps the session. The tester's `signoutsweep` now shows 0/4 still signed in at every gap (0–1200 ms). |
| R-2: an `onReady` callback that throws makes every later `get()` fail | minor | fixed | `src/lib/lazyClient.ts`: each waiter runs in try/catch and errors go to `reportError` (`setTimeout` throw if `reportError` is missing) | `tests/b66a-fixer.test.ts` R-2 |
| R-3 = T-4: a failed startup restore is silent | minor | fixed | `src/lib/db.ts`: `authLoadState`, `restoreSession()`, `authStartupDone()`. `src/main.tsx`. `Auth.tsx`: the header shows the chip "Lỗi tải phiên. Thử lại" with `role=alert`; the full message is in the title and in sr-only text. `src/styles.css`: the chip wraps on phones | `tests/b66a-fixer.test.ts` authLoadState. `b66a-tester-explore.cjs` abort/stored now asserts the chip is shown. |
| T-2: a signed-in user is treated as anonymous while the chunk loads | minor | fixed (header) / deferred (drill) | The header shows "Đang khôi phục phiên…" from the first render until the first auth event. Stopping a drill decision from being saved anonymously in that window would need drill code changes, so I did not make them. That part is backlog **B-66c** (Open, for the drill owner). | unit test (state starts as `restoring` synchronously), plus explore slow/stored |
| R-4: "Thử lại" cannot recover from a stale-deploy 404 | minor | fixed | `SUPABASE_LOAD_MSG` now says "… (kiểm tra kết nối mạng hoặc tải lại trang)". After the second consecutive failed load, a "Tải lại trang" button appears next to "Thử lại", in both the popover and the header chip | unit test (failures counter), plus explore abort/anon and abort/stored |
| R-5: tabs that never loaded the client do not follow a sign-in made in another tab | minor | accepted, documented | `docs/specs/B-66a.md` Risks | none |
| T-3: no busy state while the sign-in submit waits for the chunk; double submit sends 2 emails | minor | fixed | `Auth.tsx`: the submit is disabled with `aria-busy` and the status reads "Đang gửi link…". The handler is guarded, and focus returns to the submit button afterwards | explore slow/anon: busy state shown; click, click and Enter on a slow chunk send **1** OTP |
| Perf F-1: the signed-in cold restore waits for index.js before fetching the chunk | medium | fixed | `vite.config.ts`: plugin `gto-auth-preload` (build only; `transformIndexHtml`, `order: 'post'`, chunk name taken from `ctx.bundle`, injected only when the `supabaseClient` chunk exists, i.e. when the env is set). It injects an inline script **first in `<head>`**; after the stylesheet it ran about 200 ms later on Fast 3G. `src/lib/authBoot.ts`: exports `SESSION_KEY` and `CALLBACK_PARAMS`, and `authPreloadScript(href)` builds the script from them. There is no CSP in `vercel.json` or index.html. | `tests/b66a-fixer.test.ts`: the script runs in `vm` on 14 key/URL cases and must equal `shouldLoadAuthAtStartup`; constants are shared; a blocked localStorage does not break it. `b66a-tester.cjs`: anonymous has no preload link; with a stored session there is exactly 1 link and 1 fetch, and the fetch starts before index.js has arrived. That last check fails on the pre-fix build. |
| Perf F-2: drill p90 budget | low | not in scope | (the drill session owns it) | none |
| Perf F-3: no timing bench on the prod-env build | low | deferred | Backlog **B-66d** (Open). It needs a second preview server in the bench and a budget, and I could not validate a full bench run in this round. | none |
| Tester info: an expired magic link (`#error=…otp_expired`) shows no message | info, pre-existing | deferred | Backlog **B-66e** (Open) | none |
| Reviewer doc nit: `beginnerSync` uses `loadedSupabase()` | trivial | fixed | `docs/specs/B-66a.md` | none |

The reviewer's repro scripts are now covered by the tests above, so I deleted them: `qa/scripts/b66a-signout-race.mjs` and `qa/scripts/b66a-lazyclient-waiter-throw.mts`. The tester scripts now expect the new behaviour. `b66a-tester.cjs` no longer has the "wait for PUT before sign-out" workaround and has 2 new preload checks. In `b66a-tester-explore.cjs`, abort/stored expects the header chip, slow expects the busy state and the restoring state, and signoutsweep is now a PASS/FAIL check that expects 0/4. Also updated: the `tests/ux1.test.ts` db mock (it adds `authLoadState`).

## Sign-out design (R-1)
`signOutAfter(auth, writes, 3000)` does the following:
1. Waits for `writes` (`flushBeginner()`) or 3 s, whichever comes first.
2. Reads the user id.
3. Calls `auth.signOut()`. If that returns an error, it shows the error and keeps the session, as before.
4. Checks `getSession()` immediately, and again once `writes` settle. If a session for the **same user** is back, it calls `signOut({ scope: 'local' })`.

The same-user check means a different sign-in that happens later is never removed.

## Measurements
Bundle sizes, KiB raw / gzip -6:

| build | index.js | supabaseClient.js |
|---|---|---|
| normal (no env) | 189.13 / 63.15 (budget 200 / 65) | not emitted |
| dummy env, before fixes | 194.15 / 64.80 | 226.61 / 59.04 |
| dummy env, after fixes | **196.21 / 65.45** (budget 205 / 67, 97.7% of the gz budget) | 226.61 / 59.04 (unchanged) |

Vite reports index.js at 64.81 kB gz for the normal build and 67.0 kB gz for the dummy-env build.

A/B of the signed-in cold first load (`ab-session-preload.cjs` setup, median of 5, ms to the email showing in the header; data in `qa/reports/B-66a/ab-fixer-preload.json`). Columns: origin/main; HEAD before the fixes; this fix.

| | main | before | fix |
|---|---|---|---|
| session Fast 3G | 1,906 | 2,593 | **1,910** |
| session Fast 4G | 521 | 696 | **526** |
| anon Fast 3G / 4G render | 1,876 / 503 | 1,553 / 450 | 1,558 / 447 |
| chunk requests (session / anon) | 0 / 0 | 1 / 0 | 1 / 0 |

## Checks
- `npx tsc -p .`: pass
- `npm run typecheck:tests`: pass
- `npm test`: pass, 80 files / 1435 tests (+27 in `tests/b66a-fixer.test.ts`). Before the fix, 8 of the new tests fail: flush, the real-client race, and R-2. The backstop case also fails if the backstop is removed.
- `npm run build`: pass
- Normal build, served by `vite preview`: smoke.cjs 151/151, b66-tester.cjs 87/87
- Dummy-env build: b66a-tester.cjs 23/23; b66a-tester-explore.cjs, all scenarios, 57/57 (signoutsweep 0/4 at every gap; signout 6/6); smoke.cjs 151/151; 0 console errors outside the expected aborted-chunk ones.
- Port: **4177 was already taken** by a `vite preview` I did not start (PID 3540, serving `scratchpad/new-env`; PID 3815 also holds 4178). I left both running, and they are still running. I used 4179 instead, plus 4180 for the A/B server and 4181 for the pre-fix build. All servers I started are stopped.
- No screenshots changed outside `qa/reports/B-66a`.

## Notes
- `failures` counts every failed load. On an offline device, a hover prefetch followed by a click is already 2 failures, so "Tải lại trang" can show up on the first visible error. I left it this way because offering a reload when offline does no harm.
