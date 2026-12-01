# Reviewer report — round-1 (full baseline)

Scope: all of `src/`, `supabase/schema.sql`, `tests/`, configs, CI, git history (secrets).
Baseline: `npx tsc -p .` clean; `npm test` 7/7 pass.
Repro script: `qa/scripts/reviewer-repro.ts` (run `npx vite-node qa/scripts/reviewer-repro.ts`).

## Findings (most severe first)

### R-1 — major — `src/lib/hands.ts:78` — suited/offsuit dash ranges ("ATs-A6s") can never be parsed — CONFIRMED
**What's wrong:** The token is upper-cased, then only a *trailing* `S`/`O` is lower-cased. In `ATs-A6s` the middle `S` stays upper-case (`ATS-A6s`), so the dash regex on line 97 (which needs lowercase `[so]` and a matching `\3`) never matches. The whole branch on lines 97–101 is dead code.
**Failure scenario:** Importing `ATs-A6s`, `A6s-ATs`, `KQo-K9o` or `AJo-A9o` in the Ranges tab, or typing one as an Equity range, fails with `Cannot parse token: ATs-A6s`. This is standard range notation (PokerStove/Flopzilla/GTO tools all export it), so pasting ranges from other tools fails. Pair dashes (`55-88`) still work. The repro prints `THROWS` for all four inputs.
**Fix:** Normalise case per character. No rank letter is S or O, so: `const t = tok.toUpperCase().replace(/[SO]/g, (c) => c.toLowerCase());`. Add a regression test (`ATs-A6s` → 5 classes, `KQo-K9o` → 4 classes).

### R-2 — major — `src/components/EquityTab.tsx:24,39` — equity is shown next to the wrong player — CONFIRMED (traced with exact inputs)
**What's wrong:** `players = inputs.filter(s => s.trim())` drops blank rows, but the results are displayed as `res.equity[i]` by the *unfiltered* row index. The result is also kept when rows are edited or removed.
**Failure scenario:**
- Inputs `P1=AsKs`, `P2=""`, `P3=QQ`. The worker computes `[AsKs, QQ]`. The UI shows QQ's equity on the empty P2 row, and nothing on P3.
- Or: compute for 3 players, then click × on P1. P2's row now shows P1's old number. The win/tie line is mislabeled the same way.
**Fix:** Keep the original index for each player (`inputs.map((s,i)=>[s,i]).filter(...)`) and map the results back to those indices. Also clear `res` whenever `inputs` or `board` change, or store the inputs the result was computed from.

### R-3 — major — `src/lib/compute.ts:6-18`, `src/components/SolverTab.tsx:12-17` — a worker failure leaves the UI stuck forever — PLAUSIBLE
**What's wrong:** `compute.ts` sets no `worker.onerror` or `onmessageerror`. If the worker fails to load or crashes, every pending promise stays unresolved forever. Examples: browsers without module-worker support (Firefox < 114, `type: 'module'`), a CSP block, OOM, or an exception thrown outside the `try`. Separately, `SolverTab.solve` has no try/catch/finally. If `compute` rejects, `progress` is never reset, so the Solve button stays disabled and the rejection is unhandled.
**Failure scenario:** On an older Firefox the Equity button shows "Đang tính…" indefinitely and the Solver shows "Đang dựng ma trận 0%" indefinitely, with no error message.
**Fix:** In `compute.ts`, add `worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message || 'Worker failed')); pending.clear(); }` (plus `onmessageerror`). Wrap `SolverTab.solve` in `try { … } catch (e) { setErr(...) } finally { setProgress(null) }` and render the error.

### R-4 — minor — `src/components/TrainerTab.tsx:50-54` — keyboard shortcuts fire with modifier keys, recording bogus drills — CONFIRMED (code path)
**What's wrong:** The handler checks only `e.key`. It ignores `ctrlKey`, `metaKey`, `altKey` and `e.repeat`.
**Failure scenario:**
- Pressing Ctrl/Cmd+R to reload records a "raise" answer, which is saved to `drill_results` before the reload.
- Ctrl/Cmd+F (browser find) records a "fold".
- Both skew the stored accuracy stats.
**Fix:** Add `if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;`. Optionally also ignore `HTMLTextAreaElement`/`HTMLSelectElement`/contentEditable targets, and accept `R`/`F` with Caps Lock on.

### R-5 — minor — `src/components/TrainerTab.tsx:33,44` + `src/lib/db.ts:43-48` — stored stats lag one drill behind and can go out of order — PLAUSIBLE
**What's wrong:** `act` calls `saveDrill` without waiting for it, then bumps `session.total`, which triggers `drillStats()`. `saveDrill` first makes a network call (`auth.getUser()`) and only then inserts, so the stats query almost always runs before the insert lands. Responses are also not ordered: an older `drillStats` response can overwrite a newer one.
**Failure scenario:** A logged-in user answers a drill and the history table does not include it. The table is always about one drill behind.
**Fix:** Refresh the stats after `saveDrill` resolves (`saveDrill(...).then(refreshStats)`), and ignore stale responses with a request counter or AbortController-style flag.

