# B-66 performance review (beginner mode: tab intros, `<Term>` popovers, "Thuật ngữ" dialog)

Branch `feat/b66-beginner` at 80de3bc, compared with origin/main 1e3ba74 (the merge base). Container: 4 vCPU, Node 22,
headless Chromium. Host 1-min load 0.6 to 1.8 during the runs (other agents active). Timing comparisons are interleaved
A/B runs of origin/main against B-66 on the same host and port (4176): one static server picks the build from the Host
header (`a.localhost` / `b.localhost`), and the arm order alternates per iteration. `src/` was not changed.

Files:
- `bench/app.bench.mjs`: new B-66 block, with `app.term.firstOpen` (+ `.tbt`), `app.term.open.cached`,
  `app.glossary.open` (+ `.tbt`).
- `bench/budgets.json`: budgets for those 5 ids, plus timing notes appended to `_doc_b66`.
- `qa/reports/B-66/bench-results.json`: full app bench, compared with B-81.
- `qa/reports/B-66/ab-main-vs-b66.cjs` / `.json`: A/B of first load, every tab, listeners, drill answer, mode on / off.
- `qa/reports/B-66/ab-study-term.cjs`: Study tab after 0.3 s / 2.5 s idle, and the in-page popover paint.
- `qa/reports/B-66/ab-satellite.cjs`: satellite next-hand A/B.
- `qa/reports/B-66/sizes-vs-main.mjs`: per-chunk size diff.

The scripts take the scratch directory that holds `dist-main/` and `dist-b66/` as their first argument.

## 1. Bundle sizes per chunk (KB raw / gzip; deterministic)

Local build (no Supabase env, which is what `bench/app.bench.mjs` measures):

| chunk | origin/main | B-66 | delta gz | budget | status |
|---|---|---|---|---|---|
| index.js | 180.66 / 60.43 | 186.59 / 62.43 | **+2.00** | 200 / 65 | ok (96%). The spec target was +1.5, see F-2 |
| index.css | 11.91 / 3.53 | 12.62 / 3.72 | +0.19 | 13 / 3.8 | ok, **near budget** (97.1% / 98.0%). Spec cap is +0.5, see F-3 |
| Glossary.js (new, lazy) | — | 10.10 / 4.42 | +4.42 | 11.6 / 5.1 (new) | ok. Spec cap is 7 KB gz |
| Glossary.css (new, lazy) | — | 0.51 / 0.30 | +0.30 | 0.6 / 0.35 (new) | ok |
| StudyTab / SolverTab / IcmTab | | | +0.08 / +0.08 / +0.07 | unchanged | ok (`Term` import + markup) |
| DrillTab / DrillFeedback / PreflopStudy | | | +0.04 / +0.03 / +0.02 | unchanged | ok. DrillTab 37.76 / 14.51 is near its budget (98.1% / 97.4%); it was 37.65 / 14.48 before |
| worker, chartWorker, every worker chunk | | | 0 | unchanged | identical bytes (same hash) |
| **all JS + CSS** | 725.69 / 283.86 | 743.83 / 291.09 | **+7.23** | | 4.72 of the 7.23 is in the new lazy Glossary chunk |

Build with Supabase env set (dummy `VITE_SUPABASE_*`, which is what Vercel ships):
- index.js: 410.93 / 120.44 → 417.45 / 122.69 (**+2.25 KB gz**).
- New `beginnerSync.js`: 0.26 / 0.22. It is loaded at sign-in only.
- Production `index-suTRDNl2.js`, fetched today: 421.1 KB raw / 123.1 KB gz (gzip -9). See F-1.

What B-66 adds to index.js, from the source map (raw / standalone gz; gzip shares context, so the sum overstates the
real +2.0):

