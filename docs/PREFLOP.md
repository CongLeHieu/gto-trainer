# Tournament preflop solver (Phase 3) — design note

Owner: product-manager (spec), developer (implementation). Status: batch 1a specified (BACKLOG "## Next", B-42).
User-approved plan: Phase 3 in three batches, each QA'd and deployed on its own:
1. **Batch 1** (this note): preflop solver + Study for the open (RFI) and facing-open nodes at 15–60bb. No drills.
2. **Batch 2** (B-44): 3-bet / 4-bet / 5-bet-jam branches exposed in Study, chipEV vs ICM comparison (ICM + bounty terminal payoffs).
3. **Batch 3** (B-45): Trainer drills for every node (Fold / Call / Raise / 3-bet / 4-bet / All-in).

Postflop is **approximated with equity-realization factors until Phase 4**; the UI labels these strategies "xấp xỉ".
All-in branches are exact (same all-in equity / tie tables and chip accounting as the push/fold solver).

Batch 1 is larger than one developer cycle (~2,300 lines with tests), so it is split:
- **1a (B-42)**: solver (chipEV) + on-demand Study for RFI / facing open raise / facing open all-in. Fully specified below.
- **1b (B-43)**: precomputed standard grid shipped as lazy JSON (instant browsing), solution-factory script, poker-critic
  validation pass. Outlined in §8.

---

## 1. Game abstraction (batch 1)

### 1.1 Table, stacks, money
- Table sizes from the tournament settings: 9 / 8 (default) / 7 / 6-max and heads-up. Positions `positionLabels(n)` in
  action order `[UTG, …, BTN, SB, BB]` (index 0 = first to act, n − 1 = BB).
- **Uniform stacks only** in batch 1: every seat has `S` bb, `S ∈ [15, 60]` in the UI (validator accepts 10–100 for
  tests). Per-seat stacks: B-48.
- Blinds 0.5 / 1, antes from the settings (BB ante: the BB posts it; classic: every seat; none). Posting, live stacks
  (`live = stack − ante`, blind included) and effective stacks reuse `posts()` from `pushfoldMulti.ts`.
- **chipEV only** in batch 1 (payoff = final stack in bb). ICM and PKO bounty: batch 2 (§2.4).

### 1.2 Sizes (all in bb, rounded to 0.5bb except the open size, which is the setting)
| Size | Rule | Example (open 2bb) |
|---|---|---|
| Open raise `o_k` (UTG..BTN) | settings `open.openBb` (2 / 2.2 / 2.5) | 2 |
| SB open (n ≥ 3) | `openBb + 1` (raise-only; see 1.4) | 3 |
| HU SB/BTN open | `openBb` | 2 |
| 3-bet `x_kj`, responder **in position** postflop vs the opener | `3 × o_k` | 6 (BB vs SB 3bb: 9) |
| 3-bet `x_kj`, responder **out of position** (SB/BB vs a non-blind opener; HU BB) | `4 × o_k` | 8 |
| Small 3-bet available | only when `x_kj ≤ E_kj / 3` (E = effective live stack); else the responder has jam only | 15bb: no small 3-bet; 20bb: IP yes, OOP no; 25bb+: both |
| All-in | the live stack; the excess of a bigger stack is returned (side pot nobody contests) | |

Postflop position: SB acts first, then BB, then UTG … BTN. Between two players the one acting later postflop is IP
(`postflopOrder(p) = p ≥ n − 2 ? p − (n − 2) : p + 2`; HU: the SB/BTN is IP).

### 1.3 Tree for one opener `k` ("folded to k")
```
k: fold | raise o_k | all-in
  all-in  → responders j = k+1 … n−1 in order: call | fold          (exact showdown; = push/fold subgame)
  raise   → responders j in order: fold | call | 3-bet x_kj | all-in
      call    → POSTFLOP (single-raised pot, realization model)       [terminal]
      3-bet   → k: fold | call | all-in (4-bet jam)
                   call   → POSTFLOP (3-bet pot, realization model)   [terminal]
                   all-in → j: call | fold                            (exact showdown)
      all-in  → k: call | fold                                        (exact showdown)
```
- **One responder at most** (same simplification as the push/fold solver): the first responder who does not fold ends
  the action; every later seat folds. No cold-call + squeeze, no overcalls, no multiway pots. Bias (stated in the UI):
  cold-calling is too attractive (nobody behind can squeeze or overcall), BB defense never sees an open + call.
- **Truncation in batch 1**: after a 3-bet, the opener's only raise is a 4-bet jam, and the 3-bettor's only answer is
  call / fold. No non-all-in 4-bet, no 5-bet. The opener-vs-3-bet and 3-bettor-vs-jam decisions are **solved** (they
  make the 3-bet EVs meaningful) but **not shown** in Study until batch 2.
- **Batch 2 adds**: 4-bet to size (≈ 2.2× the 3-bet IP / 2.5× OOP) with 5-bet jam / call / fold, Study nodes "vs 3-bet",
  "vs 4-bet", "vs 5-bet jam", ICM + bounty payoffs and the chipEV ↔ ICM comparison. SB limp: B-46. Multiway: B-47.
