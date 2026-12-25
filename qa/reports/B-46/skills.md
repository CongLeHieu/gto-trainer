# QA round B-46: skills and agents

- Agents: `poker-critic` (`poker.md`), `reviewer` (`review.md`).
- Skipped agents, to stay inside the usage limit: `tester` (the orchestrator ran typecheck, the full test suite, build, smoke, `b46.cjs` and applied the schema twice over the
  old one on a scratch Postgres); `ux-critic` (four more options in an existing radio group, no new component; the orchestrator read desktop and phone screenshots, no
  overflow at 375 px); `performance-engineer` (the grid serves the standard spots; an SB limp solve off the grid was timed with `b46-limp-probe.mts`); `fixer` (the
  orchestrator applied the fixes).
- `/code-review low --fix`: no findings. `/simplify` (four agents): a two-table kernel for the limp masses (no NaN scratch, no empty table in the shared `sums3`), one
  `isoSize`, hand classes by field, one SB note. Skipped: one descriptor table for node kinds and a data-driven game tree (wide refactors, wider than this diff),
  fused passes (a limp solve takes 0.4–0.9 s and the grid serves the standard spots).
- `/security-review`: done by the orchestrator without sub-agents; no findings (stored records validated for the new nodes, one constraint replaced, RLS and grants
  unchanged, no HTML injection, endpoint or secret).
- Fixed: P-1 and P-2 (notes in Study and drill; artefacts and ties are not dealt), P-3 (docs), P-4 (note), P-5 (2.5–4bb, a third of the stack), P-6 (wording), P-7,
  R-2 (Study link and spot key of old records), R-4 (space), R-6 (wording).
- Left: R-3 (limper's second decision in hand histories, BACKLOG B-46b); R-5 (a stored custom drill config keeps its kinds: they are the player's choice, the levels have
  the new ones).
- **Revert warning (R-1):** once a `vsLimp` row is stored, the old `schema.sql` cannot be applied again. A revert must keep the new `supabase/schema.sql`.