| module | local | Vercel build |
|---|---|---|
| components/TabIntro.tsx (6 intros + header button) | 2.20 / 1.21 | same |
| components/Term.tsx (trigger, open-term store, loading / retry shell) | 1.38 / 0.76 | same |
| components/beginner.ts (prefs store, idle prefetch, dialog state) | 1.02 / 0.57 | 1.25 / 0.68 (+ useBeginnerSync body) |
| lib/beginner.ts (readPrefs / mergePrefs / serialize) | 0.80 / 0.44 | 1.11 / 0.60 (+ `accountSync`, used only by the sign-in chunk) |
| App.tsx wiring | ~0.35 raw | same |

**Verdict on +2.0 KB gz (local) / +2.25 KB gz (Vercel) against the 1.5 KB target: acceptable.**
- index.js stays within its unchanged 200 / 65 budget (62.43 = 96%).
- Parse and compile cost is about 1 ms.
- First-load TTI and TBT show no measurable change in the A/B (§2).
- The six intros are required, first-paint copy: about 1.2 KB standalone gz, Vietnamese text with diacritics. They are
  what pushes the delta past 1.5.

The only change that would get back to +1.5 is to lazy-load the intros. That would make the intro appear one request
after first paint, above the tab content, which is a layout shift on every new user's first visit (CLS is reported by
Speed Insights). I do not recommend it.

Cheap reductions (I measured R1 and R2 in a scratch copy; R3 and R4 are estimates):

| # | change | saving |
|---|---|---|
| R1 | Move `accountSync` (and its `serializePrefs` use) from `src/lib/beginner.ts:60-83` into a new `src/lib/beginnerAccount.ts` imported only by `beginnerSync.ts`. Tests import it from the new path. Today Rollup keeps it in index because `lib/beginner.ts` is an index module. | **−0.13 KB gz index.js on Vercel builds** (0 locally: tree-shaken there). beginnerSync.js 0.22 → 0.38. Measured |
| R2 | Keep only `.term-pop { position: fixed; z-index; width; margin }` in `src/styles.css:213` (the loading shell needs it). Move `.term-pop.panel` padding, font-size, box-shadow, `.term-pop p` and `.term-pop .row` into `glossary.css`. The real popover lives in the Glossary chunk, so its CSS is already loaded when it renders. | **index.css −0.15 raw / −0.04 gz** (12.47 / 3.68). Glossary.css +0.06 gz. Measured |
| R3 | Move `closeGlossary` and the `opener` bookkeeping (`src/components/beginner.ts:86-98`) into `Glossary.tsx`. They are only called from the dialog, but `beginner.ts` is an index module. | about −0.05 KB gz (estimate) |
| R4 | `src/App.tsx:21`: derive the intro key (`tab.toLowerCase().replace('/', '')`) instead of the `INTRO` record. | about −0.03 KB gz (estimate) |

R1 to R4 together save about 0.2 KB gz on production. They are worth doing as part of the fix round, but they do not
change the verdict. Update `_doc_b66` with the Vercel delta (+2.25), because the current note only gives the local
number.

## 2. Timings: interleaved A/B, origin/main (A) vs B-66 (B), n = 10, median [min–max] ms

"on" = fresh device, which is beginner mode on by default. "off" = a returning device with `gto.beginner = {on:false}`.

