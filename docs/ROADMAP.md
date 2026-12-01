# Roadmap

Goal: a GTO study app with four pillars — **Study**, **Practice vs bot**, **Post-practice analysis**, **Hand analysis** — running on free hosting (static site + Supabase). Own design and naming; functionality inspired by commercial GTO study tools, nothing copied.

Default game format: **6-max cash, 100bb, NL Hold'em** (MTT/HU later).

## Key technical decision: where solutions come from

Free hosting = no solver servers. So:
1. **Preflop**: precomputed range tables (JSON) for every node of a fixed preflop tree (RFI, vs open: 3bet/call/fold, vs 3bet: 4bet/call/fold, BB defense). Generated offline, shipped as static files.
2. **Postflop**: our own **CFR+ solver written in Rust → WebAssembly**, run in a Web Worker, with a small abstract tree (1–2 bet sizes per street, e.g. 33%/75% pot + all-in). Heads-up single-raised and 3-bet pots. Target: flop solve in seconds–a minute on a laptop; turn/river near-instant.
3. **Solution cache**: solved spots (keyed by preflop node + board + tree config) stored in Supabase Storage/Postgres so each spot is solved once and reused by everyone ("community cache"), staying inside the free tier by storing compressed, rounded strategies.

## Phases

### Phase 1 — Foundations (done / in QA)
Evaluator, equity, range editor, RFI trainer, push/fold Nash solver, Supabase auth + persistence, QA agents.

### Phase 2 — Full preflop + Study (preflop)
- Preflop tree model (positions, sizes, node ids) + range tables for all nodes (approximate, clearly labelled, replaceable).
- **Study browser**: pick a node → 13×13 grid with action mix (raise/call/fold colors), per-hand details, combo counts, range % per action.
- Preflop drills for every node, scored by frequency + EV loss.

### Phase 3 — Postflop solver (Rust/WASM)
- `solver/` crate: game tree builder, CFR+ (discounted), isomorphism/suit reduction, exploitability.
- Correctness tests vs known toy games (Kuhn, Leduc) and river spots with known solutions.
- **Study (postflop)**: choose preflop node + board → solve/load → strategy grid per action, EV, equity, filters by hand category (sets, draws…), board texture summary.

### Phase 4 — Practice vs bot
- Table UI: play full hands vs bot(s) heads-up from a chosen spot or full 6-max.
- Bot = samples from the solved strategy (preflop tables + postflop solves/cache). Difficulty modes: GTO, exploitable profiles.
- Each decision records: spot id, hand, action, solver frequencies, EV of each action.

### Phase 5 — Post-practice analysis
- Session report: total EV loss (bb/100), mistakes ranked by EV loss, accuracy by street/position/spot type.
- Replay any hand street by street with solver strategy shown next to the user's action.
- Leak finder from history stored in Supabase (heat-grid by spot/hand class).

### Phase 6 — Hand analysis (import)
- Hand history parser (PokerStars/GG text format first) → upload → each hero decision compared to nearest solved spot (solve on demand if missing) → EV loss and suggested action.
- Batch upload, filters, tagging.

## Process per phase
Implement → `/qa-round` (tester, poker-critic, reviewer, fixer) → `/code-review --fix`, `/simplify`, `/security-review` → merge → deploy.