- **Developer note (B-42 implementation): flat calls by the BB only.** With the tree above (every responder may flat,
  `flats: 'all'`), a cold call ends the action and leaves the blinds + antes as dead money split by two players, so the
  first responder flatted almost every hand (UTG+1 folded 0.1% vs a UTG open) and openers opened ~70% from every
  position at 15–60bb (8-max BB ante: UTG 70.9% at 25bb), far outside the §5.4 bands. The default is therefore
  `flats: 'bb'`: only the BB may flat the open raise; every other responder folds, 3-bets (when available) or jams.
  Measured RFI (8-max, BB ante 1bb, open 2bb): 25bb UTG 14.4 / UTG+1 16.7 / LJ 18.6 / HJ 22.2 / CO 27.6 / BTN 36.9 /
  SB 56.3%; 40bb UTG 18.1 … BTN 45.8%. `flats: 'all'` keeps the original tree for validation. Needs PM sign-off.
- **Recorded deviation from the tree above (QA P3-1a P-2): `flats: 'bb'` stays the v1 default**, also after the P-1
  realization fix. With `flats: 'all'` and the fixed model the tree is no longer degenerate (25bb RFI UTG 21.1 / CO
  33.8 / BTN 44.1%) but cold calls are still 4–5× too frequent (UTG+1 vs UTG 20.2%, BTN vs CO 24.6%, SB vs BTN 26.3%,
  vs ≈ 2–12% in published solutions): with one responder at most, a cold call never faces a squeeze or an overcall.
  What BB-only flats distort (stated in the UI, "Vì sao xấp xỉ?" + a per-node note on every non-BB "Gặp open raise"
  node): the hands that would flat (small pairs, suited connectors, suited broadways) move into the jam / 3-bet of the
  responders before the BB, so their jam / 3-bet ranges are wider than real, most at 25–60bb (BTN vs CO 40bb shipped:
  jam 13.5% with 22–66, JTs; SB vs BTN 25bb jam ≈ 30% vs ≈ 15–20% in references). The opener's RFI is barely affected
  (fold equity is roughly right). Revisit with B-47 (squeeze / multiway), e.g. IP flats with a realization penalty per
  player left to act.
- An option `allowRaise: false` (tests / validation only) removes the raise branch: the tree is then exactly the push/fold
  game of `solveMultiPushFold` (§5.1).

### 1.4 SB
Batch 1: SB **raise-only** (open `openBb + 1`) whatever the `open.sb` setting (GG preset = limp-or-raise). The UI says
so when the setting is "Limp hoặc raise". SB limp tree (BB vs limp: check / iso-raise / jam; SB vs iso: fold / call /
jam) is B-46 (Phase 3, after batch 2).

### 1.5 Independence of opener sub-games (chipEV)
In chipEV a player who folds keeps a fixed stack, so the sub-game "folded to k" does not depend on what earlier seats
do. Each opener is solved **on its own**: a Study view needs only the sub-game of its opener (RFI hero = opener; facing
open = the chosen opener). Consequences: on-demand cost = one sub-game; with BB ante / no ante the 9-max LJ sub-game
is identical to the 6-max UTG sub-game (symmetry test §5.3). (ICM in batch 2 breaks independence through the fold
values; batch 2 solves openers backward from the SB like `pushfoldMulti`.)

---

## 2. Postflop model

### 2.1 Equity-realization model (our assumptions)
When a raise is called (single-raised pot, SRP) or a 3-bet is called (3-bet pot, 3BP) the hand is not played out;
each player gets a share of the pot from all-in equity, stretched in log-odds (the hand that is behind realizes less
than its equity, the hand that is ahead more) and adjusted by a position / hand-type factor.

For players A (holding class h) and B (class x), all-in equity `e = eq(h, x)` (ties count half; shipped matrix):
```
pot    = 2·I + dead          I = each player's total preflop investment (o_k or x_kj, blinds included)
                             dead = every ante posted + the blinds of the seats that folded
behind = E_AB − I            (E = effective live stack)
spr    = behind / pot
depth  = clamp((spr − SPR_NONE) / (SPR_FULL − SPR_NONE), 0, 1)        SPR_NONE = 0, SPR_FULL = 3
γ      = 1 + depth · (GAMMA − 1)                                       GAMMA = 2.3
ê      = e^γ / (e^γ + (1 − e)^γ)                                       (e = 0 or 1: ê = e)
r_A    = 1 + depth · (R_role(A) − 1 + δ(h))                            R_IP = 1.05, R_OOP = 0.88
δ(h)   = +0.02 pair, +0.04 suited, −0.03 offsuit
shareA = ê·r_A / (ê·r_A + (1 − ê)·r_B)        (e = 0 or 1: shareA = e)
final_A = live_A − I + shareA · pot,   final_B = live_B − I + (1 − shareA) · pot
```
Folded seats end with `live − blind`. Chips are conserved exactly (Σ finals = Σ stacks; test §5.2).
Equivalently `logit(shareA) = γ·logit(e) + ln(r_A / r_B)`: the pot share in log-odds is the all-in log-odds stretched
by γ, plus a position / hand-type term.
Properties: `ê(e) + ê(1 − e) = 1`, `r_A = r_B ⇒ share = ê`; `share(e, rA, rB) + share(1 − e, rB, rA) = 1`; e = 0 / 1
exact; depth 0 (SPR → 0, e.g. 3-bet pots at 15–20bb) → share = e; deep SRP → full effect (at e = 0.5: IP share 0.544
with δ = 0). Full-depth stretch before position: e 0.30 → 0.125 (realizes 42% of its equity), 0.40 → 0.28 (70%),
0.50 → 0.50, 0.60 → 0.72 (120%), 0.85 → 0.98 (116%). Effective factors at MTT depths (SRP after a 2bb open, BB ante):
25bb SPR ≈ 4 → full effect; 20bb SPR ≈ 3.1 → full effect; 15bb SPR ≈ 2.2 → depth ≈ 0.75.

