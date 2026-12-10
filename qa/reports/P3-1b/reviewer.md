# Reviewer report: B-43 (P3-1b) shipped preflop grid

Scope: `git diff origin/main...HEAD -- src scripts vercel.json .gitattributes` on `feat/P3-1b-preflop-grid` (worktree /home/user/wt-P3-1b), plus spot checks of `public/preflop/df9ff312dc/`. Read-only; the probe scripts ran from the session scratchpad and import the worktree's `src/lib` by absolute path.

## Summary

| # | Severity | Area | Status |
|---|---|---|---|
| R-1 | major | gridId misses solver changes; loader serves unconverged decoded profiles | CONFIRMED |
| R-2 | major | grid fetch has no timeout, the hung promise is cached, and there is no Huỷ | CONFIRMED (by inspection) |
| R-3 | minor+ | "Đang tải dữ liệu tính sẵn…" with no Huỷ while queued behind a solve | CONFIRMED (by reasoning) |
| R-4 | minor | `immutable` cache vs rebuilds that reuse a gridId (`--only`, policy constants) | CONFIRMED (by inspection) |
| R-5 | minor | no integrity check: most same-length byte corruptions decode silently | CONFIRMED |
| R-6 | minor | gridNote lost on worker-LRU hits; 'fetch' note says "mạng?" for parse errors / 404 | CONFIRMED (by inspection) |
| R-7 | minor | "Stack khác" / snapping-slider UX and a11y gaps | CONFIRMED (by inspection) |
| R-8 | minor | build script: `--jobs abc` crash, unguarded child-line JSON.parse | CONFIRMED (by reasoning) |
| R-9 | maint. | duplicated ring rule, `gridId` option ignored by the URL | n/a |

Verified with no issues:
- P-1 best-response fill and EV recompute (see "Verified OK").
- Strict rejection of truncated data.
- Malformed headers are rejected.
- The canonical remap.
- Build determinism.

---

## R-1 (major): gridId misses solver changes; loader serves unconverged decoded profiles. CONFIRMED

**Where:**
- `src/lib/preflopGridBuild.ts:46-58` (`preflopFingerprint`, two probes)
- `src/lib/preflopService.ts:69-75` (`fromGrid` does not check the decoded result)
- `src/lib/preflopStudy.ts` `gridFooterText` (no "not converged" text)

**What's wrong:** Runtime staleness detection is only `file.gridId === PREFLOP_GRID_ID`. The gridId hashes a fingerprint of two probe sub-games: 6-max classic CO 30bb, and HU BB ante 25bb. Any solver path these probes don't hit can change without the gridId changing. One such path is the SB opener at n ≥ 3 (`preflopSizes`, `open = openBb + 1` when `k === n - 2`). The AC 2 cases don't cover an SB opener either. AC 6 only covers HU.

**Reproduction:**
- I copied `src/lib` to the scratchpad and changed the SB open rule to `openBb + 0.5`.
- `gridIdOf(preflopFingerprint(m))` was still `df9ff312dc`, so the AC 5 test would stay green.
- I then decoded the shipped SB files with the modified solver:

| file, opener | shipped decodedExpl | expl under the new rule | converged |
|---|---|---|---|
| pf-cl0.125-6max-o2-s40 k4 | 0.0007 | 0.0505 | false |
| pf-bb1-ring-o2-s40 k7 | 0.0007 | 0.0521 | false |
| pf-none-ring-o2.5-s60 k7 | 0.00067 | 0.0260 | false |
| pf-cl0.125-9max-o2.2-s50 k7 | 0.00063 | 0.0431 | false |
| pf-bb1-ring-o2-s25 k7 | — | layout changed, rejected ('stale') | — |

`fromGrid` accepts all four decodable files as `source: 'grid'`. The UI shows "Dữ liệu tính sẵn" with a footer reading "exploitability 0.0505 bb". The footer has no "chưa đạt mục tiêu" warning because `gridFooterText` ignores `converged`. Users would study charts from the wrong game.

**Fix:**
1. In `fromGrid`, treat `!res.converged` (decoded exploitability > PREFLOP_TARGET) as `'stale'`. This is free: `evaluatePreflopProfile` already computes it. It catches any model change that makes the stored strategy wrong, whether or not the fingerprint saw it.
2. Add an SB-opener probe to `preflopFingerprint`, e.g. 9-max BB ante 40bb k = 7. Consider a deep probe too (60bb, open 2.5) so 3-bet-size and SPR-cap paths are covered.
3. Add an SB-opener case to the AC 2 "shipped ≡ fresh" list.

---

## R-2 (major): grid fetch has no timeout, the hung promise is cached, and there is no Huỷ. CONFIRMED (by inspection)

**Where:**
- `src/lib/worker.ts:50` (`fetch(...)` with no signal or timeout)
- `src/lib/preflopService.ts:45-48` (the `files` LRU keeps the pending `lazy` promise)
- `src/components/PreflopStudy.tsx:102` (no Huỷ while `busy && gridStack && !progress`)