| metric | A on | B on | Δ | A off | B off | Δ |
|---|---|---|---|---|---|---|
| first load (nav → header) | 189.5 [130–224] | 186.9 [156–252] | −2.6 | 165.0 [119–209] | 170.1 [135–218] | +5.1 |
| first load TBT | 0 | 0 | 0 | 0 | 0 | 0 |
| tab Study | 106.1 [69–118] | 123.0 [81–171] | +16.9 | 98.4 [71–127] | 103.1 [83–131] | +4.7 |
| tab Ranges | 107.7 [66–144] | 105.1 [79–189] | −2.6 | 91.0 [77–140] | 114.6 [77–175] | +23.6 |
| tab Equity | 58.3 | 56.0 | −2.3 | 50.1 | 54.4 | +4.3 |
| tab Push/Fold | 77.2 | 73.7 | −3.5 | 69.8 | 74.3 | +4.5 |
| tab ICM | 72.5 | 76.6 | +4.1 | 80.1 | 74.1 | −6.0 |
| tab Trainer | 58.6 | 55.6 | −3.0 | 53.1 | 52.6 | −0.5 |
| every tab TBT | 0 | 0 (one 44 ms Ranges outlier) | 0 | 0 | 0 | 0 |
| drill answer, keydown → `.dr-feedback` committed | 18.6 [12–38] | 18.6 [15–29] | 0.0 | 18.5 [12–36] | 18.8 [12–37] | +0.3 |
| drill answer, keydown → next frame | 31.8 | 31.4 | −0.4 | 30.9 | 29.9 | −1.0 |
| Glossary / beginnerSync requests (load + all tabs + drill) | 0 | 2 (JS + CSS, idle prefetch) | | 0 | **0** | |
| listeners on `window` / `document` after all tabs (CDP) | React root set / `selectionchange, visibilitychange` | **identical** | | same | **identical** | |
| page errors | 0 | 0 | | 0 | 0 | |

The Study and Ranges outliers are within the per-arm spread. To check Study, I ran a focused A/B (n = 12, Study clicked
0.3 s and 2.5 s after first load):

| arm | 0.3 s | 2.5 s |
|---|---|---|
| main | 98.7 | 90.7 |
| B on | 106.9 | 99.0 |
| B off | 103.1 | 103.3 |

So B-66 is about +5 to +10 ms (5 to 10%) on the Study first open, in both modes. It does not come from the idle
prefetch (the off mode, which has none, shows it too). It fits the StudyTab chunk growing +0.08 KB gz and one more
block rendering above the tab. This is below the 10% flag line and far under the 150 ms budget. No action.

**No work when beginner mode is off** (popover listeners and prefetch):
- `TermPopover.tsx` adds its `keydown` / `focusout` / `pointerdown` / `resize` / `scroll` listeners only while a
  popover is open. The `window` and `document` listener sets after visiting every tab are identical to main in both
  modes.
- The idle prefetch is gated on `on`: no Glossary or beginnerSync request in off mode.
- `<Term>` renders plain text when off. Each mounted `<Term>` still holds two module-store subscriptions (see F-4).
  These are JS `Set` entries, not DOM listeners, and they never fire while the mode is off.

**Drill answer latency is unchanged**: 18.6 vs 18.6 ms with the mode on, 18.5 vs 18.8 ms off. That includes
`StatsLine` / `Feedback` now rendering `<Term>`.

B-66 interactions (B build, n = 10 A/B runs and 5 bench runs):

| metric | A/B median [min–max] | app bench (median of 5) | budget (new) |
|---|---|---|---|
| first term click → popover, Glossary JS + CSS cold (`app.term.firstOpen`) | 92.1 [75–111] | 83.4 | 150 |
| its TBT | 0 | 0 | 50 |
| same term again, chunk cached: click event → popover committed (in page) | 3.9 [2.1–13.6] (n = 48) | — | — |
| same, event → next frame (`app.term.open.cached`, spec ≤ 50) | 11.7 [9.1–17.6] (n = 48) | 11.8 | 50 |
| header "?" → Thuật ngữ dialog, chunk cold (`app.glossary.open`) | 71.5 [60–180] | 69.9 | 150 |
| its TBT | 0 | 0 | 50 |
| Thuật ngữ, chunk cached | 61.3 | — | — |
| typing "ap luc" in the search, TBT | 0 | — | — |

`app.term.open.cached` is measured in the page. Timed from the test side, the same open reads 43 ms [37–82], because
the Playwright click round trip alone is about 30 ms. A test-side budget of 50 ms would have been flaky, and it would
not measure what the spec means.

## 3. Full app bench (`bench/app.bench.mjs`, B-66 build, previous = B-81)

