# Roadmap

Goal: a **tournament-first (MTT)** GTO study app with four pillars — **Study**, **Practice vs bot**, **Post-practice analysis**, **Hand analysis** — personalized to the player's own tournaments and leaks, on free hosting (static site + Supabase). Own design and naming; functionality inspired by commercial GTO study tools, nothing copied.

Cash-game specific content is out of scope. Shared fundamentals (ranges, equity, evaluator, solvers, board texture, blockers) stay and are reused.

"Personalized" means: strategies adapted to *your* tournament settings (field size, payouts, ante structure, bounties, stack depth, stage) and drills targeted at *your* measured leaks. We do not claim to reproduce any specific pro's strategy — we compute equilibrium (GTO/ICM-aware) strategies, which is what top MTT players study.

## Tournament settings (all common formats are selectable; nothing is hard-wired)

| Setting | Options |
|---|---|
| Table size | 9-max, 8-max (default), 7-max, 6-max, heads-up |
| Event type | Freezeout, Rebuy/Re-entry, **PKO** (progressive KO), Mystery Bounty, standard KO, **Satellite** (flat payouts, extreme ICM), Spin & Go / 3-max jackpot SNG, single-table SNG, Final-table-only |
| Speed | Regular, Turbo, Hyper (changes typical stack depth distribution) |
| Antes | **BB ante** (1bb, default), classic per-player ante (10–12.5%), no ante |
| Field size | 9 / 18 / 45 / 100 / 500 / 1,000 / 5,000 / 10,000+ or custom |
| Payouts | presets (top 10% / 12.5% / 15% / 20%, winner-heavy vs flat, satellite seats) or paste a custom payout table |
| Stage | early, mid, near bubble, bubble, ITM, final-table bubble, final table (chip counts per seat) |
| Site presets | GGPoker, PokerStars, WPT Global / ACR, live (WSOP-style) — preset bundles of the settings above, all editable |
| Open sizes | 2bb / 2.2bb / 2.5bb, SB limp-or-raise, BB ante-adjusted |

## Tournament model

- Format defaults: NLHE MTT, 8-max, **BB ante (1bb)**, opens 2–2.3bb. Every default is a setting above.
- Stack depths studied: 10, 15, 20, 25, 30, 40, 50, 60+ bb.
- Payout-aware EV:
  - **chipEV** (early stage / reference),
  - **ICM** (Malmuth–Harville; FGS later) for bubble, ITM, final table,
  - **bubble factor / risk premium** shown per spot,
  - **PKO**: bounty value added to EV (bounty-to-chip conversion).
- Stage presets: early, mid, near bubble, bubble, ITM, final table (with editable payout tables).

## Where solutions come from (free hosting = no solver servers)

1. **Short stacks (≤ ~20bb) — solved exactly in the browser**: all-in / fold / min-raise trees using the exact 169×169 equity table (static JSON). Multiway preflop push/fold for 8-max with antes, under chipEV or ICM. Fast enough to compute on demand → fully personalized to any stack/payout setting.
2. **Mid/deep preflop (25–60bb+)**: own preflop solver (CFR+) with postflop modelled by equity-realization factors at first; later replaced by real postflop sub-solves. Results for standard settings precomputed and cached; custom settings computed on demand.
3. **Postflop**: own **CFR+ solver in Rust → WebAssembly** (Web Worker), small bet-size trees (e.g. 33%/75%/all-in), stack-to-pot ratios typical of MTTs (low SPR = fast solves), with **ICM-adjusted terminal payoffs** (chip outcomes mapped through ICM).
4. **Shared cache** in Supabase: solved spots keyed by (settings, node, board), compressed, so each spot is solved once for everyone.

## Phases

### Phase 1 — Foundations (in QA)
Evaluator, equity, range editor, trainer, HU push/fold Nash, Supabase auth + persistence, QA agents.

### Phase 2 — Short-stack MTT core (≤ 20bb)
- Exact 169×169 equity table shipped as static data.
- **ICM engine** (Malmuth–Harville, payouts editor, stacks per seat), bubble factors.
- **8-max push/fold + call-off solver with antes**, chipEV and ICM modes, PKO bounties.
- Study: per-position shove / call ranges by stack depth; "Nash chart" view (max stack to shove/call per hand).
- Drills: shove/fold, call/fold vs shove, under chosen stage/payouts; scored by EV loss in bb and in $/ICM%.

### Phase 3 — Tournament preflop at all depths
- Preflop tree for MTT (open sizes, 3bet/shove, 4bet/jam, BB defense, SB complete) at 15–60bb.
- Study browser for every node, action-mix grid, EV per hand, comparisons chipEV vs ICM.
- Drills for every node.

### Phase 4 — Postflop solver (Rust/WASM) + postflop study
- CFR+ with suit isomorphism, exploitability metric, ICM terminal payoffs.
- Validated on Kuhn/Leduc and known river spots.
- Study: pick preflop node + board → strategy per action, EV, equity, hand-category filters, board texture reports.

### Phase 5 — Practice vs bot (tournament simulator)
- Play from chosen spots (bubble, FT, PKO…) or run a mini-tournament vs bots with increasing blinds.
- Bot samples solver strategies; each hero decision logs spot, hand, action, frequencies, EV/ICM-EV of every action.

### Phase 6 — Post-practice analysis + personalization
- Session report: EV loss (bb and ICM $), mistakes ranked, accuracy by stage / stack depth / position / spot type.
- Hand replay with solver strategy next to each decision.
- **Leak profile** stored in Supabase → personalized drill queue that targets weakest spots (spaced repetition).

### Phase 7 — Hand history analysis
- Parsers for PokerStars / GGPoker tournament hand histories (stacks, antes, bounties, payouts when available).
- Each hero decision compared to the nearest solved spot (solve on demand) with chipEV and ICM, EV loss, suggested action; batch upload, filters, tags; feeds the leak profile.

## Process per phase
Implement → `/qa-round` (tester, poker-critic, reviewer, fixer) → `/code-review --fix`, `/simplify`, `/security-review` → merge → deploy.
