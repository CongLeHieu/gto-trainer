# B-1 performance report (performance-engineer)

Branch `feat/B-1-tournament-settings` at a4832f4. Container: 4 vCPU Xeon 2.1 GHz, 16 GB, Node 22, headless Chromium (Playwright), `vite preview` on port 4176.
This is the first run, so there is no earlier `bench-results.json` to compare against. For the bundle, the baseline is a build of `main` (made from `git archive main` in a scratch dir).

## Benchmark suite (new)

| file | what it does |
|---|---|
| `bench/harness.ts` | Records results and takes the median time. Memory = heapUsed + arrayBuffers, with `--expose-gc`. |
| `bench/core.bench.ts` | Evaluator, equity (2-way and 6-way), push/fold matrix load, memory and solve at 5/10/20/40bb, payout generation for N = 10…100,000, and B-1 settings validate/serialize/deserialize/keystroke/paste-parse. All seeds are fixed. |
| `bench/app.bench.mjs` | Bundle size per chunk (raw + gzip). Playwright on :4176: first-load TTI and TBT, per-tab click→content time and TBT (long tasks), worker start-up, cold push/fold solve from the UI, drawer open time, typing a 100k field, localStorage size, and reload with the 100k settings saved. |
| `bench/check.mjs` | Compares results with `bench/budgets.json` and with the newest other `qa/reports/*/bench-results.json`. Flags a REGRESSION when a value is >10% worse. Exits 1 if a budget fails. |
| `bench/budgets.json` | Budgets for every benchmark above, plus `pending` placeholders for ICM (N=3/6/9, FT with a 20k payout table, large-field approximation), multiway shove/call and postflop. |

Run it with `npm run bench -- <round>`. That runs the core benchmarks, then a build into `bench/results/dist` (the shared `dist/` that other agents serve is never touched), then the app benchmarks, then the check. The results are saved to `qa/reports/<round>/bench-results.json`. `bench/results/` is gitignored.
Noise: about ±15% run to run on this container, more when other QA agents are running at the same time. Time budgets therefore have about 1.5x headroom.

## Benchmark table

| benchmark | value | budget | previous | delta | status |
|---|---|---|---|---|---|
| evaluator.7card | 7,003,732 hands/s | ≥ 4,500,000 | — | — | ok |
| equity.2way.hand-vs-range | 1,467,607 samples/s | ≥ 1,000,000 | — | — | ok |
| equity.6way.ranges | 242,645 samples/s | ≥ 180,000 | — | — | ok |
| pushfold.matrix.load | 4.72 ms | ≤ 12 | — | — | ok |
| pushfold.matrix.retained | ~0.1–0.2 MB (theory 0.22) | ≤ 0.5 | — | — | ok |
| pushfold.solve.5bb | 909 ms | ≤ 1,400 | — | — | ok |
| pushfold.solve.10bb | 846 ms | ≤ 1,400 | — | — | ok |
| pushfold.solve.20bb | 793 ms | ≤ 1,400 | — | — | ok |
| pushfold.solve.40bb | 741 ms | ≤ 1,400 | — | — | ok |
| payouts.generate.top20.N10 / N100 / N1000 | 0.002 / 0.004 / 0.031 ms | ≤ 0.05 / 0.05 / 0.2 | — | — | ok |
| payouts.generate.top20.N10000 (2,000 places) | 0.26 ms | ≤ 1 | — | — | ok |
| payouts.generate.top20.N100000 (20,000 places) | 1.8–3.7 ms | ≤ 5 | — | — | ok |
| settings.json.size.N10000 | 44.4 KB | ≤ 50 | — | — | ok |
| settings.json.size.N100000 | 464 KB | ≤ 500 | — | — | ok |
| settings.validate N10k / N100k | 0.09 / 0.77 ms | ≤ 0.5 / 2 | — | — | ok |
| settings.serialize N10k / N100k | 0.29 / 3.03 ms | ≤ 1 / 6 | — | — | ok |
| settings.deserialize N10k / N100k (startup readLocal) | 0.22 / 2.58 ms | ≤ 1 / 6 | — | — | ok |
| settings.keystroke N10k / N100k (withFieldSize + validate) | 0.20 / 2.93 ms | ≤ 1 / 6 | — | — | ok |
| payouts.parsePaste.10k-lines (128 KB) | 3.62 ms | ≤ 8 | — | — | ok |
| bundle.index.js raw / gzip | 172 / 56.4 KB | ≤ 200 / 65 | main: 156.6 / 51.4 KB | **+9.3% / +9.8%** | ok (just under the 10% flag) |
| bundle.index.css raw / gzip | 3.60 / 1.38 KB | ≤ 6 / 2 | main: 2.90 KB raw | +24% (+0.7 KB) | ok |
| bundle.worker.js raw / gzip | 4.89 / 2.39 KB | ≤ 8 / 4 | main: 4.89 KB | 0 | ok |
| bundle.equity-matrix.js raw / gzip (lazy) | 83.3 / 37.2 KB | ≤ 90 / 40 | main: 83.3 KB | 0 | ok |
| app.firstLoad.tti (nav → header rendered) | 105 ms | ≤ 300 | — | — | ok |
| app.firstLoad.tbt | 0 ms | ≤ 50 | — | — | ok |
| app.tab.Trainer tti / tbt | 62.6 / 0 ms | ≤ 150 / 50 | — | — | ok |
| app.tab.Ranges tti / tbt | 44.5 / 0 ms | ≤ 150 / 50 | — | — | ok |
| app.tab.Equity tti / tbt | 31.6 / 0 ms | ≤ 150 / 50 | — | — | ok |
| app.tab.PushFoldSolver tti / tbt | 27.0 / 0 ms | ≤ 150 / 50 | — | — | ok |
| app.worker.startup (new Worker → first reply) | 11.2 ms | ≤ 50 | — | — | ok |
| app.pushfold.coldSolve (10bb, incl. matrix chunk) | 846 ms | ≤ 1,500 | — | — | ok |
| app.settings.drawerOpen | 45.8 ms | ≤ 150 | — | — | ok |
| app.settings.type100k.tbt (6 keystrokes, top20) | 0 ms | ≤ 50 | — | — | ok |
| app.settings.storage100k (localStorage) | 464 KB | ≤ 500 | — | — | ok |
| app.firstLoad.tti.saved100k | 83.3 ms | ≤ 300 | — | — | ok |