`BENCH_PREV=B-81 node bench/check.mjs B-66` → `qa/reports/B-66/bench-results.json`. Rows for B-66 and the first-paint
path:

| id | value | budget | previous (B-81) | delta | status |
|---|---|---|---|---|---|
| bundle.index.js.gzip | 62.43 KB | ≤ 65 | 60.43 | +3.3% | ok |
| bundle.index.css.gzip | 3.72 KB | ≤ 3.8 | 3.53 | +5.4% | ok (near budget) |
| bundle.index.css.raw | 12.62 KB | ≤ 13 | 11.91 | +6.0% | ok (near budget) |
| bundle.Glossary.js.gzip | 4.42 KB | ≤ 5.1 | — | new | ok |
| bundle.Glossary.css.gzip | 0.30 KB | ≤ 0.35 | — | new | ok |
| app.firstLoad.tti | 161 ms | ≤ 300 | 179 | −10.1% | ok |
| app.firstLoad.tbt | 0 | ≤ 50 | 0 | — | ok |
| app.tab.{Trainer, Ranges, Equity, PushFoldSolver, ICM, Study}.tti | 75 / 71 / 51 / 48 / 68 / 64 ms | ≤ 150 | 78 / 88 / 52 / 51 / 69 / 82 | −1% to −22% | ok, TBT 0 |
| app.term.firstOpen | 83.4 ms | ≤ 150 | — | new | ok |
| app.term.open.cached | 11.8 ms | ≤ 50 | — | new | ok |
| app.glossary.open | 69.9 ms | ≤ 150 | — | new | ok |
| app.drill.next / .icm / table.next | 26 / 305 / 26 ms | ≤ 500 | 46 / 335 / 34 | down | ok |
| app.drill.report.open | 93 ms | ≤ 300 | 120 | −22% | ok |
| app.firstLoad.tti.saved100k | 172 ms | ≤ 300 | 153 | +12.4% REGRESSION (flag) | ok. Same code path as firstLoad, which went −10%; host spread |
| **app.drill.satellite.next** | **1,002 ms** | ≤ 500 | 608 | +65% | **FAIL**. Not B-66, see F-5 |
| **app.nashChart.onDemand.6max** | **12,007 ms** | ≤ 12,000 | 15,070 | −20% | **FAIL** by 0.06%. chartWorker has the same bytes (same hash); host. See F-5 |

Other flags:
- `bundle.RangeImport.js` +27% vs B-81. That is the B-81 fix round that was already merged into main (its budget was
  re-based there), so it is not B-66.
- Near-budget warnings: DrillTab (98%) and study.js (99%) are unchanged from main. index.css (98%) is B-66, see F-3.

I did not touch the drill budgets.

## 4. Findings

**F-1 (medium, pre-existing, not caused by B-66): production index.js is about twice the budgeted size.**
- Where: `src/lib/db.ts:1,8` (static `import { createClient } from '@supabase/supabase-js'` + eager `createClient`).
- The bundle bench builds without `VITE_SUPABASE_*`, so `supabase` is `null` and supabase-js is tree-shaken. The
  Vercel build has the env, and its index.js is 411 KB raw / 120 KB gz. Production `index-suTRDNl2.js` is 421 KB /
  123 KB gz. Every `bundle.index.js` budget since B-1 has measured a bundle that production does not ship.
- Scenario where it hurts: first visit on a slow mobile link. About 60 KB gz more on the critical path than the bench
  shows, for anonymous users who never sign in.
- Proposed fix:
  - Bench: build once with dummy `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` and record a
    `bundle.index.js.prod.{raw,gzip}` id, so the budget tracks what ships.
  - App, a separate task: load supabase-js with a dynamic import. Load it at once when a `sb-*-auth-token` key exists
    in localStorage (returning signed-in users), otherwise on idle or when the sign-in UI is opened. This removes about
    60 KB gz from first paint.

