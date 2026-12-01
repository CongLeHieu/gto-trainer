# Solution library: sources policy

User goal: fill the solution library from reputable sources. Rule: **the library only contains data we compute ourselves or data that is factual / openly licensed.** Published solver outputs, charts, courses and commercial solution databases are copyrighted or under terms of service → used only as *validation references*, never copied in.

## Tier A — loaded into the library
| Source | What | How |
|---|---|---|
| Our own solvers (push/fold Nash, ICM, preflop CFR, postflop CFR+/DCFR in Rust/WASM) | All strategies, EVs, equities | "Solution factory": offline batch jobs (GitHub Actions, ~2,000 free min/month on a private repo; or the user's own PC) solve a grid of standard spots → quantized, compressed files → static CDN / Supabase Storage. Every file records solver version, settings, exploitability. |
| Mathematical facts | Hand-vs-hand equities, combinatorics, Nash push/fold equilibria | Computed by us (exact equity matrix already shipped). |
| Public tournament facts | Payout structures, blind/ante structures, field sizes from public results (e.g. WSOP results pages) | Numbers typed in as fixtures with a citation (facts, not creative content). |

## Tier B — validation only (never copied into the library)
- Published Nash push/fold charts, solver articles/blogs (incl. commercial platforms' public articles), poker books and training sites.
- Use: regression checks — "our 10bb SB shove ≈ 58% matches the commonly published HU Nash figure"; poker-critic cites them as references.

## Tier C — openly licensed datasets (testing, not strategy)
- PHH hand-history dataset (Univ. of Toronto; includes Pluribus' 10,000 published hands and public ACPC logs) — verify the Zenodo license field before use. Use: hand-history parser tests, bot benchmarking, analysis feature tests.

## Not allowed
- Scraping or exporting paid solution databases or apps (e.g. commercial GTO platforms, ICM tools) — violates their terms and copyright.
- Embedding AGPL solver code (b-inary postflop-solver, TexasSolver) in the app: AGPL would force publishing the whole app's source for network use, and TexasSolver requires a commercial license for services. They may be run locally *as an independent cross-check* of our own solver's numbers, nothing more.

## Quality gates for every library entry
exploitability ≤ target (e.g. 0.3% pot postflop, ≤ 0.05 bb preflop push/fold), solver version pinned, reproducible from settings, spot-checked against Tier B references by the poker-critic agent.
