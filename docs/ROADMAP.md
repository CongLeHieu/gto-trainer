# Roadmap

Goal: functional parity with the leading commercial GTO study platform, tournament-first (see docs/PARITY.md) — a **tournament-first (MTT)** GTO study app with four pillars — **Study**, **Practice vs bot**, **Post-practice analysis**, **Hand analysis** — personalized to the player's own tournaments and leaks, on free hosting (static site + Supabase). Own design and naming; functionality inspired by commercial GTO study tools, nothing copied.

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

- Format defaults: **GGPoker table, 8-max, BB ante (1bb), freezeout** (UX-3b, 2026-12-26; PKO before, still the event of the GGPoker site preset), opens 2–2.3bb. Every default is a setting above.
- Deferred (decided): Mystery Bounty and Spin & Go / jackpot SNG — not in Phase 2; revisit after Phase 3.
- Stack depths studied: 10, 15, 20, 25, 30, 40, 50, 60+ bb.
- Payout-aware EV:
  - **chipEV** (early stage / reference),
  - **ICM** (Malmuth–Harville, optional FGS) for bubble, ITM, final table,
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

### Phase 2 — Short-stack MTT core (≤ 20bb) (core built, 2026-12-25; only small polish items are left in docs/BACKLOG.md)
- Exact 169×169 equity table shipped as static data.
- **ICM engine** (Malmuth–Harville, payouts editor, stacks per seat), exact for any field size, optional FGS (1–3 more hands), bubble factors.
- **8-max push/fold + call-off solver with antes**, chipEV and ICM modes, PKO bounties.
- Study: per-position shove / call ranges by stack depth; "Nash chart" view (max stack to shove/call per hand).
- Drills: shove/fold, call/fold vs shove, under chosen stage/payouts; scored by EV loss in bb and in $/ICM%.

### Phase 3 — Tournament preflop at all depths
- Preflop tree for MTT (open sizes, 3bet/shove, 4bet/jam, BB defense, SB complete) at 15–60bb.
- Study browser for every node, action-mix grid, EV per hand, comparisons chipEV vs ICM.
- Drills for every node.
- SB limp-or-raise (B-46) and cold calls / squeezes / measured called pots (B-47, B-49) shipped; left: per-seat stacks and PKO (B-48).

### Phase 4 — Postflop solver (Rust/WASM) + postflop study
Status: P4-0 prototype (heads-up river DCFR in Rust/WASM, lab page `/?lab=postflop`) P4-1 (turn + river with a chance node per river card) and P4-2 (flop + turn + river with suit isomorphism), see `docs/POSTFLOP.md`.
- CFR+ with suit isomorphism, exploitability metric, ICM terminal payoffs.
- Validated on Kuhn/Leduc and known river spots.
- Study: pick preflop node + board → strategy per action, EV, equity, hand-category filters, board texture reports.

### Phase 5 — Practice vs bot (tournament simulator)
- Play from chosen spots (bubble, FT, PKO…) or run a mini-tournament vs bots with increasing blinds.
- Bot samples solver strategies; each hero decision logs spot, hand, action, frequencies, EV/ICM-EV of every action.
- Decided 2026-12-25 (design in `docs/BOTS.md`): solver only, no Claude API; GTO bot (T-11a), exploitable bots (T-11b), the unnamed opponent (T-11c) and the heads-up mini-tournament (T-11d) shipped.
- A GTO bot plus exploitable opponents made by skewing the solver strategy on purpose: over-bluffer, floater (calls with
  air), light 3-bet caller, over-folder, calling station. Decisions are graded twice: vs GTO and vs the best exploit.

### Phase 6 — Post-practice analysis + personalization
- Session report: EV loss (bb and ICM $), mistakes ranked, accuracy by stage / stack depth / position / spot type.
- Hand replay with solver strategy next to each decision.
- **Leak profile** stored in Supabase → personalized drill queue that targets weakest spots (spaced repetition).