**What's wrong:** A grid fetch that stalls never settles. Examples: a stalled HTTP/2 stream, a captive portal, or a very slow mobile link. The browser has no default fetch timeout. Three things combine:
- `lazy` only clears on rejection, so the pending promise stays in `files` and every later request for that file awaits the same promise.
- `computeLatest` allows one request per channel at a time, so every later preflop request (other stacks, "Stack khác" solves) queues behind it.
- On a grid stack the UI shows "Đang tải dữ liệu tính sẵn…" with no Huỷ.

The only exit is a stack the UI labels as a solve: its Huỷ aborts the shared controller and restarts the worker. Users won't find that.

**Failure scenario:** On a flaky phone connection the user taps 40. The 40bb file request hangs. The Study view says "loading" forever. Tapping 25, 30, etc. only queues more requests.

**Fix:** Pass `AbortSignal.timeout(8000)` (or similar) to `fetch` in `fetchFile`. A rejection then reaches `fromGrid`, which falls back to a solve with gridNote 'fetch', and `lazy` clears the entry. Defense in depth: show Huỷ for grid loads after about 1.5 s.

---

## R-3 (minor+): "Đang tải dữ liệu tính sẵn…" with no Huỷ while queued behind a solve. CONFIRMED (by reasoning)

**Where:**
- `src/components/PreflopStudy.tsx:102`
- `src/lib/compute.ts:59,72` (progress is only forwarded for the latest token; the new call waits in `ch.next`)

**Scenario:**
1. Grid family, "Stack khác" 33: an on-demand 9-max solve that takes several seconds.
2. The user taps 25 while it runs.
3. `running.key` becomes the 25bb key. `progress` is reset to null, and the 33bb solve's progress is filtered out because it is no longer the latest token.
4. `busy && gridStack && !progress` is true, so the UI says "loading precomputed data" with no Huỷ for the rest of the 33bb solve, which can take seconds.