**Revision (QA P3-1a P-1, 2026-12-04).** The B-42 model had no stretch (γ = 1) and SPR_NONE 1 / SPR_FULL 6. A
proportional factor of 0.85–0.93 barely moves a hand with 30% equity (72o vs the BTN range realized a 0.26–0.28 share
and needed 0.18), and the SPR ramp switched most of it off at MTT depths (25bb: depth 0.6, OOP offsuit factor ≈ 0.91), so
the BB defended 98–100% vs every open at every depth, table size and ante type, every opener range was solved against a
~100% defender (late-position RFI too tight, 15–20bb openers jammed instead of min-raising) and 60bb reshoves contained
22 / 33 / suited connectors. With the stretch (8-max BB ante 1bb, open 2bb, chipEV, shipped solver): BB defence vs BTN
64.1 / 65.4 / 70.3 / 71.9% at 20 / 25 / 40 / 60bb (vs UTG 37.7 / 39.2 / 44.1 / 43.1%); RFI 25bb UTG 17.1 / UTG+1
19.7 / LJ 22.4 / HJ 27.1 / CO 31.9 / BTN 41.2 / SB 60.5%, 40bb UTG 19.5 / BTN 47.6%; 72o / 32o / T2o fold vs the BTN;
60bb reshoves over an open ≤ 2.3%. γ is the lever: tuning
the role constants alone cannot reach the band (γ 1.6 + OOP 0.85 + offsuit −0.06 still defends 92.9%). B-49 calibrates
γ, the SPR ramp and the role constants against our own postflop solver (per role and hand bucket).

All constants live in one exported object `REALIZATION` in `src/lib/preflop.ts` (`gamma`, `ip`, `oop`, `pair`,
`suited`, `offsuit`, `sprNone`, `sprFull`; all part of `preflopKey`) with this comment block; the game may override them
(tests set `gamma = ip = oop = 1, δ = 0` to switch the model off).

**Where the numbers come from (validation-only, docs/SOURCES.md Tier B).** They are **our own round-number
assumptions**, not copied from any chart or database. The concept and order of magnitude are the commonly published
ones: equity realization as defined in the poker-theory literature (e.g. W. Tipton, *Expert Heads Up No-Limit Hold'em*;
M. Janda, *Applications of No-Limit Hold'em*) and public training-site articles on equity realization, which describe
in-position ranges realizing roughly their equity or more (≈ 95–110%) and out-of-position ranges clearly less
(≈ 70–90%, lowest for weak offsuit hands), suited / paired hands realizing better than offsuit ones, and realization
approaching 100% as SPR falls; weak / dominated hands realize least (≈ 40–60% of their equity out of position), coin
flips about 100%, strong hands more than their equity. The poker-critic checks the resulting ranges against published references (§5.4); the
factors are replaced by real postflop sub-solves in Phase 4 (B-49: calibrate them against our own postflop solver
first).

Known biases (shown in the "Vì sao xấp xỉ?" panel): one realization number per role (no range-vs-range nut advantage,
no board coverage), no implied odds beyond the pot share, no hand-specific playability beyond δ, no stack-off risk.

### 2.2 Called-pot EV in chipEV (batch 1)
Expected final stack as above. All-in terminals: exact showdown with the shipped win / tie tables (`showdownStacks`,
`tieStacks` from `pushfoldMulti.ts`), uncontested pots: the winner takes back his own chips plus everything else
posted.

### 2.3 Card removal
Between the opener and the active responder only (combo-pair weights `w(h, x)` from `matrixTables`, as in
`pushfoldMulti`): the responder's ranges are conditioned on the opener's hand and vice versa, for every action value.
Card removal from the folded players is ignored (as in push/fold).

### 2.4 ICM / PKO (decided for batch 2, not built in batch 1)
A called pot is mapped to a two-outcome lottery: A wins the pot with probability `shareA` (stacks behind kept), else
B wins it; each outcome's final stacks go through ICM (`icmUtilities`) and, in PKO, nobody busts in a called pot (the
bounty is only paid on all-in showdowns, as in push/fold). This keeps ICM terminal-only (no solve cost) and avoids the
expected-stack approximation, which overstates the value of a called pot for the bigger stack. Batch 1 shows a notice
when the settings imply ICM or bounties (§4.6).

