# GTO Trainer — project notes for Claude

Poker study webapp. Vite + React + TS static site; all poker math runs client-side in a Web Worker. Supabase (Postgres + magic-link auth, RLS) is optional persistence.
**Goal (owner, 2026-12-25): learn poker as it is really played, on a GTO foundation. Playing and practising hands must match the real game.** Every agent measures its work against this goal: at each decision the app offers what a player has at a real table, or says beside the buttons what is missing and does not grade it. A limit written in `docs/` is still a gap for the player.
Product goal and phases: see `docs/ROADMAP.md`. Focus is TOURNAMENTS (MTT: antes, ICM, PKO, stack depths 10-60bb); cash-specific content is out of scope.

## Commands
- `npm test` — vitest (tests in `tests/`)
- `npx tsc -p .` — typecheck (app)
- `npm run typecheck:tests` — typecheck the tests (`tsconfig.tests.json`)
- `npm run build` — production build to `dist/`
- `npx vite preview --bypass-lock --port 4173` — serve the build (for browser checks with Playwright; `--bypass-lock`: Vite 8 otherwise allows one preview per checkout; `require('playwright')` works, no install needed)

## Layout
- `src/lib/cards.ts` card encoding (0..51, rank = c>>2, suit = c&3), seeded PRNG
- `src/lib/evaluator.ts` 5–7 card evaluator, score = category<<20 | kickers
- `src/lib/hands.ts` 169 hand classes on the 13x13 grid, range parser/serializer
- `src/lib/equity.ts` Monte Carlo equity (ranges, card removal)
- `src/lib/pushfold.ts` HU push/fold Nash via 169x169 equity matrix + fictitious play
- `src/lib/pushfoldMulti.ts` multiway push/fold Nash (2–9 seats, chipEV/ICM, FGS = ICM after 1–3 more hands; `fgsPool.ts` helper workers); `src/lib/icm.ts` ICM, exact for any field size (`icmField.ts` race integral)
- `src/lib/preflop.ts` tournament preflop CFR+ solver (chipEV, simplified tree — see `docs/PREFLOP.md`) on the generic tree of `preflopTree.ts`; called pots valued by `realization.ts` / `.json`, fitted to our postflop solves (`scripts/measure-realization.ts`, `scripts/fit-realization.ts`); shipped grid in `public/preflop/<gridId>/` (`preflopGrid.ts`)
- `crates/pairsum/` SIMD sums of the preflop solver (`preflopTree.ts`), inlined as `src/lib/pairSumWasm.ts` by `npm run build:wasm`; same bits as the plain sums
- `crates/postflop/` Rust postflop solver (flop + turn + river DCFR prototype) → `src/lib/postflop/solver.wasm` (`npm run build:wasm`, committed); wrapper/worker in `src/lib/postflop/`, preflop solution → postflop spot in `preflopSpot.ts`, lab page `/?lab=postflop` — see `docs/POSTFLOP.md`
- `src/lib/play/` bot game (T-11a, `docs/BOTS.md`): `playHand.ts` one hand vs the GTO bot or a bot with a weakness (`bots.ts`, T-11b: graded vs GTO and vs the best exploit), `hidden.ts` the unnamed opponent (T-11c), `miniTourney.ts` the heads-up knockout (T-11d, `PlayMini.tsx`, `qa/scripts/play-mini.cjs`), `flopSet.ts` solved flops shipped in `public/flops/<id>/` (`npm run build:flops`, about 8 h on 4 cores, resumes; rebuild when the preflop grid, `spots.ts`, the flaws in `bots.ts` or the postflop solver change); UI `PlayBot.tsx`, `PlayTable.tsx`, browser check `qa/scripts/play-bot.cjs`
- `src/lib/play/tableHand.ts` a hand of the tournament run with small raises and streets, any number of players (TRAINER.md §7.1): `betting.ts` rules, `tableNodes.ts` line → solution, `tableRules.ts` rule-of-thumb villains; UI `RunTable.tsx`, `runLive.ts`; `qa/scripts/table-sim.mts`
- `src/lib/play/flopLookup.ts` Tra cứu > Sau flop (`PostflopTab.tsx`, `postflopLookupRun.ts`): report by board type from `flop-report.json` (`scripts/flop-report.ts`, run after every new flop set); `src/lib/postflop/utility.ts` ICM after the flop (POSTFLOP.md)
- `src/lib/overcall.ts` value of a call behind a shove and a call; `overcallDrill.ts` the exercise "Gặp shove và call" (TRAINER.md §7.2, `qa/scripts/overcall.cjs`)
- Under about 6bb the one-caller push/fold solution is far too wide: `src/lib/shortRanges.ts` says where and cuts its ranges to real widths, `manyCallers.ts` settles the ranges with any number of callers and plays the node out (drill, Study, table, hand review), `callRules.ts` who calls behind a caller (TRAINER.md §7.3)
- `src/lib/unevenStacks.ts` preflop exercise "Stack lệch": a stack (and bounty) per seat (TRAINER.md §6.3, `qa/scripts/uneven.cjs`)
- `src/lib/handHistory.ts` PokerStars / GGPoker tournament hand-history parser (phase 7): hands, chip check, positions, hero preflop spots
- `src/lib/drill*.ts` tournament drills (push/fold spots scored by EV loss)
- `src/lib/worker.ts` / `compute.ts` worker + promise bridge
- `src/lib/db.ts`, `supabase/schema.sql` persistence
- `src/components/places.ts` where the player is: five sections (Hôm nay, Luyện tập, Chơi, Tra cứu, Soi hand) and their views; open a view with `go('<place>')`. The place lives in the history entry, never in the URL. A panel over the whole view calls `useBackCloses(close)` so Back closes it. `MainNav.tsx` is a bottom bar up to 900px: what sticks to the bottom uses `var(--bar, 0px)`, scroll checks use `visibleBottom()`
- `src/components/*` UI views (UI text is Vietnamese); every 13x13 grid goes through `HandGrid.tsx`, tokens and components in `docs/DESIGN-TOKENS.md`