The label is wrong (it's waiting on a solve, not a load), and the user can't cancel.

**Fix:** Expose "sent to the worker" vs "waiting" from `computeLatest`/`latestSolver`, for example a `running.started` flag set in `run`. Show the grid-loading label only once started; otherwise show "Đang chờ…" with Huỷ. A simpler option: keep the grid label only while no other key's request is in flight.

---

## R-4 (minor): `immutable` cache vs rebuilds that reuse a gridId. CONFIRMED (by inspection)

**Where:**
- `vercel.json` headers (`/preflop/(.*)` → `max-age=31536000, immutable`)
- `scripts/build-preflop.ts:99` (`--only` rebuilds in place into the current gridId directory)
- `src/lib/preflopGridBuild.ts:62-64` (`gridIdOf`)

**What's wrong:** Immutable caching is only safe if the bytes at a URL never change. Several things can change file content without changing the gridId:
- `--only`, which exists to rewrite files in an existing gridId directory.
- Build-policy constants missing from `gridIdOf`: `PREFLOP_TARGET` (decides re-solves), `PREFLOP_BUILD_MIN_TARGET`, `PREFLOP_REACH_EPS` (only visible through the probes).
- `quantizeRow` or the encoder.
- A `walkGridOpener` order change without a format bump.
- Any R-1 false negative.

Returning users keep the old bytes for up to a year. With R-1's fix they would get a permanent 'stale' fallback; without it, wrong charts.

**Fix:**
- Option A: name the directory after a content hash computed post-build, e.g. `<gridId>-<fnv(all file bytes)>`, and have the test check the prefix.
- Option B: make `--only` refuse to write a file whose bytes differ from the committed one, and add the policy constants to `gridIdOf`.

---

## R-5 (minor): no integrity check; most same-length byte corruptions decode silently. CONFIRMED

**Where:** `src/lib/preflopGrid.ts:174-216`

**Reproduction** (pf-bb1-ring-o2-s25, k = 3, 3960 bytes):
- Truncations: all 3960 lengths rejected. Good.
- Single-byte corruptions (byte + 37 mod 201): 363 of 566 accepted without error.
- `iterations: -5` and `decodedExploitability: 1e9` accepted. `iterations` is shown in the footer.
- `openers: null`, a string ante, a string `n` and bad base64 are all rejected. Good.

**Risk:** Low for same-origin HTTPS. The real exposure is a build-time or tooling corruption that keeps the length.

**Fix:**
- Store a per-opener `fnv1a64(data)` in the header and check it in `decodeOpener`.
- Require `Number.isInteger(iterations) && iterations >= 0`.
- R-1's converged check also catches the larger corruptions.

---

## R-6 (minor): gridNote lost on worker-LRU hits; misleading 'fetch' note. CONFIRMED (by inspection)

**Where:**
- `src/lib/preflopService.ts:93` (`serve(hit, true)` has no note)
- `src/lib/preflopService.ts:63-66` (every `file()` rejection maps to 'fetch')
- `gridNoteText('fetch')` ("mạng?")

**What's wrong:**
- After a fallback, revisiting the spot through the worker LRU shows "Giải trực tiếp" on a grid stack with no explanation. The main-thread lru(8) usually keeps the note, but not after 8 other spots.
- A JSON parse error (truncated body, an HTML 200 from a proxy) or a 404 for an old gridId in a stale tab is reported as a network problem.

**Fix:**
- Store `gridNote` in the `Entry` and serve it on hits.
- Split the 'fetch' wording ("không tải được / đọc được"), or map non-network errors to 'stale'.

---

## R-7 (minor): "Stack khác" / snapping-slider UX and a11y gaps. CONFIRMED (by inspection)

**Where:** `src/components/PreflopStudy.tsx:170`, `:181-184`, and `src/lib/preflopStudy.ts` `otherStack`

- **Wrong aria-valuetext.** At an off-grid stack (e.g. 33) the slider thumb sits at the nearest grid stack, and `aria-valuetext` says "30 bb". Screen readers announce the wrong stack. Fix: when `offGridStack`, use `${choice.stackBb} bb (giải trực tiếp)`.
- **Grid stacks are silently refused.** Typing a grid stack (25) or a non-integer gives a disabled button labelled "Giải bb", and Enter does nothing. Fix: jump to grid stacks (`update({stackBb})`), and show a `title` / hint for out-of-range input.
- **Can't snap back with the slider.** Clicking the thumb's own notch when at 33 doesn't fire `onChange`, so the user can't return to 30 by slider. The quick buttons still work, so this is cosmetic.

---

## R-8 (minor): build script robustness. CONFIRMED (by reasoning)

**Where:** `scripts/build-preflop.ts:102`, `:124`

- `--jobs abc` gives `Number('abc')` = NaN, so `Math.max(1, NaN)` = NaN, `Array.from({length: NaN})` = `[]`, and `shards.reduce` on the empty array throws "Reduce of empty array with no initial value". Fix: `const j = Number.parseInt(...); if (!(j >= 1)) throw ...`.
- Any child stdout line starting with `{` goes through `JSON.parse` unguarded inside a stream `data` handler. A stray log line crashes the orchestrator with an uncaught exception and leaves the shards orphaned and `<gridId>.tmp` behind. Fix: try/catch, or prefix stats lines with a marker such as `@@stats `.
- `--only` after a solver change silently writes a partial new `<newGridId>/` directory and doesn't update `preflopGridId.ts`. AC 4 catches it later. Fix: fail fast when `only && gridId !== PREFLOP_GRID_ID`.

---

## R-9 (maintainability)

- `src/lib/preflopGridBuild.ts:191` (`servedOpeners`) re-implements the ring rule (`g.n >= 3 && g.ante.type !== 'classic' ? 9 - g.n : 0`) instead of using `preflopGridRef`/`canonicalPreflop`. If the rule changes, the dashboard and the AC 14/15 checks would diverge from the runtime. Use `preflopGridRef(g, k)` (`.file`, `.kFile`, `.shift`).
- `src/lib/preflopService.ts:38` vs `:40`: `preflopGridUrl` always uses the constant `PREFLOP_GRID_ID`, while the service takes a `gridId` option that only affects the decode check. Pass `gridId` into the URL builder, or drop the option.
- `PF_QUICK_STACKS` duplicates `PF_GRID.stacks`. A test covers it; deriving one from the other would remove the trap.

---

## Verified OK

- **P-1 fill / EV recompute** (`src/lib/preflop.ts` `publishBestResponses`, `evaluatePreflopProfile`).
  - For rows with exactly zero own reach (the decoded grid), a one-pass fill is exact. Their counterfactual values don't depend on other zero-reach rows, because every cross-dependency is weighted by the other side's own reach. Placeholder rows (last action = 1) therefore can't leak.
  - For live solves (own reach in (0, ε)) I ran 210 on-demand solves at PREFLOP_TARGET: 7 stacks (incl. off-grid 18/22/27/33/45) × 3 antes × 5 (n, k) × open 2 / 2.3. Post-fill exploitability never exceeded the last in-loop value, and `converged` was always true.
  - `exploitability()` only reads `cfv`, so filling from the last `evaluate('avg')` is consistent.
- **Decoder strictness:** exact layout length (too short or too long), units over 200, bad base64, wrong format / gridId / quant, invalid game, opener out of range, and a header holding a different game (service check) are all rejected. Every error is caught in `fromGrid` and falls back to a solve.
- **Canonical key / remap:**
  - Exact for BB / no-ante games with n ≥ 3. The SB open (+1 at `k = n − 2`), `inPosition`, dead money and `canFlat` all depend only on the seats behind the opener.
  - `remapOpenerResult` and the equities slice drop only null seats.
  - Classic antes and HU are never canonicalized.
- **Determinism:** no timestamps; the stats lines are not written to the files; `stretchedCache` holds pure values; output doesn't depend on `--jobs` (one file per process run, built sequentially).
- **Loader:**
  - A failed fetch is not cached (`lazy` resets).
  - Prefetch is sequential, swallows errors, and is skipped with Save-Data.
  - Huỷ / abort restarts the worker and drops caches, as documented.
  - Concurrent same-file requests share one fetch.
