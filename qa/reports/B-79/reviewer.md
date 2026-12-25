# B-79 reviewer: toolchain + React majors

Scope: `git diff origin/main...HEAD`. No source edited, no test suite, build or server run.
Verdict: one user-visible regression to fix (R-1); one doc slip (R-2). No critical finding, no security finding.

## R-1 (major, CONFIRMED): the first open of every lazy panel now takes at least 300 ms, even when its chunk is ready
- Where: `src/components/lazyRetry.tsx` (`lazyRetry`) under React 19. Affects the `Suspense` in `src/App.tsx:75` (Ranges, ICM, Study, Push/Fold, Hands) and `lazyRetry` users elsewhere: `LazySlot` panels, `SolverTab.tsx:38`, `TrainerTab.tsx:40`, the settings drawer, `DrillRun.tsx:641`.
- Cause: once a Suspense fallback is committed, react-dom 19 delays the retry commit until 300 ms after it, also when the retry rendered completely (`react-dom-client.development.js:18200`, `FALLBACK_THROTTLE_MS` = 300). react-dom 18.3.1 committed a completed retry at once (`case RootCompleted: commitRoot`); it throttled only retries that were still suspended.
- Failure: click a tab for the first time. "Đang tải…" stays about 0.3 s although the chunk arrived within 13 ms. Measured in headless Chromium on the existing `dist/` (files served by request interception), ms after the click:

  | tab | fallback | chunks done | content |
  |---|---|---|---|
  | Ranges | 5 | 8 | 303 |
  | ICM | 5 | 8 | 304 |
  | Study | 7 | 12 | 304 |
  | Push/Fold | 6 | 13 | 304 |
  | Hands | 5 | 8 | 303 |

  With the chunk already imported before the click the content still appears at 302-304 ms, so prefetching alone does not help. By the same code path (not measured), `Feedback.preload()` (`DrillRun.tsx:411`) no longer makes the first answer's explanation immediate. The 150 ms budgets `app.tab.{Ranges,PushFoldSolver,ICM,Study}.tti` and `app.settings.drawerOpen` should fail on cold chunks. It happens once per component per page load. The React 18 side is read from the package source, not measured.
- Fix: in `lazyRetry`, keep the resolved component when `get()` succeeds and render it directly instead of through `React.lazy`, so a preloaded chunk never suspends. Then preload the tab chunks (idle, or pointerenter / focus on the nav button). For a truly cold load, show the loading text from component state (setState when the import settles) instead of a Suspense fallback; those commits are not throttled. Keep the retry-generation behaviour. Do not raise the budgets.

## R-2 (minor, CONFIRMED): search-and-replace reversed the B-79 backlog text
- Where: `docs/BACKLOG.md:86`.
- Failure: it now says bench / build:preflop "must stop calling `node_modules/vite-node/dist/cli.mjs`", which is the path this change moves to. The original said `node_modules/vite-node/vite-node.mjs`.
- Fix: restore the old path in that row (or mark the item done).

## Checked, no problem found
- React 19: ref callback in `IcmTab` returns nothing; `useId` is only an opaque key in `Term`; `PostflopLab` resets its `alive` ref on every mount.
- Vite 8 output: worker and wasm URLs, `import.meta.glob` chart chunks. `supabaseClient` has no static imports, so preloading that one file is enough. The preload plugin's env check matches `supabaseConfigured`.
- `build.target` equals the Vite 5 `modules` list; the CSS keeps `max-width` media queries, lowers `inset` and keeps the `-webkit-` prefixes.
- Vitest 5: default include also picks up `qa/scripts/*.test.ts`, as before; `restoreAllMocks` is only used with `spyOn`, so its narrower meaning changes nothing.
- Engines: vite, vitest, plugin-react and vite-node accept Node 22.12+ (CI) and 26 (Vercel). Dependabot still ignores majors.
- Vercel analytics / speed-insights 2: script paths unchanged; `beforeSend` (URL stripping) is queued before the script loads.
- No remaining reference to `vite-node.mjs` or an `esbuild` import outside old reports.

Not checked: a build with `VITE_SUPABASE_*` set, a real Vercel build on Node 26, real Safari / Firefox.