**F-2 (low): index.js +2.0 KB gz locally / +2.25 KB gz on Vercel, against the spec's 1.5.**
- Where: `src/components/TabIntro.tsx:7-14` (intro copy), `src/components/Term.tsx`, `src/components/beginner.ts`,
  `src/lib/beginner.ts:60-83`.
- Accepted, with the written reason in §1. Apply R1 to R4 (about −0.2 KB gz on production) and record the Vercel delta
  in `_doc_b66`.
- Headroom left in the unchanged 65 KB gz budget: 2.57 KB. One or two more features of this size will fail it.

**F-3 (low): index.css is at 98.0% of its gzip budget (3.72 / 3.8) and 97.1% raw.**
- B-66 used 0.19 of the 0.27 KB gz headroom.
- Apply R2 (−0.15 raw / −0.04 gz).
- From now on, new styles go into the lazy chunk's CSS (as `glossary.css` does), unless they must apply on first
  paint.

**F-4 (info): every mounted `<Term>` subscribes to the open-term store even with beginner mode off.**
- Where: `src/components/Term.tsx:25-28` (`useBeginner()` + `current.use()` + an effect before the `if (!on)`
  return).
- Opening a popover notifies every mounted `<Term>`, and they all re-render, because the snapshot is the whole
  `{ open }` object.
- With fewer than 10 terms per view this costs nothing measurable: 3.9 ms from event to commit, 0 TBT. It grows
  linearly with the number of terms on screen. It would matter only if a long table (for example, the session report)
  started wrapping each row's label in `<Term>`. At that point, subscribe with a per-key boolean selector.
- No action now.

**F-5 (info, pre-existing): the two failed timings are not B-66.**
- `app.drill.satellite.next`: 1,002 ms against ≤ 500.
  - The satellite A/B (n = 4 runs per arm, 6 hands each) shows a bimodal tail in both arms. Most next-hands take 13 to
    53 ms, but one run per arm misses the pre-solve: main 2,102 ms, B-66 4,174 ms.
  - The cause is a random satellite spot whose ICM solve (first spot 2.7 to 8.0 s) takes longer than the 3 s reading
    time.
  - The worker chunk is byte-identical to main, so B-66 does not affect it.
  - The median-of-5 "worst of 6" fails when three runs hit the tail. It read 20 to 25 ms in FIX-2, 608 ms in B-81 and
    1,002 ms now.
  - Owner: the drill pre-solve, for example queueing two satellite solves ahead or a faster payoff model. I did not
    touch the drill budgets.
- `app.nashChart.onDemand.6max`: 12,007 ms against 12,000. chartWorker has the same hash as main. It is host noise, and
  B-81 read 15,070 ms.

**F-6 (info): Study tab first open is about +5 to +10 ms in both modes.** Below the 10% flag line and under the
150 ms budget (§2). No action.

## 5. Scale review

- **Users / data.** No table and no schema change. The account copy is ≤ 120 bytes in auth `user_metadata` (it
  travels in the JWT, so about +120 B per authenticated request). Writes are debounced 1 s and skipped when unchanged.
  This is negligible against free-tier limits.
- **Glossary.** 27 entries. `searchGlossary` is O(n) per keystroke on normalized strings: 0 TBT measured. The
  whole chunk is 4.4 KB gz. If the glossary grows past a few hundred entries, split the data from the dialog so the
  popover does not pay for the dialog.
- **Prefetch.** One idle prefetch (JS + CSS) per session, only while the mode is on. It is never on the first-paint
  path: first-load TBT is 0, and the prefetch only starts after the page is idle.
- **Popover.** One popover at a time, so there is no growth. Its 5 listeners exist only while it is open and are
  removed on close.

## 6. Optimizations done

None in `src/`; this was a review-only task. R1 and R2 were prototyped and measured in a scratch copy (numbers in §1),
for the fixer to apply.