Result: 0 budget failures. One earlier run had `equity.6way` at 151k/s, which fails the budget. That was concurrent load from other agents. It came back as 242–260k/s on 5 re-runs, so the benchmark now uses the median of 9 runs.
The tab TTI figures include about 20–30 ms of Playwright round-trip time.

## Scale review of the B-1 diff

Growth by input size:
- Payout generation, validation and serialization are all O(P), where P = paid places = round(fieldSize × itm).
- P is at most 20,000, reached at `MAX_FIELD_SIZE = 100000` with top20. A pasted custom table can be up to fieldSize entries, i.e. 100,000.
- The settings sync costs one row per user (PK lookup on `user_id`, RLS written as `(select auth.uid())`), so it needs no index or pagination work.
- Nothing in B-1 is super-linear. The issues are payload size and per-keystroke work at the extremes, plus how the payout array will feed into future ICM work.

### F-1 — Medium — Settings payload grows linearly with paid places; DB, egress and localStorage blow up at large fields
- Where: `src/lib/tournament.ts:42` (`payouts: number[]` is stored), `:113-128`, `:319-321`; `src/components/TournamentSettings.tsx:22,60,74`; `supabase/schema.sql:82` (2,000,000-octet check).
- Complexity: the stored JSON is O(P), about 23 bytes per place.
  - Typical case (GG default, 1,000 entries, 150 places): 3.4 KB.
  - 10k entries with top20: 44 KB.
  - 100k entries with top20: **464 KB**.
  - Custom table at 50k places: 1.18 MB. At 100k places: **2.24 MB**, which is over the DB check, so the Supabase upsert is rejected. Only the local copy is saved, and the error text is shown.
- Where it breaks:
  - Free-tier DB of 500 MB ÷ 464 KB ≈ **1,100 users** if users pick big fields (versus about 150k users at 3.4 KB).
  - Every Save and every sign-in load moves the whole row: about 0.5 MB of egress and WAL each time.
  - localStorage holds the same payload.
- Proposed fix: don't store generated tables.
  - Persist `{payoutPreset, fieldSize, seats}` and regenerate on load. That costs 0.26 ms at 10k and ≤ 4 ms at 100k, already measured. Only `custom` needs `payouts`.
  - For custom tables, cap the length (e.g. ≤ 10,000 places, which covers real MTT tables) and round shares to about 8 significant digits.
  - Check the serialized size before the upsert and show a clear Vietnamese message, rather than relying on the Postgres error.
  - Optionally lower the DB cap to about 300 KB once custom tables are capped.

### F-2 — Low/Medium — Custom-payout textarea re-parses the whole text on every keystroke
- Where: `src/components/TournamentSettings.tsx:130-139` (`applyPaste` in `onChange`), `:251`.
- Complexity: O(text length) per keystroke, plus re-render of a controlled textarea holding the full text.
  - 10k lines (128 KB): 3.6 ms.
  - 100k lines (1.2 MB): **57 ms per keystroke**, which is a long task on every key.
  - `"1,"×100k`: 56 ms.
- Where it breaks: a user pastes a very large table and then edits it.
- Proposed fix: parse on `paste`/`blur`, or debounce by about 150 ms. Cap input length (e.g. 200 KB) together with the place cap from F-1.