---

## 3. Solver and performance

### 3.1 Algorithm
`solvePreflopOpener(m, game, k, opts)` in `src/lib/preflop.ts`: one opener sub-game, CFR+ over the 169 classes,
full-width (deterministic, no sampling), as in `pushfoldMulti.solveSubgame`:
- Information sets per class: opener root (2–3 actions), opener vs each responder's 3-bet (fold / call / jam), opener vs
  each responder's jam (call / fold); responder vs raise (3–4 actions), responder vs open-jam (call / fold), responder vs
  4-bet jam (call / fold). UTG 9-max: 1 + 2·8 + 3·8 = 41 infosets × 169 classes.
- Regret matching+ with N actions, counterfactual values weighted by the opponents' reach (chance = combo-pair weights,
  the earlier responders' folds, the other player's strategy). **Alternating updates** (QA P3-1a R-4): each iteration
  updates the opener against the responders' σ_t, then the responders against the opener's σ_t+1 (each half evaluates one
  side, so the cost per iteration is unchanged). With the B-42 simultaneous updates the iteration count oscillated
  around the target (9-max classic 0.5bb UTG: 570 iterations at 18bb, 1,800 / 6.5 s at 19bb); alternating needs
  1.3–2.5× fewer iterations (19bb: 370) and a scan of 270 worst-case sub-games (9-max, classic 0.5bb / BB ante 2bb,
  15–55bb, open 2 / 2.2 / 2.5) peaks at 480 iterations. `opts.updates: 'simultaneous'` keeps the old order for tests
  (push/fold parity §5.1 and the speedup proof).
- Per-iteration work (QA P3-1a F-6): one fused pass over the non-zero responder classes fills the w / w·win / w·tie
  (or w·share) sums; the complements are derived (opener's vs-jam fold = reach − call, vs-3-bet fold = reach − call −
  jam) instead of summed. Proven on fixed inputs: `tests/p3-fix.test.ts` compares the output at a fixed iteration count
  with a golden file written by the B-42 solver (frequencies within 1e-8, EVs within 1e-6 bb). Float32 share tables
  were measured and dropped: no measurable gain, EVs moved by up to 5e-5 bb.
- **Average strategy weighted by t × the player's own reach** at that infoset (opener vs 3-bet: his raise probability;
  responder vs 4-bet jam: his 3-bet probability). The push/fold solver did not need own-reach weighting (one decision
  per player); this one does — unit-tested (§5.5).
- Exploitability every 10 iterations: Σ over the sub-game's players of what a best response gains (per class: best
  response computed backward through the player's own later decisions), per time the action reaches k — same unit as
  `pushfoldMulti` (`exploitabilityBySeat`). Stop at the target or the cap.
- Sparse loops: skip classes with zero probability of the branch (as the `nz` lists in `pushfoldMulti`); per-responder
  tables of `share` for SRP and 3BP built once per sub-game (`169 × 169` Float64 each).
- Output: average strategies (Float64, published rounded to 3 decimals) and the EV of every action at every infoset
  against the final average strategies (payoff unit = bb, final stack), exploitability, iterations, converged.