### Phase 7 — Hand history analysis
- Parsers for PokerStars / GGPoker tournament hand histories (stacks, antes, bounties, payouts when available).
- Each hero decision compared to the nearest solved spot (solve on demand) with chipEV, bounties or ICM (the player gives the players left and the payouts, `hhSetup.ts`), EV loss, suggested action; batch upload, filters, tags; feeds the leak profile.

## Process per phase
Implement → `/qa-round` (tester, poker-critic, reviewer, fixer) → `/code-review --fix`, `/simplify`, `/security-review` → merge → deploy.

## Scaling strategy (as game complexity grows)

Order of attack: shrink the game → faster algorithm → faster runtime → never solve the same thing twice.

1. **Shrink the game (abstraction)**
   - Suit isomorphism: 22,100 flops → 1,755 strategically distinct flops; same for hole cards per board.
   - Action abstraction: 1–3 bet sizes per street (configurable), all-in threshold, no tiny raises.
   - MTT advantage: short stacks = low SPR = small trees; preflop ≤ 20bb is all-in/fold/min-raise only.
   - Postflop heads-up only (multiway preflop handled with equity-realization models).
2. **Faster algorithms**
   - Discounted CFR (DCFR) / CFR+ with linear averaging; regret-based pruning; stop at a target exploitability (e.g. 0.3% pot) instead of fixed iterations.
   - Depth-limited / subgame solving: solve the flop with estimated turn values, re-solve turn/river on demand when the user (or bot) reaches them.
   - Warm-start from a cached solution of a similar spot (same texture, nearby stack).
   - ICM only changes terminal payoffs (chips → $EV mapping), so it adds almost no solve cost.
3. **Faster runtime in the browser**
   - Rust → WebAssembly with SIMD; multi-threaded via Web Workers + SharedArrayBuffer (needs COOP/COEP headers — supported on Vercel).
   - Compact memory: f32/f16 regrets, quantized (8-bit) stored strategies.
   - Progressive display: show the strategy while it converges.
   - Later: WebGPU for river showdown/equity evaluation.
4. **Never solve twice (caching)**
   - Local cache in IndexedDB.
   - Shared cache: solved spots stored compressed (quantized strategies) in Supabase Storage keyed by settings+node+board.
   - Offline batch-solving of standard spots (common stacks × common flops) with GitHub Actions minutes, published as static files on the CDN.
   - Free-tier budgets to watch: Supabase 500 MB DB / 1 GB storage, Vercel 100 GB bandwidth. If exceeded: Cloudflare R2 (10 GB free, no egress fees) for the solution library.
5. **App performance**: lazy-load heavy modules (done for the equity matrix), code-split per tab, keep all heavy maths in workers.

## Brand identity (later — user request)
Build our own, fully distinct brand and apply it consistently across the whole app (nothing resembling any existing poker tool):
- Name (proposals for the user to choose; check availability of domain and trademarks before committing), tagline.
- Logo + app icon/favicon (SVG, light/dark), social/OG image.
- Design system: color tokens (incl. raise/call/fold/all-in action colors, color-blind safe, light + dark), typography, spacing, radii, iconography, motion.
- Component library restyled on the tokens (buttons, tabs, grids, cards, drawers, charts, tables).
- Voice & copy guide (Vietnamese + standard English poker terms).
- Apply everywhere: app UI, page title/meta, emails (Supabase auth templates), README, docs.
Planned after Phase 2 core items; owner: ux-critic (audit) + developer (implementation); user approves the name and logo.

## Solution library ("solution factory")
Policy: docs/SOURCES.md (own computed solutions + facts only; external material is validation-only).
1. Grid definition: formats × stack depths (10–60bb) × positions × ante types × ICM stages (standard payout presets).
2. Offline batch solving (GitHub Actions or the user's PC), quantized + compressed output with metadata (solver version, settings, exploitability).
3. Storage: static files on the CDN for the standard grid; Supabase Storage for community-solved custom spots.
4. App lookup order: local IndexedDB cache → library file → shared cache → solve in browser.
5. Quality gates + poker-critic spot checks against published references.
