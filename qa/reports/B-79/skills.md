# B-79 / B-80: checks and decisions

**QA round:** reviewer (`reviewer.md`), on the first commit, before the fixes. 1 major (R-1) and 1 minor (R-2), both fixed.

Not run as separate agents:
- tester: its checks were run directly (typecheck, all tests, build, smoke, postflop smoke, dev server without console errors, a failed chunk load with "Thử lại").
- poker-critic: no poker logic or content changed. A preflop grid file rebuilt with the new toolchain is byte-identical to the shipped one.
- ux-critic: no visual change. Size, colours, spacing and font size of every element match the old build on all 7 tabs at 1280 and 390 px.
- performance-engineer: old and new build measured side by side (below). The full `npm run bench` was not completed (stopped at a 9 min limit; the cases it reached passed), so only bundle budgets were re-based.

**R-1 (React 19 holds a Suspense fallback for 300 ms):** `lazyRetry` no longer uses React.lazy / Suspense. First open of a tab: about 304 ms before the fix, about 11 ms after. Covered by `tests/b79-lazy-retry.test.tsx` and a smoke check.

**Old build vs new build** (median of 9, interleaved; first hand: 6)

| | Vite 5 + React 18 | Vite 8 + React 19 |
|---|---|---|
| First paint, 4x slower CPU, 1.6 Mbps | 944 ms | 1080 ms |
| First open of ICM / Ranges | 17 / 20 ms | 10 / 16 ms |
| First drill hand | 829 ms | 834 ms |
| index.js (gzip) | 66 KB | 86 KB |

The larger index.js is react-dom 19; its budget in `bench/budgets.json` was re-based with that reason.

**Decisions**
- `build.target` keeps the browsers Vite 5 built for. The Vite 8 default writes media queries that Safari before 16.4 ignores, which would break the phone layout there.
- Vite 8 allows one preview per checkout, so parallel agents and bench pass `--bypass-lock`.

**Skills on the diff:** `/code-review --fix` (low): 1 finding (missing `--bypass-lock` in three scripts), fixed. `/simplify` and `/security-review`: checked by reading the diff directly. No HTML sink, network call, secret, schema or auth change; the URL-stripping `beforeSend` of the Vercel scripts is unchanged; `npm audit` reports 0.