### R-6 — minor — `src/lib/db.ts:45-47` — `saveDrill` swallows insert errors and makes an auth round-trip on every answer — CONFIRMED (code)
**What's wrong:**
- The `{ error }` from `insert` is never checked, so RLS or constraint or network failures are silent. The caller's `.catch(() => {})` would not see them anyway.
- `supabase.auth.getUser()` hits the Auth server on every single answer.
**Fix:**
- Use `(await supabase.auth.getSession()).data.session` (local), or pass the `user` that is already in React state.
- Check `error` and throw it.
- Surface a non-blocking warning in the UI.

### R-7 — minor — `src/lib/hands.ts:76-77` — frequencies are not validated to [0,1] — CONFIRMED
**What's wrong:** Any numeric value is accepted:
- `AA:5` → weight 5
- `AA:-1` → negative weight, so `rangePercent` is negative
- `AA:` → `Number('') = 0`, so the hand is silently removed
- `AA:Infinity` → `rangePercent` = Infinity

With an `Infinity` weight in the Equity tab, every cumulative weight becomes `Infinity` and the binary search always returns combo 0. Other hands in the range are silently ignored and card removal breaks. The repro shows `AA:Infinity, KK` vs QQ returning about 80% using one fixed AA combo.
**Fix:** Reject `freqStr === ''` and any `!Number.isFinite(f) || f < 0 || f > 1` with `Bad frequency in …`. Add a test.

### R-8 — minor — unhandled promise rejections / errors not shown — CONFIRMED (code)
These calls have no catch, so a network error becomes an unhandled rejection and the user gets no feedback:
- `RangesTab.tsx:62` — `deleteRange(s.id).then(refresh)`
- `Auth.tsx:9` — `supabase.auth.getUser().then(...)`
- `Auth.tsx:31` — the `signInWithOtp` await inside the submit handler: a thrown fetch error skips `setMsg`
- `Auth.tsx:23` — `signOut()`

**Fix:** Add `.catch(e => setErr(e.message))` (or the equivalent) in each place.

### R-9 — minor — `src/components/Auth.tsx:9-10` — auth state race — PLAUSIBLE
**What's wrong:** `getUser()` is a network request. `onAuthStateChange` (INITIAL_SESSION, SIGNED_OUT, …) can fire first, and the slower `getUser` response then overwrites the newer state.
**Failure scenario:** The user signs out right after page load, and the header shows them as logged in again until the next event.
**Fix:** Rely only on `onAuthStateChange`, which emits `INITIAL_SESSION` in supabase-js v2. Or ignore the `getUser` result once an auth event has been received.

### R-10 — minor — `supabase/schema.sql:28-33` — RLS is correct but not efficient at scale — CONFIRMED (code)
**Security is OK.** `using` + `with check (auth.uid() = user_id)` blocks:
- reading other users' rows
- inserting with a forged `user_id`
- re-assigning `user_id` on update
- anon access (uid is null)

The `drill_stats` view is `security_invoker`, so it inherits RLS. That needs Postgres 15+, which current Supabase projects have.

**Performance issues:**
- `auth.uid()` is re-evaluated per row. Supabase's advisor recommends `(select auth.uid()) = user_id`.
- `ranges` has no index on `user_id`, so every list or delete scans the whole table.

**Hardening (optional):** No CHECK constraints on `data`, `name`, `correct_freq` or `action`, so a user can store arbitrary or huge JSON in their own rows. This only affects them, but it is unbounded storage. Consider `check (jsonb_typeof(data)='array' and jsonb_array_length(data)=169)` and `check (length(name) <= 100)`.

## Checked, no issue found
- **Evaluator:** 200k random 7-card hands compared with best-of-21 five-card subsets gave 0 mismatches. Straight/wheel bit math and the full-house/two-trips/three-pairs paths are correct. Flush is checked before full house, but the two cannot coexist in ≤7 cards.
- **Equity sampling:** rejection sampling of whole deals gives the correct joint distribution with card removal. No infinite loops: the board draw always has free cards. Impossible deals throw after `samples*50` attempts, about 0.3–0.6 s at 100k samples. Near-impossible deals silently return fewer samples, but the UI shows the sample count.
- **Push/fold:** the blocking weights, the EV formulas (fold −sb, BB fold +bb, showdown `eq·2S − S`) and the fictitious-play averaging are consistent. Negligible: the diagonal `eq[i][i]` is set to `1-e` instead of 0.5.
- **`classOf` and the grid layout:** covered by a test.
- **XSS:** no `dangerouslySetInnerHTML`; email and range names are rendered as text.
- **Secrets:** none in the tree, the git history or `dist`; `.env` is gitignored and `.env.example` has placeholders.
- **Without Supabase env vars:** the app runs in local mode, and all db functions guard against `supabase === null`.