### F-3 — Low — The drawer is in the main bundle although most sessions never open it
- Where: `src/App.tsx` (static import of `TournamentSettings`); `src/components/TournamentSettings.tsx:108-296`.
- Size: main chunk +15.0 KB raw / **+5.1 KB gzip (+9.8%)** versus `main`. That is just under the 10% regression flag in one change. Later phases (ICM, drills) will keep adding to it.
- Proposed fix: `React.lazy` the `SettingsDrawer`, so the drawer UI, labels, `parsePayoutTable` and `validateSettings` move to their own chunk. `summarize`, `deserializeSettings` and `defaultSettings` stay in main for the header and startup.

### F-4 — Low — Provider value is not memoized
- Where: `src/components/TournamentSettings.tsx:81` (`value={{ settings, save }}`).
- Complexity: every re-render of the App (tab switch, auth event) creates a new context value. That re-renders every consumer: O(consumers × their render cost) per tab switch.
- Today the only consumer is the header button, so the cost is nil. It becomes a problem once ICM, solver and drill tabs call `useTournamentSettings`.
- Proposed fix: `useMemo(() => ({ settings, save }), [settings])`. Consumers should derive heavy data (payout slices, ICM inputs) with `useMemo` keyed on `settings`.

### F-5 — Medium (forward-looking, ICM phase) — A 20,000-entry payout array will feed ICM
- Where: `src/lib/tournament.ts:42`, `:113`. The settings say "every tool (ICM, solver…) uses this".
- Risk:
  - ICM must never permute finishing orders: 9! = 362,880 orders per evaluation at a final table, and impossible for larger fields.
  - Malmuth–Harville with memoised subsets is O(n·2^n) over the **players left at the table**. It should use only `payouts.slice(0, n)` plus the cash already locked in.
  - Bubble/ITM stages with a large field (players left ≫ 9) need an approximation: Monte Carlo finish-order sampling, or a top-k payout approximation that buckets places beyond k. Running exact ICM over 20k payout places is not an option.
- Proposed fix: implement it that way and fill in the `pending` ICM budgets already in `bench/budgets.json`:
  - N=3 ≤ 0.05 ms
  - N=6 ≤ 1 ms
  - N=9 ≤ 20 ms
  - FT with a 20k payout table ≤ 25 ms
  - large-field approximation ≤ 100 ms

### F-6 — Medium (existing code, made more pressing by B-1 antes) — Push/fold solve takes 0.75–0.95 s per spot and is cached for the session only
- Where: `src/lib/pushfold.ts:143-173` (fixed 5,000 fictitious-play iterations, O(iter·169²) ≈ 2.9·10⁸ multiply-adds); `src/lib/worker.ts:20` (in-memory `solved` map only).
- Where it breaks:
  - Every new session pays about 850 ms per stack (`app.pushfold.coldSolve`).
  - When B-1's ante type/amount (and later ICM) reach the solver, the spot space is stack × ante × payout context, so the session cache rarely hits.
  - Multiway shove/call will multiply the cost per seat.
- Proposed fix (src not changed this round):
  - (a) Stop on an exploitability target. Both best-response values are already computed every iteration, so the exploitability gap is free to compute.
  - (b) Precompute the grid offline (1–20bb step 0.5 = 39 spots × 338 values ≈ 13 KB per ante option) as a lazy static JSON chunk, and use the solver only for off-grid spots.
  - (c) Precompute per-row non-zero weight lists to skip the `if (!wt)` branches in the inner loops.
  - The output must be verified unchanged on the fixed matrix (max |Δ freq| ≤ 0.01).

### F-7 — Info — Checked and fine
- `validateSettings` runs on every drawer render in O(P): 0.77 ms at 20k places. Typing "100000" with top20 measured 0 ms TBT.
- `readLocal` costs 2.6 ms at startup with a 464 KB entry, and the reload TTI was not affected (83 ms).
- The paste parser regexes are linear on adversarial inputs (commas, whitespace runs, long digit strings ≤ 1 ms per 200 KB). No ReDoS.
- The worker `solved` cache is bounded (slider 1–20 step 0.5, so ≤ 39 keys).
- `tournament_settings` is one row per user, with the PK index and RLS in initplan form. No unbounded growth.

## Optimizations done
None. The task said not to change `src/` this round, so all fixes above are proposals. Bench-only change: the 6-way and 2-way equity benchmarks use 9 runs (median) to cut noise.

## Process notes for the caller
- Other agents' commits `db7b115`/`47f3f1e`/`a4832f4` swept my in-progress files into git, including `bench/results/core.json` and `bench/results/app.json`. Those were committed before `bench/.gitignore` (`results/`) existed, so they are still tracked and show as modified. Suggest `git rm --cached bench/results/*.json` when you next commit. I did not commit anything.
- `npm run bench` builds into `bench/results/dist`, never the shared `dist/`, so it doesn't swap assets under the tester's `vite preview` on :4173.