## Conventions
- Keep poker math pure and testable in `src/lib`; UI in `src/components`.
- Any bug fix in `src/lib` gets a regression test in `tests/`.
- Practice bots (phase 5, GTO and exploitable bots shipped, `docs/BOTS.md`) play from our solver only: no Claude API or other LLM to play or grade. Exploitable bots are deliberate skews of the solver strategy, graded vs GTO and vs the best exploit.
- Never decide for the player: no automatic check, fold, call or all-in while he has a real choice (exception: a shortcut he switched on himself). A choice our solution cannot score is offered anyway and marked as not graded.
- Don't claim solver output is exact GTO: the models are simplified (push/fold with one caller, chipEV preflop, estimated value of called pots) — label approximations honestly.

## Agents
- QA: `tester`, `realism-checker` (options and rules at every decision against a real table; required whenever the diff touches a screen where hands are dealt, played, graded or described), `poker-critic`, `reviewer`, `performance-engineer` (benchmarks/budgets in `bench/`, scale review), `fixer` — run a round with `/qa-round`. `ux-critic` joins the round whenever the diff touches the UI; `poker-critic` is required whenever it touches poker logic or content; a skipped agent needs a written reason in the round's `skills.md`.
- Improvement loop: `player` (plays the app hand by hand like a person, reading the screen: `qa/scripts/table.cjs`; the owner must not be the one who finds a gap), `ux-critic`, `product-manager` (owns `docs/BACKLOG.md`), `developer` — run a full cycle with `/improve-loop` (dogfood → plan → build → QA → ship). The dogfood step (`player` + `ux-critic` on production) runs in every cycle, including the weekly scheduled run, even when the cycle builds only one small item.
- Progress: `progress-reporter` (read-only status report) — run with `/status`.
Reports go to `qa/reports/<round>/` so findings can be handed to the fixer.

