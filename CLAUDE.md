# GTO Trainer — project notes for Claude

Poker study webapp. Vite + React + TS static site; all poker math runs client-side in a Web Worker. Supabase (Postgres + magic-link auth, RLS) is optional persistence.
Product goal and phases: see `docs/ROADMAP.md`. Focus is TOURNAMENTS (MTT: antes, ICM, PKO, stack depths 10-60bb); cash-specific content is out of scope.

## Commands
- `npm test` — vitest (tests in `tests/`)
- `npx tsc -p .` — typecheck
- `npm run build` — production build to `dist/`
- `npx vite preview --port 4173` — serve the build (for browser checks with Playwright; `require('playwright')` works, no install needed)

## Layout
- `src/lib/cards.ts` card encoding (0..51, rank = c>>2, suit = c&3), seeded PRNG
- `src/lib/evaluator.ts` 5–7 card evaluator, score = category<<20 | kickers
- `src/lib/hands.ts` 169 hand classes on the 13x13 grid, range parser/serializer
- `src/lib/equity.ts` Monte Carlo equity (ranges, card removal)
- `src/lib/pushfold.ts` HU push/fold Nash via 169x169 equity matrix + fictitious play
- `src/lib/presets.ts` approximate 6-max 100bb RFI ranges (NOT exact solver output)
- `src/lib/worker.ts` / `compute.ts` worker + promise bridge
- `src/lib/db.ts`, `supabase/schema.sql` persistence
- `src/components/*` UI tabs (UI text is Vietnamese)

## Conventions
- Keep poker math pure and testable in `src/lib`; UI in `src/components`.
- Any bug fix in `src/lib` gets a regression test in `tests/`.
- Don't claim preset ranges are exact GTO; label approximations honestly.

## QA agents
`.claude/agents/`: `tester`, `poker-critic`, `reviewer`, `fixer`. Run a full round with `/qa-round`.
Reports go to `qa/reports/<round>/` so findings can be handed to the fixer.

## Required checks on every change
Before committing a change, run on the diff: `/code-review --fix`, `/simplify`, `/security-review`; then `npx tsc -p .`, `npm test`, `npm run build` must pass.
