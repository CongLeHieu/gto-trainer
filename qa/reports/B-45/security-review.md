# Security review — B-45 preflop drill

No HIGH or MEDIUM findings.

Scope: src/lib/drillPreflop.ts, src/components/PreflopDrill.tsx, src/components/TrainerTab.tsx, styles, tests, smoke, docs.
- Client-only: no Supabase / DB access, no new network endpoints (the existing worker `preflop` request).
- localStorage input (`gto.pfDrillConfig`, `gto.trainerView`): parsed in try/catch, validated against allowlists
  (`parsePfdConfig` keeps only known kinds / grid stacks / model; the view is compared to a literal).
- Rendering: React text nodes only (no dangerouslySetInnerHTML / innerHTML / eval).