## Working directories (parallel agents)
- Never switch branches in the primary checkout while agents are running. Each feature branch gets its own git worktree: `git worktree add ../wt-<branch> -b <branch> origin/main` (or `git worktree add ../wt-<branch> <branch>` if it exists). Pass that absolute path to every agent working on the branch.
- Only ONE writing agent (developer or fixer) at a time per worktree; read-only agents (tester, reviewer, poker-critic, realism-checker, performance-engineer, player, ux-critic) may run in parallel but must not switch branches, must use distinct preview ports (tester 4173, perf 4176, player 4174, ux 4175, realism 4177) and may only write under `qa/` and `bench/`.
- The orchestrator commits and pushes from the worktree; remove it with `git worktree remove` after the PR merges.

## Required checks on every change
Before opening the PR, run `/code-review --fix`, `/simplify`, `/security-review` once on the branch diff. Skip these three when the diff only touches documentation (`docs/`, `qa/reports/`, `*.md`), or when `/qa-round` already ran them on this branch; code changed after that round gets them on the new diff only. For every change, `npx tsc -p .`, `npm run typecheck:tests`, `npm test`, `npm run build` must pass. CI (`build` job, required by the ruleset) also runs typecheck, tests, build and the browser smoke test `qa/scripts/smoke.cjs` — keep smoke expectations in sync with intended UI changes. Other workflows: post-deploy smoke (deployment_status — Vercel `createDeployments` is enabled), CodeQL, Dependabot (npm majors ignored; upgrade majors in a dedicated task), nightly encrypted DB backup, @claude. Vercel Web Analytics + Speed Insights are mounted only on Vercel production builds (`PROD && VITE_VERCEL_ENV`), with URL hash/query stripped (auth tokens).

## Deployment
- Production URL: https://gto-trainer-hazel.vercel.app (Vercel team `lehieu2`, project `gto-trainer`, auto-deployed from GitHub `main`; Supabase integration installed on the Vercel team), production = `main`. DB/auth: Supabase project "CongLeHieu's Project" (ref `rohthrfpeualwcmgdkwx`).
- API tokens for api.vercel.com and api.supabase.com are injected by the session's network proxy (never put them in files; CLIs that require a token can be given the placeholder `proxy-injected`).

## Release procedure (when the user asks for an update)
1. Work on a branch (`feat/...`, `fix/...`, `docs/...`), never directly on `main`: the GitHub ruleset `protect-main` rejects direct pushes, force pushes and deletion, and requires a PR whose `build` check is green (no bypass). Even docs-only changes go through a PR. Pushing the branch runs GitHub Actions CI and a protected Vercel preview.
2. Required checks (above) + `/qa-round` for non-trivial changes.
3. Open a PR into `main` (`gh api repos/CongLeHieu/gto-trainer/pulls -f title=... -f head=<branch> -f base=main -f body=...`). Vercel comments the preview link on the PR.
4. Merge when CI on the PR head is green (`gh api repos/CongLeHieu/gto-trainer/commits/<sha>/check-runs`; the ruleset enforces it): `gh api -X PUT repos/CongLeHieu/gto-trainer/pulls/<n>/merge -f merge_method=merge`. Head branches are deleted automatically.
   The production deploy is automatic: Vercel builds `main`, and its build runs `scripts/migrate.mjs`, which applies `supabase/schema.sql` to the production DB before building (a failing migration fails the deploy, so the site never ships ahead of its schema). Schema must therefore stay idempotent, and every table/view needs explicit GRANTs to `authenticated` (Supabase does not auto-grant). Verify grants/RLS with a rolled-back transaction that impersonates two users. Docs/QA-only commits skip the Vercel build (`ignoreCommand` in vercel.json).
   Wait for the production deployment to be READY (Vercel API `GET /v6/deployments?projectId=prj_xCZrWC23YHSaLqIKDD6fnQirFMPe&target=production&limit=1`, teamId `team_6N1HFUy2dkaSAzydbKQ3qtz4`). Fallback only if the Git deployment fails to start: `npx -y vercel@latest deploy --prod --yes --scope lehieu2 --token proxyinjected` (placeholder must not contain '-').
5. Verify production in a headless browser (all tabs load, no console errors); if broken, revert the merge commit on a `fix/...` branch and merge it through a PR (`main` rejects direct pushes).