Targets: `PREFLOP_TARGET = 0.002` bb per reach of k (as `DEFAULT_TARGET` of push/fold), `PREFLOP_MAX_ITERATIONS = 2000`.
If a budget in §3.3 fails, the developer may loosen the target up to 0.005 bb with a written reason in
`bench/budgets.json` `_doc`; never above 0.01 bb (the realization model's error dominates well before that).

### 3.2 Where it runs, caching
- **1a: on demand**, in the interactive worker (`worker.ts`, new request kind `preflop`, lazy chunk `preflop.ts`),
  progress every 10 iterations (iteration, cap, current exploitability), cancellable (computeLatest, like Study).
  One view = one opener sub-game; switching hero among the responders of the same opener, or between "vs raise" and
  "vs all-in" of the same opener, needs no new solve.
- Worker LRU of solved sub-games: 32 entries, key `preflopKey(game, k)` (n, S, ante, openBb, realization, k). Each entry
  ≈ 0.3 MB (typed arrays, transferred to the page once per request).
- The chart worker pool (`chartPool.ts`) is **not** used in 1a (one sub-game per view is sequential work). In 1b the
  grid builder solves sub-games in parallel (Node `worker_threads` offline, or the pool for "solve every opener of this
  stack" when the user switches stack on a custom setting).
- **1b: shipped standard grid** (§8): tables {9, 8, 7, 6, HU} × ante {BB 1bb, classic 12.5%, none} × open {2, 2.2,
  2.5} × stacks {15, 20, 25, 30, 40, 50, 60}; lookup order shipped file → worker cache → solve on demand.

### 3.3 Budgets (Node bench, QA container; 1a)
| Bench id | Budget |
|---|---|
| `preflop.solve.8max.25bb.utg` (BB ante, open 2) | ≤ 4,000 ms |
| `preflop.solve.9max.60bb.utg` (BB ante, open 2) | ≤ 6,000 ms |
| `preflop.solve.8max.25bb.btn` | ≤ 1,000 ms |
| `preflop.solve.hu.40bb` | ≤ 500 ms |
| `preflop.report.node` (extract one Study node from a solved sub-game) | ≤ 10 ms |
| `app.study.preflop.first` (switch to Preflop → 169-cell grid, default spot, cold) | ≤ 6,000 ms, TBT ≤ 50 ms |
| `app.study.preflop.switchHero` (same opener, cached) | ≤ 150 ms |
| `bundle.PreflopStudy.js` / `bundle.preflop.js` | 1.15 × measured (initial caps 24 / 9 KB and 20 / 8 KB raw / gz) |
| `bundle.StudyTab.js` | unchanged budget (the mode switch only; the preflop UI is its own lazy chunk) |
| Peak solver memory per sub-game | ≤ 16 MB (typed arrays) |

Size budget 1b: ≤ 12 KB gz per shipped (table, ante, open, stack) file, ≤ 4 MB raw for the whole grid in the repo.

---

## 4. Study UI (1a)

### 4.1 Placement
The Study tab gets a two-way switch at the top: **"Push/fold ≤ 20bb"** (the existing view, unchanged) and
**"Preflop 15–60bb (xấp xỉ)"** (new lazy component `PreflopStudy.tsx`). The switch value is kept in the Study module
store. The existing deep-stack warning of the push/fold view (> 20bb) gets a button "Xem Preflop 15–60bb".

### 4.2 Controls
- Settings line (read-only, from the tournament settings): "8-max · BB ante 1bb · open 2bb · SB open 3bb (chỉ raise)" +
  "Thiết lập giải" button (existing drawer).
- Stack: slider 15–60 step 1 ("Stack mỗi người: **25 bb**") + quick buttons 15 / 20 / 25 / 30 / 40 / 50 / 60.
  Debounced auto-solve like the push/fold Study.
- Node (radio group "Tình huống"): **Mở bài (RFI)** · **Gặp open raise** · **Gặp open all-in**.
- "Vị trí hero" select; for facing nodes also "Người open" (positions before the hero). Default hero = the settings'
  hero position (BTN if not at the table); default node RFI; default stack 25bb; facing default opener = the position
  just before the hero (BB: BTN).

### 4.3 Action-mix grid
13 × 13 grid (`.pf-grid`, 169 `.pf-cell`), each cell a stacked horizontal bar of the action frequencies, hand label on
top. Colours (Okabe–Ito based, colour-blind safe, defined once in `display.ts`): Fold `#2b3642` (the existing fold
colour), Call `#009E73`, Raise / 3-bet `#E69F00`, All-in `#CC79A7`. Legend `.pf-legend` lists only the actions present
at the node, with their size ("Raise 2bb", "3-bet 6bb", "All-in 25bb"). Hand-class filters reuse `HAND_FILTERS`
(dimmed cells). Hover / focus / click selects a hand (same focus store pattern as StudyTab: hovering does not re-render
the controls).

### 4.4 Detail and summary
- Detail panel `.pf-detail`: "AKo (12 combo)", a row per action: tần suất %, EV (bb, so với fold; fold = 0), best action
  marked; facing nodes also "Equity vs range open của {OPENER}: 54.2%" (all-in equity vs the opener's raise / jam
  range, card removal; `vsRange` from `study.ts`).
- Summary `.pf-summary`: RFI "Raise 18.6% (247/1326 combo) · All-in 0.8% · Fold 80.6%"; facing open "Defend 42.1% =
  Call 30.2% · 3-bet 8.1% · All-in 3.8% · Fold 57.9%"; plus "hỗn hợp: N tay" (classes with no action ≥ 90%).
- Footer: "Exploitability 0.0015 bb / lượt tới {OPENER} · 640 vòng lặp · 2.1 s" (+ "chưa đạt mục tiêu 0.002 bb" when
  the cap stopped it).
- Rare node: facing raise / all-in when the opener's raise / jam frequency is < 0.1% of hands: grid hidden, message
  "{OPENER} gần như không open raise ở {S}bb ({p}% tay) — tình huống hiếm. Thử Gặp open all-in hoặc stack sâu hơn."

### 4.5 15–20bb vs the push/fold Study
At S ≤ 20 the preflop view shows the extra note "Ở {S}bb 3-bet nhỏ chỉ có khi ≤ 1/3 stack; phần all-in / fold được giải
chính xác. Study push/fold (chỉ all-in / fold, có ICM + bounty) cho cùng spot:" + button "Mở Study push/fold {S}bb"
(switches mode, sets the uniform stack and the matching node: RFI → open shove of the same hero, facing all-in → call
vs the same opener). "Gặp open raise" has no push/fold counterpart (facing a min-raise ≠ facing a shove), so the button
is not shown there (QA P3-1a R-7 / T-5). The preflop view adds what push/fold cannot show: the min-raise option, flat calls, small 3-bets.

### 4.6 Honest labels (Vietnamese copy)
- Title `h3.pf-title`: "{HERO} open (RFI) — {S}bb — chipEV" (node "Open (RFI)", as the Trainer; was "mở bài", QA P-8), "{HERO} vs {OPENER} open {o}bb — {S}bb — chipEV",
  "{HERO} vs {OPENER} all-in — {S}bb — chipEV", followed by the badge `.pf-approx` "xấp xỉ" (tooltip: first sentence
  of the panel below).
- Collapsible panel "Vì sao xấp xỉ?" (open the first time, state remembered in the module store; QA P3-1a P-2 / P-3 /
  P-4 wording): "Sau flop không được giải mà ước lượng: phần pot mỗi người nhận = equity all-in được “kéo giãn” (tay
  đang dẫn nhận nhiều hơn equity, tay yếu nhận ít hơn — tay rác thường chỉ hiện thực hoá ~40–60% equity), cộng lợi thế
  vị trí (IP ×1.05, OOP ×0.88, ±2–4% theo đôi / đồng chất / khác chất). Hiệu ứng đầy đủ khi SPR ≥ 3, giảm dần về
  equity all-in khi SPR → 0. Đây là giả định của chúng tôi, chưa phải solver postflop." · "Các nhánh all-in tính chính
  xác (…)." · "Mô hình một người theo: người đầu tiên vào pot (3-bet / all-in, hoặc BB call) kết thúc lượt, người sau
  fold. Chỉ BB được call (flat) open raise. Các vị trí khác chỉ fold / 3-bet / all-in, nên những tay lẽ ra flat (đôi
  nhỏ, đồng chất nối, broadway đồng chất) bị dồn sang all-in hoặc 3-bet: range all-in / 3-bet của các vị trí trước BB
  rộng hơn thực tế, nhất là ở 25–60bb. Không có squeeze, overcall hay pot nhiều người." · "Sau 3-bet, người open chỉ có
  fold / call / all-in, nên ở 35–60bb tỉ lệ all-in (3-bet jam và 4-bet jam) cao hơn thực tế." · "Chỉ chipEV (chưa ICM
  / bounty). Solver postflop thật: Giai đoạn 4."
- On every "Gặp open raise" node whose hero is not the BB, a `.pf-notice`: "{HERO} không có lựa chọn call trong mô hình
  này — tay lẽ ra flat nằm trong 3-bet / all-in hoặc fold."
- Summary: "… · hỗn hợp: N loại tay" (hand classes of 169, not hands). EV differences that round to 0 show "+0.00bb",
  neither green nor red.
- Notice when the settings imply ICM (stage ≠ early / mid) or bounties (PKO / KO): "Thiết lập giải: {stage}{, PKO} —
  kết quả ở đây là chipEV, chưa tính ICM / bounty (đợt sau). Với ≤ 20bb dùng Study push/fold."
- Notice when `open.sb = 'limpRaise'`: "SB chỉ raise trong đợt này (limp sẽ có sau)."
- Progress `[role=status]`: "Đang giải… {i}/{cap} vòng lặp" + "Huỷ".

---

## 5. Validation plan

### 5.1 Exact consistency with push/fold (test)
`allowRaise: false` turns the tree into the push/fold game. For 8-max 15bb BB ante and 6-max 12bb no ante (chipEV),
`solvePreflopOpener` for every opener vs `solveMultiPushFold` (both at target 0.0002): open-jam and call frequencies
agree within 0.02 on every class whose push/call EV margin is ≥ 0.05bb in absolute value; EVs of jam agree within
0.01bb. This compares the same algorithm (simultaneous updates, `updates: 'simultaneous'`), so the iterates agree. The
shipped alternating solver reaches another 0.0002-equilibrium of the same game; a second test checks it: push / call
ranges within 1 point, push EVs within 0.02bb, classes with |margin| ≥ 0.25bb within 0.02 (hands near indifference at
nodes the opener rarely reaches may mix differently).

### 5.2 Accounting (test)
For every terminal type (10 of them) and random (n, k, j, S, ante type): Σ final stacks = Σ starting stacks (1e-9);
uncontested pots give back the winner's own chips; `share` symmetry identities of §2.1; realization off (`ip = oop =
1`, δ = 0) ⇒ called-pot EV = all-in equity EV.

### 5.3 Symmetry (test)
BB ante and no ante: 9-max LJ sub-game ≡ 6-max UTG sub-game, 9-max CO ≡ 6-max CO (strategies identical to 1e-9).
Determinism: two solves are identical.

### 5.4 Poker sanity bands (test, wide) and poker-critic spot checks (QA)
Tests (8-max, BB ante 1bb, open 2bb, chipEV):
- AA, KK played (raise + jam) ≥ 99% from every position at 15 / 25 / 40 / 60bb; 72o UTG ≤ 1%.
- RFI % (raise + jam, combo-weighted) non-decreasing UTG → … → BTN (tolerance 1 percentage point) at 25 and 40bb.
- UTG 25–40bb RFI in [10%, 25%]; BTN 25–40bb in [35%, 65%]; BB defend (call + 3-bet + jam) vs BTN 2bb at 25bb in
  [45%, 85%] and greater than vs UTG.
- At 15bb: no small 3-bet action at any node; every class with Nash push margin ≥ +1bb (push/fold 15bb) is played
  (raise + jam) ≥ 95% by the same opener.
- Small 3-bet present for IP responders at 20bb and for every responder at 25bb+.
- Added in the P3-1a fix (with the §2.1 revision): BB defence vs the BTN 2bb open in [55%, 78%] at 20 / 25 / 40 /
  60bb and greater than vs UTG at each; 72o, 32o, T2o fold ≥ 95% as the BB vs the BTN at 25bb; at 60bb a reshove over a
  2bb open is ≤ 2% of hands for BB vs BTN and BTN vs CO, ≤ 3% for SB vs BTN (the poker-critic's proposal said 2% for
  all three, but its own measurement with this model is 2.4% for the SB, which may not flat; the band was set from the
  data, not the other way round).
The B-42 "known gap" (BB ≈ 100% defence, `it.fails`) is closed by the §2.1 revision; the `it.fails` test is now the
band above.
Poker-critic (QA round, validation-only Tier B references: published MTT preflop charts / articles at 20–40bb with BB
ante): RFI % per position, BB defense vs BTN / CO, SB vs BTN 3-bet/jam share, flat-call frequency of IP cold callers
(expect too wide, one-caller bias). Findings feed B-49 / B-47, not acceptance, unless a range is outside the bands above.

### 5.5 Solver correctness (test)
- Exploitability ≥ 0 and non-increasing between 200 and 800 iterations (fixed cap, no target).
- Converged (≤ PREFLOP_TARGET) for 8-max 25bb UTG + BTN, 9-max 60bb UTG, HU 40bb within the cap.
- Own-reach averaging (exported helper, constructed 2-iteration check): with own reach (1, 0) the vs-3-bet average
  equals iteration 1's strategy; with reach (1, 1) it equals the t-weighted (1:2) mix; a class whose own reach is 0 at
  every iteration gets a finite, valid strategy (the last current one, no division by zero).
- Strategy rows sum to 1 (1e-9 before rounding), EVs finite, the best-EV action has frequency ≥ 0.5 on classes whose EV
  gap to the next action is ≥ 0.1bb.

---

## 6. Data shapes (1a)

```ts
// src/lib/preflop.ts
export interface RealizationModel { gamma: number; ip: number; oop: number; pair: number; suited: number; offsuit: number; sprNone: number; sprFull: number }
export const REALIZATION: RealizationModel;            // §2.1 values
export interface PreflopGame {
  n: number;                                          // 2, 6, 7, 8, 9
  stackBb: number;                                    // uniform, 10–100
  ante: { type: AnteType; amount: number };
  openBb: number;                                     // 2–5
  realization?: Partial<RealizationModel>;
  allowRaise?: boolean;                               // tests only; default true
}
export type PfAction = 'fold' | 'call' | 'raise' | 'allin';
export interface PreflopNodeSolution {                // one infoset kind for one seat
  actions: PfAction[];                                // order shown in the UI
  sizes: number[];                                    // bb to (total) per action; 0 for fold / call
  freq: Float64Array[];                               // per action, 169 (average strategy)
  ev: Float64Array[];                                 // per action, 169, final stack in bb vs the final strategies
}
export interface PreflopOpenerResult {
  n: number; k: number; labels: string[]; stackBb: number;
  open: PreflopNodeSolution;                          // k: fold / raise / allin
  vsRaise: (PreflopNodeSolution | null)[];            // index j (null for j ≤ k)
  vsJam: (PreflopNodeSolution | null)[];
  vs3bet: (PreflopNodeSolution | null)[];             // opener vs j's 3-bet (fold / call / allin) — batch 2 UI
  vs4bet: (PreflopNodeSolution | null)[];             // j vs opener's 4-bet jam — batch 2 UI
  vsResponderJam: (PreflopNodeSolution | null)[];     // opener vs j's jam — batch 2 UI
  exploitability: number; iterations: number; converged: boolean; target: number;
}
export function preflopGameErrors(g: PreflopGame): string[];        // Vietnamese
export function preflopSizes(g: PreflopGame, k: number): { open: number; threeBet: (number | null)[]; allIn: number[] };
export function realizedShare(e: number, rA: number, rB: number): number;
export function preflopKey(g: PreflopGame, k: number): string;
export function solvePreflopOpener(m: TieEquityMatrix, g: PreflopGame, k: number,
  opts?: { target?: number; maxIterations?: number; onProgress?: (it: number, cap: number, expl: number) => void }): PreflopOpenerResult;

// src/lib/preflopStudy.ts (pure, main thread)
export type PreflopNodeKind = 'rfi' | 'vsRaise' | 'vsJam';
export interface PreflopChoice { stackBb: number; kind: PreflopNodeKind; heroFromBb: number | null; openerFromBb: number }
export function preflopGameFromSettings(s: TournamentSettings, stackBb: number): PreflopGame;
export function preflopNode(n: number, c: PreflopChoice, heroDefault: number): { kind: PreflopNodeKind; hero: number; opener: number };
export function preflopReport(m: TieEquityMatrix, res: PreflopOpenerResult, node): PreflopReport;
// PreflopReport: actions, sizes, freq (rounded 3 dp), evVsFold per action (bb), best action, summary per action
// (% hands, combos), mixed count, equityVsOpener (facing nodes), rare flag + opener frequency.
```
Worker: `{ id, kind: 'preflop', game: PreflopGame, opener: number }` → `PreflopOpenerResult & { ms, cached }`
(progress messages `[it, cap]`).

## 7. Out of scope for batch 1
Drills (batch 3), vs-3-bet / vs-4-bet Study nodes and 4-bet-to-size (batch 2), ICM / PKO in the preflop solver and the
chipEV ↔ ICM comparison (batch 2), SB limp (B-46), multiway / squeeze (B-47), per-seat stacks (B-48), real postflop
(Phase 4), the Ranges-tab range builder comparison.

## 8. Batch 1b: shipped grid (B-43)

Status: built (B-43). Decisions on the P3-1a perf findings F-7 / F-8 / F-9 are recorded here.

### 8.1 Grid and files
- Grid (`src/lib/preflopGrid.ts`): tables {9, 8, 7, 6, HU} × ante {BB 1bb, classic 0.125bb, none} × open {2, 2.2, 2.5} ×
  stacks {15, 20, 25, 30, 40, 50, 60}, default realization model, flats by the BB only, every opener solved to
  `GRID_TARGET` = 0.001 bb (the on-demand target is 0.002).
- **Dedup (F-7):** with a BB ante or no ante, opener k's sub-game depends only on the seats behind it (§5.3), so the
  6/7/8-max sub-games are served from the 9-max file: opener k ↔ k + 9 − n, responders shifted the same way, labels and
  EVs recomputed for the requested table. Classic antes (n antes in the pot) and HU (SB = BTN, in position) have their
  own files. 189 files instead of 315.
- One JSON file per (table, ante, open, stack) in `src/lib/preflop-charts/` = one lazy chunk: header {version, target,
  quantization, realization constants, game}, then per opener {k, exploitability of the solve, exploitability of the
  shipped strategies, iterations, strategy bytes}. A file whose header does not match the current code is rejected.
- **Encoding (F-8):** strategies only. Each class row is quantized to 1/200 with the largest-remainder method (integers
  sum to 200; the last action is implied), one byte per action − 1; a pure row is one byte (201 + action). Rows of
  classes that never reach a node are not stored and decode to fold: the opener's vs-3-bet / vs-responder-jam rows of
  classes whose quantized raise frequency is 0, and a responder's vs-4-bet rows of classes whose quantized 3-bet
  frequency is 0 (their strategy changes no EV; unmasked they were regret-matching noise that did not compress). Bytes
  are base64 in the JSON (same lazy-chunk loader as the Nash charts; binary assets were not needed).
- Measured: 9-max file ≈ 29 KB raw / ≈ 11 KB gz; see the PR / bench for the whole grid (budget ≤ 4 MB raw, ≤ 12 KB gz per
  file, both enforced by `tests/b43-grid.test.ts`).
- Built by `scripts/build-preflop.ts` (vite-node, split over 4 processes, ≈ 7 min on the 4-vCPU container). Re-run and
  bump `GRID_VERSION` whenever the solver, the realization model, the matrices or the encoding change.

### 8.2 Loading (F-9)
- Lookup order in the worker's `preflop` request: worker LRU → shipped file (`shippedPreflop.ts`) → solve on demand. A
  failed fetch falls back to the solve. The page is unchanged apart from labels.
- EVs are not shipped: the loader decodes **one opener** and runs `solvePreflopOpener(…, { fixed })`, which evaluates
  the given strategies with no iteration (share tables + one evaluation pass: ≈ 5 ms BTN to ≈ 40 ms 9-max UTG). The
  reported exploitability is that of the shipped (quantized) strategies; the iteration count is the offline solve's.
- UI: the stack slider and quick stacks are unchanged (any 15–60bb stack still works); a line under the controls says
  whether the spot is shipped ("Lời giải dựng sẵn"), and which stacks are, when the settings are on the grid but the
  stack is not. The footer shows "Dựng sẵn". Custom settings (other ante amounts, open sizes, per-seat stacks) solve on
  demand as before.

### 8.3 Validation
- Tests (`tests/b43-grid.test.ts`): quantization, encode/decode round trip (≤ 1/200 per frequency), the files match
  `gridGames()` and the current header, every opener's exploitability ≤ 0.001 bb before and after quantization, size
  budgets, dedup (6-max served from 9-max ≡ fresh 6-max solve), shipped ≡ fresh solve.
- Poker-critic validation report against published references (§5.4): QA round of this batch.
