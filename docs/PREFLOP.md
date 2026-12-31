# Tournament preflop solver (Phase 3) — design note

Owner: product-manager (spec), developer (implementation). Status: batch 1 shipped (B-42 / B-43); batch 2a built (B-44, §9), 2b (ICM / PKO) next.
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
The SB raises to `openBb + 1`. With `open.sb` = "Limp hoặc raise" he may also limp (B-46, §10); with "Chỉ raise" he is
raise-or-fold. The bots still play the raise-only tree.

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
- Node (radio group "Tình huống"): **Mở bài (RFI)** · **Gặp open raise** · **Gặp open shove** (was "Gặp open all-in", then "Gặp shove"; QA FIX-3 P-3).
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
  "{OPENER} gần như không open raise ở {S}bb ({p}% tay) — tình huống hiếm. Thử "Gặp open shove" hoặc stack sâu hơn."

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
- Collapsible panel "Vì sao xấp xỉ?". Since CLR-1 (B-105, ux-critic D-1 of cycle-2026-12-31) it is placed **after** the
  results and **closed** the first time (state remembered in the module store), so the grid is above the fold; its summary
  carries a one-line teaser ("— postflop ước lượng, một người theo, chipEV" / "ICM bàn stack đều"), and the warning's
  "Vì sao?" link opens it and scrolls to it. It replaced FIX-3 P-1 (above the results, open). No backlog IDs in its copy:
  the line on the 20–25bb reshove pressure and the suited-connector realization error now says "Đây là sai số đã biết
  của mô hình, sẽ được sửa." — the fixes are tracked as **B-49** (realization of suited connectors, with B-44 / B-47).
  Original wording (QA P3-1a P-2 / P-3 /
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
- The settings line says what the SB does: "SB limp hoặc raise 3bb" / "SB chỉ raise 3bb".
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
- Small 3-bet present for IP responders at 20bb and for every responder at 25bb+, **except the BB facing the SB**
  (QA P3-1b P-8): the SB opens to open + 1bb, so with a 1bb BB ante at 25bb the BB's 3-bet (3 × 3bb = 9) exceeds 1/3 of
  its 24bb behind and the tree has no small 3-bet there (BB vs SB 3-bet 0.0 on the dashboard). Revisit with B-44 sizing.
- `build-preflop --check` (`gridBandFailures`) applies these bands to the shipped grid at every grid stack (15–60bb),
  each band at the stacks it names above (QA P3-1b P-8).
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
chipEV ↔ ICM comparison (batch 2), SB limp (B-46, built: §10), multiway / squeeze (B-47), per-seat stacks (B-48), real postflop
(Phase 4), the Ranges-tab range builder comparison.

## 8. Batch 1b: shipped preflop grid (B-43) — specification

Status: specified 2026-12-10 (product-manager). This section replaces the 1b outline. Where §3.2 and §3.3 describe 1b
(grid list, "≤ 4 MB raw", "≤ 12 KB gz per (table, ante, open, stack) file"), the decisions below supersede them.
Inputs: QA P3-1a perf F-7 (canonical keys), F-8 (format and size), F-9 (build time, per-opener EV recompute), and
poker-critic idea 4 (sanity dashboard).

### 8.1 Grid dimensions and canonical sub-games
The grid covers only the **standard game**: chipEV, `realization` = `REALIZATION` (no override), `flats: 'bb'`,
`allowRaise` true, uniform stacks.

| Dimension | Values |
|---|---|
| Table | 9, 8, 7, 6-max, HU |
| Ante | BB ante 1bb · classic 0.125bb per player (12.5%) · none (the `ANTE_DEFAULTS` values) |
| Open | 2 · 2.2 · 2.5bb (the GG / Stars / live presets) |
| Stack | 15 · 20 · 25 · 30 · 40 · 50 · 60bb (`PF_QUICK_STACKS`) |

**Canonical sub-games (F-7).** In chipEV the sub-game "folded to opener k" depends only on the seats behind k
(§1.5). With a BB ante or no ante it does not depend on n, as long as n ≥ 3. With a classic ante it does, because the
dead money is n × ante.
- BB ante / no ante, n ≥ 3 ("ring"): opener key `b = n − 1 − k` (the seats behind, including the blinds; b = 1 is the
  SB opener, b = 8 is the 9-max UTG). Each b is solved once, as **9-max opener `k' = 8 − b`**. It is served to an
  n-max table by remapping: per-seat arrays `slice(9 − n)`, `k = k' − (9 − n)`, `n = n`, `labels = positionLabels(n)`.
  This is exact, not approximate: the §5.3 test proves 9-max LJ ≡ 6-max UTG to 1e-9.
- HU is its own game (SB = BTN opens `openBb`, and the SB is IP postflop), so it is never merged with ring b = 1.
- Classic ante: one game per table size, with no dedup.

**Unique sub-games per (open, stack):**
- ring BB ante: 8
- ring none: 8
- HU × 3 antes: 3
- classic 6 / 7 / 8 / 9-max: 5 + 6 + 7 + 8 = 26
- **Total: 45** (vs 81 without dedup, ×0.56).

Over 3 opens × 7 stacks: **945 unique sub-games** (vs 1,701).

**Files: 9 per (open, stack), 189 in total.** Each file is one lazy fetch.

| File family (`table` tag) | Ante tags | Sub-games per file |
|---|---|---|
| `ring` (serves 6 / 7 / 8 / 9-max) | `bb1`, `none` | 8 (9-max openers k' = 0..7) |
| `hu` | `bb1`, `none`, `cl0.125` | 1 |
| `6max`, `7max`, `8max`, `9max` | `cl0.125` | n − 1 |

The same canonical mapping keys the worker LRU for **on-demand** solves too (non-classic, n ≥ 3: solve the 9-max game
at k' and remap). A table-size change therefore no longer re-solves sub-games the worker already holds.

### 8.2 File format (versioned JSON, reach-sparse, 8-bit quantized)
**Why JSON + base64 and not binary.**
- Vercel compresses `application/json` (gzip / brotli). It does not reliably compress `application/octet-stream`, so
  binary would lose more on the wire than it saves raw.
- The push/fold charts already ship as JSON (precedent).
- Measured on the reach-sparse content, gzip removes most of the base64 overhead.

Files live in `public/preflop/<contentId>/` and are served by the CDN at `/preflop/<contentId>/<name>.json`. They are not
in the JS bundle: no `import.meta.glob` map of 189 entries in any chunk.

- **Name:** `pf-{ante}-{table}-o{open}-s{stack}.json`, e.g. `pf-bb1-ring-o2-s25.json`, `pf-cl0.125-8max-o2.2-s40.json`,
  `pf-none-hu-o2.5-s60.json`. Open and stack are printed with `String(x)`.
- **Schema** (`PREFLOP_GRID_FORMAT = 2`; key order fixed; numbers rounded to 6 decimals; no timestamps or host data):
```ts
interface PreflopGridFile {
  format: 2;                            // 2 (QA P3-1b R-5): per-opener checksum
  gridId: string;                       // = PREFLOP_GRID_FINGERPRINT (§8.3, solver-side id); the directory is PREFLOP_GRID_ID
  solver: { fingerprint: string; realization: RealizationModel; flats: 'bb'; buildTarget: number; quant: 200 };
  game: { n: number; stackBb: number; ante: { type: AnteType; amount: number }; openBb: number }; // the SOLVED game (ring: n = 9)
  openers: {
    k: number;                          // opener in the solved game
    iterations: number;
    exploitability: number;             // of the unrounded solve (≤ buildTarget)
    decodedExploitability: number;      // of the decoded profile, as the loader rebuilds it (≤ PREFLOP_TARGET)
    checksum: string;                   // fnv1a64(data), 16 hex: same-length corruptions are rejected
    data: string;                       // base64 of the strategy bytes below
  }[];
}
```
- **Quantization.** Each strategy row is stored in units of 1/200 (0.5%), using **largest-remainder rounding** so the
  units sum to exactly 200. One byte is stored for each of the first A − 1 available actions; the last action is
  200 − Σ. Decoded frequency = byte / 200.
- **Infoset order inside `data`.** The loader rebuilds the available actions from `preflopSizes` and the flats rule,
  exactly as the solver does.
  1. `open` (169 rows).
  2. Then, for each responder j = k+1 … n−1:
     - `vsJam[j]`
     - `vsRaise[j]`
     - `vs3bet[j]` (only if j has a 3-bet)
     - `vsResponderJam[j]`
     - `vs4bet[j]` (only if j has a 3-bet)
- **Layout within one infoset:** action-major (all stored classes' bytes for action 0, then action 1, …). Classes
  appear in index order 0..168. Columns that are mostly 0 / 200 compress better than interleaved rows.
- **Reach-sparse rule.** Both the builder and the loader decide it from already-decoded quantized bytes, so no flags
  are stored.
  - Rows always stored: `open`, `vsJam[j]`, `vsRaise[j]`. All 169 classes, because the responder's own reach is 1.
  - `vs3bet[j]` and `vsResponderJam[j]`: a row of opener class h is stored only if `q(open.raise[h]) > 0`.
  - `vs4bet[j]`: a row of class x is stored only if `q(vsRaise[j].raise[x]) > 0`.
  - A whole infoset is omitted when its opponent never gets there:
    - `vsJam[*]` when `q(open.allin) = 0` for every h;
    - `vsRaise[*]` and its descendants when `q(open.raise) = 0` for every h.
  - **Unstored rows are "unreached".** The loader fills them with the **pure best response** at that infoset, using
    the counterfactual values of a first evaluation pass. Ties go to the first action in order, so fold wins a tie.
    It then evaluates again (§8.4).
  - Filling a zero-own-reach row cannot change any reached EV or anyone else's strategy value. It only defines the EV
    of an action the class never takes, such as KK's "3-bet" when KK always jams, as "this action followed by the best
    continuation". The noise of barely trained later nodes no longer appears there, which partly answers the B-49
    note on untaken-action EVs.
  - On-demand solves keep the 1a output (average strategy everywhere); the difference only affects untaken actions.
- **Strategies only.** EVs are **not** shipped. They are recomputed per opener on load (§8.4).
- **Size estimate** (perf F-8 measurements, masked 9-max ≈ 9.3–10.8 KB gz):

| | Estimate |
|---|---|
| `ring` / `9max` file | ≈ 8–11 KB gz |
| `hu` file | ≈ 1 KB gz |
| Grid total | ≈ 0.8–1.2 MB gz, ≈ 3.2 MB raw |

**Fallback if a file is over 12 KB gz** (in this order; the developer records what was used):
1. Store `vs3bet` / `vsResponderJam` / `vs4bet` rows at 1/100 (one byte, values 0..100).
2. Split `ring` into `ring-a` (b = 1..4) and `ring-b` (b = 5..8).

### 8.3 Build script, determinism and staleness
**Code layout.**
- `src/lib/preflopGrid.ts` (runtime, worker and main thread; tree-shaken per bundle):
  - grid constants `PF_GRID = { opens, stacks, antes, tables }`;
  - `preflopGridRef(g, k): { file; kFile; shift } | null` (null = off grid);
  - `canonicalPreflop(g, k): { game; k; shift }`, which also gives the canonical LRU key;
  - `remapOpenerResult(res, n)`;
  - `decodeOpener(file, kFile)`: validates the header and the exact byte lengths, and returns strategies plus an
    unreached mask; it throws on any mismatch.
- `src/lib/preflopGridBuild.ts` (Node-only helpers, imported by the script and tests, never by the app):
  - `encodeOpener(res)` (quantize + reach-sparse);
  - `buildGridFile(m, spec)`;
  - `preflopFingerprint(m)`;
  - `gridIdOf(fingerprint)`;
  - a pure-TS 64-bit FNV-1a hash (no `node:crypto`, so `src` typechecks without Node types).
- `src/lib/preflopGridId.ts` (generated, committed): `PREFLOP_GRID_ID` (the directory, content hash) and
  `PREFLOP_GRID_FINGERPRINT` (the solver-side gridId in the headers), 10 hex each.
- `scripts/build-preflop.ts`:
  - run as `npm run build:preflop` = `node node_modules/vite-node/dist/cli.mjs scripts/build-preflop.ts`, the same
    runner as `qa/scripts/gen-nash-charts.ts`, because it imports the TS solver;
  - flags `--jobs N` (default `min(4, availableParallelism())`), `--only <name,…>`, `--check`.

**Solving.**
- Build target `PREFLOP_BUILD_TARGET = 0.001` bb, cap 4,000 iterations.
- After quantizing, the builder decodes its own output with the runtime loader and records `decodedExploitability`.
- If that is > `PREFLOP_TARGET` (0.002, the on-demand target), the sub-game is re-solved at half the target, down to
  0.00025. If it still fails, the build fails and names the sub-game.
- Rule: **shipped data is never less accurate than what the on-demand solver would show.**
- Any sub-game that hits the cap fails the build.

**Parallelism.** The orchestrator assigns whole files to N child processes (`vite-node … --shard i/N`). It uses
longest-processing-time-first ordering on a static cost estimate (responders × stack factor).
- `worker_threads` is not used because vite-node workers would need their own TS loader. Child processes give the same
  speed-up and follow the `xargs -P` precedent.
- Each file is built entirely inside one shard, so the output does not depend on N.

**Expected build time.**
- Perf F-9: 27 min single-thread before dedup and before alternating updates.
- With ×0.58 dedup and 1.3–2.5× fewer iterations: ≈ 7–12 min single-thread, **≈ 3–5 min with 4 jobs** on the QA
  container.
- Acceptance: ≤ 20 min with 4 jobs. The measured time goes in the PR and the bench `_doc`.

**Output steps.**
1. Shards write to `public/preflop/build.tmp/`.
2. When every expected file exists, the orchestrator hashes them (`gridContentId`) and deletes the other
   `public/preflop/*` directories.
3. It renames the tmp directory to that content id and writes `src/lib/preflopGridId.ts` (`PREFLOP_GRID_ID` = the
   content id, `PREFLOP_GRID_FINGERPRINT` = the gridId).
4. It prints:
   - a size table (raw and gz per file; max; totals);
   - the **sanity dashboard** (§8.6);
   - per-sub-game iterations and exploitability.
- Timing goes to stdout only, never into the files.

**Deterministic.** The solver is deterministic and the files contain no timestamps, so the same code yields
byte-identical files.

**Fingerprint, gridId and content id (staleness, immutable URLs).**
- `preflopFingerprint(m)` solves four fixed probe sub-games at a **fixed iteration count** (40, no target):
  - 6-max classic 0.125, open 2.2, 30bb, k = 2. This exercises n-dependent dead money, the 3-bet branch, the SRP and
    3BP share tables, and the 4-bet jam.
  - HU BB ante, open 2, 25bb.
  - 9-max BB ante, open 2, 40bb, k = 7: the SB opener (open + 1bb, one responder; QA P3-1b R-1).
  - 6-max no ante, open 2.5, 60bb, k = 1: deep stacks (3-bet sizes, SPR caps).
- It hashes their `freq` arrays rounded to 1e-6, together with the `ev` arrays rounded to 1e-6. Cost ≈ 0.3 s.
- `gridId = hash(fingerprint, PREFLOP_GRID_FORMAT, build target / cap / tightest re-solve target, PREFLOP_TARGET, the
  publishing thresholds (PREFLOP_REACH_EPS, PREFLOP_DISPLAY_EPS, sliver frequency / EV), quant, JSON of PF_GRID)`,
  truncated to 10 hex. It is written in every file header and committed as `PREFLOP_GRID_FINGERPRINT`.
- Any change to the solver, the realization constants, the sizes rule, the matrices, the grid, the build policy or the
  format changes the gridId.
- **The directory is named by content, not by gridId** (QA P3-1b R-4 / perf F-2): `PREFLOP_GRID_ID =
  gridContentId(files)`, 10 hex of a hash over every file's name and bytes. Any byte change (encoder, re-solve loop,
  a solver change the probes miss) therefore changes the URL, which is what makes `immutable` safe.
- `--only <names>` never writes into `public/preflop/`: it fails at once when the gridId no longer equals
  `PREFLOP_GRID_FINGERPRINT`, otherwise rebuilds the files in a tmp directory and fails if any differs byte-wise from
  the shipped one (a full build is then required). `--jobs` must be a positive integer; children's stats lines carry
  an `@@stats ` prefix and a malformed one is logged, not fatal; a failed build kills its shards and removes its tmp
  directory.

**CI check (in `npm test`, so in the required `build` job).** `tests/p3-grid.test.ts` recomputes the fingerprint and the
gridId and asserts:
- it equals `PREFLOP_GRID_FINGERPRINT`;
- `public/preflop/` contains exactly one directory, `PREFLOP_GRID_ID`, with the 189 expected names, and the content
  hash of its files equals that name;
- every header carries that gridId and format, every opener its checksum.

On failure the message is: "Solver / model changed: run `npm run build:preflop` (≈ 5 min, 4 jobs) and commit
public/preflop/ + src/lib/preflopGridId.ts". Regeneration is a manual developer step that CI enforces. CI never writes
data.

**Committed.** Yes.
- The files are static data served from the CDN, and the Vercel build must not run a 5–20 min solve.
- They are reproducible with one command.
- `.gitattributes`: `public/preflop/** -diff linguist-generated=true`.
- Each regeneration adds ≈ 3 MB raw to git history. This is acceptable; regenerations happen only on solver or model
  changes.

**Caching headers.** `vercel.json` gets `headers` for `/preflop/(.*)`: `Cache-Control: public, max-age=31536000,
immutable`. This is safe because the directory is the content hash of the files. Since the P3-1b QA fix the same header
covers Vite's content-hashed `/assets/(.*)` (perf F-7).

**Runtime staleness check.** A fetched file whose `format` ≠ 2 or `gridId` ≠ `PREFLOP_GRID_FINGERPRINT`, whose opener
`checksum` does not match its `data`, whose `iterations` is not a non-negative integer, whose `data` length does not
match the rebuilt infoset layout, or **whose decoded profile is above `PREFLOP_TARGET` for this solver** (QA P3-1b R-1:
catches a model change the probes miss and any larger corruption), is **not used**. The worker logs `console.warn` and
solves on demand (`gridNote: 'stale'`).

### 8.4 Loader (worker) and EV recompute
- **Lookup order** for a `preflop` request (the request shape is unchanged):
  1. Worker LRU (canonical key).
  2. `preflopGridRef(game, k)` non-null: shipped file.
  3. On-demand solve (1a path, canonical key).
- **File cache.**
  - `lru(32)` of `lazy(() => fetchGridJson(url))`, keyed by file name.
  - URL: `${import.meta.env.BASE_URL}preflop/${PREFLOP_GRID_ID}/${name}.json` (`preflopGridUrl(base, name, gridId?)`).
  - A failed fetch is not cached (the `lazy` retry rule).
  - **Timeout** (QA P3-1b R-2): `fetchGridJson` aborts after 8 s (`AbortSignal.timeout`), so a stalled connection
    falls back like a network error instead of holding the latest-only channel.
  - Network error, timeout, 5xx: fall back to the on-demand solve with `gridNote: 'fetch'`. After such a fallback the
    next request for the spot tries the grid again before serving the cached solve (T-4); the main thread does not
    keep answers with that note.
  - 4xx, a body that is not JSON (truncated, an HTML page from a proxy) and every decoder rejection:
    `gridNote: 'stale'` (QA P3-1b R-6 / T-6). The note is stored with the cached solve and survives worker-cache hits.
- **Prefetch.** After serving from a file, the worker fetches the other 6 stacks of the same (ante, table, open)
  family one after another in the background, **nearest stack first** (the slider moves one step at a time). It only
  fetches and parses JSON; decoding stays lazy. A newer prefetch stops the queue of an older family at its next file
  (generation counter, perf F-3).
  - Skipped when `navigator.connection?.saveData` is true.
  - At most ≈ 70 KB gz.
  - This makes stack switching instant after the first view.
- **Per-opener decode (F-9: never the whole file).** `evaluatePreflopProfile(m, game, k, strategies, unreached)` in
  `preflop.ts`:
  1. Builds the sub-game (the branch constants and share tables of the solver, refactored out of
     `solvePreflopOpener` into one internal `preflopSubgame(m, g, k)` shared by both paths).
  2. Sets the average profile.
  3. Runs `evaluate('avg')`.
  4. Fills unreached rows with best responses.
  5. Runs `evaluate('avg')` again.
  6. Computes exploitability and returns a `PreflopOpenerResult` with EVs. `iterations` and `target` come from the
     header; `exploitability` is the **decoded** profile's; `converged` = exploitability ≤ `PREFLOP_TARGET`.

  Then the remap (ring) and `preflopEquities` run as today. The result is cached in the worker LRU.
  - The refactor must keep `tests/p3-fix.test.ts` (golden output at a fixed iteration count) bit-identical.
  - The result goes through the same `publish` step as a live solve: the open-raise EVs below `PREFLOP_DISPLAY_EPS` own
    reach with the opener's best-response continuations, the vs-raise EVs with the responder's (QA P3-1b P-3).
  - Cost: share tables (2 per responder) plus 2 evaluation passes. Worst case: ring b = 8. Budget ≤ 30 ms in Node.
- **Response.** `PreflopSolution` gains `source: 'grid' | 'solve'` and `gridNote?: 'fetch' | 'stale'`. `ms` is the load
  + decode time for grid answers.
- **Off-grid settings** (BB ante ≠ 1, classic ≠ 0.125, open ∉ {2, 2.2, 2.5}, non-grid stack): on-demand solve as in 1a.

### 8.5 UI (PreflopStudy)
**Stack control — decision: snap + explicit solve.**
- Settings on the grid: the slider moves over the **7 grid stacks only**. It is `type=range`, 0..6 over
  `PF_QUICK_STACKS`, with `aria-valuetext` "25 bb". The quick buttons stay as they are.
  - Auto-solve debounce is **0 ms** on grid stacks: a load is ≤ ~30 ms, and the latest-only channel drops waiting
    requests.
  - Next to the slider is "Stack khác:" with a number input (15–60, step 1, `aria-label` "Stack khác (bb)") and a
    button **"Giải {S}bb"** (e.g. "Giải 27bb").
    - The button is disabled while the value is empty, out of range or a grid stack.
    - Pressing it sets the stack to S. The normal on-demand path then runs, with progress and Huỷ.
  - While S is off-grid, the stack label reads "Stack mỗi người: **27 bb** (giải trực tiếp)". The slider thumb sits at
    the nearest grid stack, and moving it returns to grid stacks.
  - Why snap rather than auto-solve: a drag across 15–60 would queue up to 2.4 s solves per step, while snapping keeps
    browsing instant and makes the cost of a custom stack explicit.
  - Why "Giải {S}bb" rather than "Giải chính xác": the shipped data is the same model at a tighter target, so calling
    the on-demand solve "chính xác" would imply that the grid is not.
- Settings off the grid: the 1a behaviour is unchanged (slider 15–60 step 1, debounced 250 ms auto-solve). A one-line
  `.pf-notice` reads: "Thiết lập này không có dữ liệu tính sẵn (có sẵn: open 2 / 2.2 / 2.5bb; BB ante 1bb, ante cổ
  điển 12.5% hoặc không ante; stack 15/20/25/30/40/50/60bb) — mỗi stack được giải khi chọn (vài giây)."

**Source indicator** `.pf-source`, a badge next to `.pf-approx` in the results title:

| State | Text | Tooltip / extra |
|---|---|---|
| Grid answer shown | **"Dữ liệu tính sẵn"** | "Giải trước bằng cùng solver và cùng mô hình xấp xỉ (exploitability ≤ 0.002 bb sau khi làm tròn), tần suất làm tròn 0.5%. Nhanh hơn; độ chính xác ngang giải trực tiếp." (QA P3-1b P-6: "không chính xác hơn" read as "inaccurate") |
| On-demand answer shown | **"Giải trực tiếp"** | "Giải ngay trên máy bạn cho thiết lập / stack này." |
| Waiting behind another solve | status "Đang chờ lượt giải trước…" + Huỷ | QA P3-1b R-3: `computeLatest` reports when a call is sent (`running.started`) |
| Busy, grid | status "Đang tải dữ liệu tính sẵn…"; Huỷ after 1.5 s | The load is sub-second; Huỷ restarts the worker, so it only appears for a slow load (R-2) |
| Busy, solve | status "Đang giải… i/cap vòng lặp" + Huỷ | As in 1a |

The badge has a fixed width and the status row keeps one button's height when idle, so a stack switch does not move
the title or the results (QA P3-1b T-7 / T-8). The slider's `aria-valuetext` names the real stack ("27 bb (giải trực
tiếp)") at an off-grid stack, and choosing the thumb's own notch there loads that grid stack (R-7 / T-3). The "Giải"
button stays disabled for a grid stack or an invalid value and shows why ("25bb có dữ liệu tính sẵn — chọn nút 25." /
"Nhập stack nguyên từ 15 đến 60bb."). Cell tooltips print whole percentages that sum to 100 per row (largest
remainder; "<1%" for a taken action below that, P-7). A facing node whose opener range is below 3% of hands (and not
"hiếm") shows "Range của {OPENER} rất hẹp ({x}% tay) — EV ở đây nhạy với làm tròn / hội tụ (±0.4bb); xem tần suất hơn là
EV." (P-5).

**Footer.**
- Grid: "Dữ liệu tính sẵn · exploitability {decoded, 4 dp} bb / lượt tới {OPENER} (sau làm tròn) · giải trước {iterations}
  vòng lặp".
- On-demand: as in 1a.

**Fallback notice** (`gridNote`), shown above the grid:
- fetch: "Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp."
- stale: "Dữ liệu tính sẵn không đọc được hoặc không khớp phiên bản solver — đã giải trực tiếp."

### 8.6 Validation
**Tests** (vitest; listed in BACKLOG "## Next").
- Shipped ≡ fresh solve within the quantization error, on sampled keys:
  - For every stored row: |decoded − fresh| ≤ 0.005.
  - For the Study nodes, every action with fresh frequency ≥ 0.05: |ΔEV| ≤ 0.05bb.
  - Decoded exploitability ≤ 0.002.
- The canonical remap is checked against a **non-canonical** fresh solve: 6-max served from `ring`.

**Sanity dashboard** (poker-critic idea 4). Part of `build-preflop --check`: it reads the shipped files, solves
nothing, and finishes in seconds. Tables:
- RFI % per position;
- BB defence (call / 3-bet / jam) vs every opener;
- SB vs BTN (3-bet + jam);
- reshove share over a 2bb open at 20 / 25 / 40 / 60bb.

These are given per ante × open × table at 25 and 40bb, plus a trend check:
- RFI no narrower with antes than without;
- BB defence vs 2.5bb ≤ vs 2bb + 1 pt;
- jam share of the RFI (jam % / RFI %, in points) non-increasing in stack (QA P3-1b P-8: it was the absolute jam %).

**Poker-critic validation report** (QA round, `qa/reports/P3-1b/poker-critic.md`).
- Uses the dashboard output against published MTT preflop references at 20–40bb. These are Tier B in
  docs/SOURCES.md: validation only, never copied into data or code.
- Covers RFI per position; BB defence vs BTN / CO; SB vs BTN; the effect of open size (2 vs 2.5) and of ante type (none
  / classic / BB ante); and spot checks of 6 / 9-max served from `ring`.
- **Blocking** only if a §5.4 band fails or a trend above is inverted by more than its tolerance.
- Every other deviation feeds B-47 / B-49 with numbers.

### 8.7 Budgets (restated in gzip terms; added to `bench/budgets.json` with a `_doc` reason)
| Bench id | Budget | Notes |
|---|---|---|
| `preflop.grid.file.max.gzip` (KB) | ≤ 12 | The largest of the 189 files (gzip −9 as Vercel / brotli is smaller). Fallback in §8.2 |
| `preflop.grid.total.gzip` (KB) | ≤ 1,500 | What the CDN stores. A user fetches 1 file + ≤ 6 prefetched |
| `preflop.grid.total.raw` (KB) | ≤ 4,000 | The repo footprint per generation (the old "≤ 4 MB raw" kept as a repo budget) |
| First-view download on a grid setting | ≤ 15 KB gz on top of 1a | 1 file ≤ 12 KB + loader code ≤ 3 KB gz (`bundle.preflopGrid.js` / growth of the worker chunks) |
| `preflop.grid.decode.ring.b8` (ms, Node) | ≤ 30 | `decodeOpener` + `evaluatePreflopProfile` (2 passes, BR fill, exploitability) + remap + `preflopEquities`, 9-max UTG-equivalent at 40bb |
| `app.study.preflop.first` (ms) | ≤ 500 (was 6,000) | Default spot (8-max BB ante, BTN RFI 25bb) is on the grid; chunks cold, file not cached. TBT ≤ 50 unchanged |
| `app.study.preflop.switchStack` (ms, new) | ≤ 150 | Click stack 40 after the first view + 1 s idle (prefetched) → title shows 40bb |
| `app.study.preflop.offGrid` (ms, new) | ≤ 4,000 | "Giải 27bb", BTN 8-max (on-demand 1a path; the 1a 8-max budget) |
| `bundle.preflop.js`, `bundle.PreflopStudy.js` | 1.15 × measured, with a reason | The sub-game refactor + profile evaluation; snap slider + badge. Main-thread `PreflopStudy` growth ≤ 1 KB gz |
| Build (`npm run build:preflop`, 4 jobs, QA container) | ≤ 20 min | Informational; measured value in the PR |

### 8.8 Developer notes (B-43 implementation, 2026-12-10)
- **Deviation from §8.2: `vsJam[j]` and `vsRaise[j]` always store all 169 rows**, also when the opener never jams /
  raises after rounding. A responder's counterfactual values are weighted by the opener's reach, so with zero reach every
  action is worth 0 and the best-response fill picks fold: the opener's untaken jam then looks like a free steal (decoded
  exploitability 2.36 bb on 9-max 40bb UTG, BB ante). Reach-sparsity stays for `vs3bet` / `vsResponderJam` (classes the
  opener raises) and `vs4bet` (classes j 3-bets), whose values are weighted by the other player's reach and stay
  meaningful. Cost: still within every size budget (below). No §8.2 size fallback was needed.
- Header: `solver` has no `buildCap` field (the schema above); the cap (4,000) is part of the gridId hash instead.
- `DecodedOpener.target` = header `solver.buildTarget`, reported as the answer's `target`; `converged` = decoded
  exploitability ≤ `PREFLOP_TARGET`.
- §8.6 EV comparison (AC 7): made on the facing nodes the Study view shows (opener frequency ≥ `RARE_NODE`, 0.1%).
  Below that the conditional EVs rest on a range of a few 0.5% steps or on no range at all (HU 40bb no ante: the
  0.2% open jam rounds to 0, so the served node has no reach and the UI shows "tình huống hiếm"). On every shown node
  the four AC 7 keys + 8-max no ante 40bb HJ are within 0.05bb.
- Speed-up kept in the solver: stretched equities are memoized per matrix and γ (`stretchedEquities`), which took the
  per-opener evaluation of a 9-max UTG profile from ~30 ms to ~10 ms; output bit-identical.
- **P-1 (QA dogfood 2026-12-10): best-response continuations.** The own-reach-weighted average kept the early uniform
  continuations of a class that stopped raising (BTN 25bb 54s called a reshove 35% at −4bb; its raise EV read −0.94bb
  instead of −0.34bb, 32o −2.11 instead of −0.66). The solver and `evaluatePreflopProfile` now publish the pure best
  response on every vs 3-bet / vs responder jam row whose own raise frequency is below `PREFLOP_REACH_EPS` = 0.005 and
  every vs 4-bet row below it in own 3-bet frequency (one grid step, so live solves and the grid agree), and recompute
  EVs and exploitability. Strategies of all other rows are unchanged; the golden fixture was regenerated deliberately.
- B-62: "Vì sao xấp xỉ?" gains a line on the reshove pressure of the one-responder tree (≈ 42% of BTN 25bb opens face an
  all-in vs ≈ 25–32% in published charts, so 98s–54s open less than offsuit Kx / Qx; fixed later by B-44 / B-47 / B-49).
  QA P3-1b P-1 corrected it: reshove pressure explains 20–25bb only; at every stack (also 40–60bb, where the reshove
  share is in or below the references) 87s–54s fold because the realization model has no playability term for suited
  connectors (B-49).
- Measured (QA container, Node 22, 4 jobs): build 120–148 s for 945 sub-games, byte-identical across job counts;
  grid `df9ff312dc`: 189 files, total 3,732 KB raw / 1,005 KB gzip −9, largest 11.1 KB gz (`pf-bb1-ring-o2-s30`); worst
  decoded exploitability 0.00089 bb, max 810 iterations, no re-solve at a tighter target. `--check` (sizes + dashboard
  + bands) ≈ 2 s. Main-thread `PreflopStudy` chunk: +0.94 KB gz for the grid UI, +0.19 KB gz for the B-62 copy.
- **QA P3-1b fixes (2026-12-10).**
  - P-4: the solver removes convergence slivers before publishing: a frequency < `PREFLOP_SLIVER_FREQ` (1%) on an
    action more than `PREFLOP_SLIVER_EV` (0.05bb) below the row's best is set to 0 and the row renormalized, then the
    best-response rows are re-published; a pass is kept only if the exploitability does not rise (up to 3 passes). It
    fell in every case measured (e.g. 9-max no ante 40bb UTG 0.0018 → 0.0011). The shipped grid is built from these
    solves, so live and shipped agree. Slivers on the grid's Study rows: 52,549 → 4,364 (counted with best-response
    continuations, `pc-P3b-star.mts`).
  - P-3: shown EVs use best-response continuations below `PREFLOP_DISPLAY_EPS` = 2% own reach (the published
    frequencies are unchanged): the open-raise EVs with the opener's vs 3-bet / vs responder jam rows, the vs-raise EVs
    with the responder's vs 4-bet rows, the opponents unchanged. On the grid, rows understated by > 0.05bb: 770 → 88
    (> 0.10bb: 181 → 14, max 0.38 → 0.23bb; the largest sit at exactly 2.0–3.0%). Measured alternatives: 2.5% gives
    58 / 10 / 0.21bb, 5% gives 15 / 0 / 0.095bb.
  - The golden fixture (`tests/fixtures/p3-preflop-golden.json`) was regenerated deliberately for P-3 / P-4 (the
    exploitability fell in all four cases); the push/fold parity test allows 0.025bb on push EVs (was 0.02: the purified
    solve moves the EV of a hand UTG never pushes by 0.002bb).
  - Grid `76e8e12981` (gridId `a9d53ec796`): 189 files, 3,695 KB raw / 880 KB gzip −9 (purification removed residue
    that did not compress), largest 9.7 KB gz (`pf-bb1-ring-o2-s30`); worst decoded exploitability 0.000873 bb, max 810
    iterations, no re-solve at a tighter target; built in 137 s with 4 jobs; trend checks 3159 / 3159, bands all pass at
    every stack.

### 8.9 Regeneration policy (perf F-5)
- Only the latest grid is in the tree (the builder deletes the other `public/preflop/*` directories and
  `tests/p3-grid.test.ts` enforces one directory).
- **One data commit per PR, built last**, after the code is final. If the grid must be rebuilt on the branch, replace
  the earlier data commit (non-interactive `git reset` + recommit) instead of stacking another: PRs are merged with a
  merge commit, so every data commit on a branch stays in `main`'s history (≈ 1 MB packed per generation).
- Regenerate only when CI says the gridId changed (or a format / policy change requires it); never commit exploratory
  grids. The data commit message carries the directory, the gridId and the sizes.
- Revisit when the cumulative grid history passes ≈ 25 MB packed (≈ 20 generations) or one generation passes ≈ 5 MB raw
  (e.g. an ICM / PKO or extra-stack extension): then build in GitHub Actions and publish per content id to object
  storage (Vercel Blob, R2 or Supabase Storage) with the id committed, or use an orphan `data` branch. CI and most
  clones are shallow, so only full clones grow meanwhile.

## 9. Batch 2 (B-44): 4-bet / 5-bet branches, Study after a raise, ICM / PKO

Status: 2a built (2026-12-22, this section); 2b ICM built (2026-12-23, §9.5); PKO deferred to per-seat stacks (B-48). Batch 2 is split like batch 1:
- **2a**: the tree after a 3-bet (4-bet to size, 5-bet jam), the stack-off mixture of called pots (§9.2), the Study
  nodes vs 3-bet / 3-bet shove / 4-bet / 4-bet shove / 5-bet shove, the regenerated grid (format 3). chipEV.
- **2b**: ICM and PKO terminal payoffs (§2.4), opener sub-games solved backward, the chipEV ↔ ICM comparison in Study.

### 9.1 Tree after a 3-bet
```
3-bet x_kj → k: fold | call (3-bet pot) | 4-bet y_kj (when available) | all-in (4-bet jam)
   4-bet y → j: fold | call (4-bet pot) | all-in (5-bet jam) → k: call (exact showdown) | fold
   all-in  → j: call (exact showdown) | fold                     (unchanged)
```
- Size `y = round05(2.2 × x)` when the opener is in position postflop (j = SB / BB), `2.5 × x` when he is out of
  position (j acts after him postflop). Available only when `y ≤ 0.4 × E` (E = effective live stack): with less behind,
  a 4-bet commits the stack and the jam is the 4-bet. 8-max BB ante, open 2bb: UTG vs an IP 3-bet (6bb) 4-bets 15bb
  from 38bb (and at 40bb vs the IP responders only); vs a blind's 3-bet (8bb) 17.5bb from ≈ 44bb. At ≤ 30bb the tree is
  the batch 1 tree.
- New infosets per responder j: `vs4betRaise[j]` (j vs the 4-bet to size: fold / call / allin; own reach = his 3-bet)
  and `vs5bet[j]` (k vs the 5-bet jam: fold / call; own reach = raise × 4-bet). `vs3bet[j]` gains `raise` (the 4-bet
  to size) between call and allin. Terminals `fourBetFold` (= `fourBetJamFold`: k wins the 3-bet), `fourBetPot`,
  `fiveBetFold` (j wins the 4-bet), `fiveBetShowdown` (= the other showdowns).
- `PreflopGame.fourBet: false` keeps the batch 1 tree (validation / golden tests only; part of `preflopKey`).
- Card removal, averaging (own reach), best-response publishing of rows below `PREFLOP_REACH_EPS`, sliver purification
  and the exploitability (the opener's best response through his vs-5-bet decision, the 3-bettor's through vs 4-bet
  and vs 4-bet jam) follow §3.1. `tests/b44-tree.test.ts` checks the conditional EVs of vs 3-bet / vs 4-bet / vs 5-bet
  against a brute-force evaluation of the published profile (HU and 6-max CO 60bb, 1e-6 bb).

### 9.2 Stack-off at low SPR (realization model revision)
The realized share of §2.1 is a share of the **current** pot: the chips behind are never at risk. That is right at SPR
≥ 3, wrong at SPR ≈ 1, where stacks almost always go in. With the 4-bet branch it decided the strategy: a called 4-bet
pot at 60bb (SPR ≈ 1.4) let the 3-bettor call 9bb for a share of a 32bb pot without ever risking the 45bb behind, so he
called 57% of his 3-bet range, value hands jammed instead of 4-betting, and the 4-bet to size was never used (0.0%).
Model: a called **3-bet or 4-bet** pot is a mixture (single-raised pots never: QA B-44a P-1, below). With weight `φ = clamp(1 − spr / commitSpr, 0, 1)` (`commitSpr = 3`, a new
`REALIZATION` constant, part of `preflopKey`) the hand is played all-in (exact all-in equity on the effective stacks,
the excess returned), with weight `1 − φ` it gets the realized share of the current pot:
```
final_A = live_A − invEff + σ_A · potEff        invEff = (1 − φ)·I + φ·E,  potEff = (1 − φ)·pot + φ·(2E + dead)
σ_A = ((1 − φ)·pot·share_A + φ·(2E + dead)·e) / potEff                       (σ_A + σ_B = 1; chips conserved)
```
φ by SPR: 0 at ≥ 3, 0.33 at 2, 0.54 at 1.4 (4-bet pot 60bb), 0.67 at 1, 1 at 0. Effects (8-max BB ante, open 2bb):
3-bet pots at 25–40bb (SPR ≈ 0.6–2) and 4-bet pots mostly all-in. UTG 60bb vs a BTN 3-bet: 4-bet to size 23.1%,
4-bet jam 2.8% (was 22% jam); the BTN folds 50.5% to the 4-bet (vs a BB 3-bet, 8 → 17.5bb: 4-bet 3.4%, jam 7.5%, QA
B-44a P-4). 25bb: small 3-bets rise (UTG+1 vs UTG 2.0 → 7.2%, jam 8.5 → 3.2%: QA P3-1a P-5 / P-3), the opener calls a
3-bet less (24 → 4%) and jams / folds more. `commitSpr: 0` switches it off (the goldens of `tests/p3-fix.test.ts` keep
the batch 1 model this way, so they still prove the refactors bit-identical).

**Single-raised pots are excluded** (`calledPot(…, stackOff = false)`, QA B-44a P-1). The first version applied φ to
SRPs too. At 15–18bb an SRP has SPR ≈ 2.2–2.7 (and the SB's SRP at 20bb ≈ 2.3), so φ > 0 there: the BB's whole stack
went in at raw preflop equity with weight φ, which double-counts the underdog's reverse implied odds (realization is
already net of the chips behind) and collapsed BB defence as stacks got shorter — the earlier claims "SRPs at ≥ 20bb
unchanged" and "RFI and BB defence move by < 1.5 points" were wrong. Measured (shipped grid / live solve, BB defence =
call + 3-bet + jam):

| Spot | with SRP stack-off | φ_SRP = 0 (shipped) |
|---|---|---|
| BB vs UTG, 15bb | 17.7% | 51.9% |
| BB vs BTN, 15bb | 41.1% | 69.4% |
| BB vs UTG / BTN, 18bb (live) | — / 49% | 41% / 68% |
| HU BB vs the min-raise, 12 / 15bb (live) | 65 / 68% | 84 / 80% |

These are §5.4 bands now (below 20bb: BB vs BTN in [55, 80]%, vs UTG ≥ 35%, HU ≥ 70%; `gridBandFailures`, and
`tests/b44a-fix.test.ts` at 15 / 18bb and HU 12 / 15bb).
Known bias: all-or-nothing — real stack-offs depend on the board and the hand (draws, overpairs); B-49 calibrates φ
with the other constants against our postflop solver.

### 9.3 Study nodes after a raise
`PreflopNodeKind` gains `vs3bet` ("Gặp 3-bet"), `vs3betJam` ("Gặp 3-bet shove"; result `vsResponderJam`), `vs4bet`
("Gặp 4-bet"; result `vs4betRaise`), `vs4betJam` ("Gặp 4-bet shove"; result `vs4bet`), `vs5bet` ("Gặp 5-bet shove").
- The hero of vs3bet / vs3betJam / vs5bet is the opener (UTG..SB); he picks the responder (the select is named by the villain's role
  at the node: "Người 3-bet" / "Người 3-bet shove" / "Người 5-bet shove"; "Người 4-bet" / "Người 4-bet shove" for the
  3-bettor hero, QA B-44a U-7; `PreflopChoice.villainFromBb`, default the BTN for an opener before it, else the BB). The hero of vs4bet /
  vs4betJam is the 3-bettor, who picks the opener as on the facing-open nodes. Same sub-game, same cache key.
- Summary shares are of the hands the hero brings to the node (his own reach: raise, raise × 4-bet, 3-bet), and the
  text states that base (QA B-44a U-6): "UTG đến đây với 19.1% số tay (open raise). Trong các tay đó: Defend 63.8% =
  Call 38.0% · 4-bet 23.0% · All-in 2.8% · Fold 36.2%"; parts that round to 0.0% are left out, "Defend X =" only heads
  two or more non-fold parts, "không có tay hỗn hợp" when no class is mixed. Classes below `PREFLOP_REACH_EPS` own
  reach are hatched with no action bars (`.pf-away`, legend "Không đến được", QA B-44a U-1 / U-2); their row is the
  best response, labelled "★ tốt nhất (giả định)" in the detail.
- After a raise, when the 3-bettor is not the BB (who alone may flat), a notice says that his 3-bet range is wider than
  real and that the later node inherits the bias (`noFlatLaterText`, QA B-44a P-3).
- Titles "UTG vs BTN 3-bet 6bb — 60bb — chipEV", "BTN vs UTG 4-bet 15bb — …", "UTG vs BTN 5-bet shove — …"; equity line
  "Equity vs range 3-bet của BTN" (the villain's range at the node, computed in the worker, `villainRanges`).
- A node the sub-game does not have (no small 3-bet, no 4-bet to size at this stack) shows why, right under the node
  choice, with a button to a node that exists for the same hero and villain (QA B-44a T-1 / T-2 / R-4 / P-5 / U-3): the
  villain's shove node, or the hero's own all-in column ("Gặp open raise" for a 3-bettor without a small 3-bet, "Gặp
  3-bet" for an opener without a 4-bet to size). Rare: the villain's range < 0.1% of hands or the hero's reach < 0.1%.
  The "range rất hẹp" note uses 3% on the first facing nodes and `PF_NARROW_LATER` = 1% after a raise (QA B-44a R-3:
  deeper ranges are narrow by nature).
- The push/fold link is offered on RFI and vs open shove only. "Vì sao xấp xỉ?" describes the 4-bet / 5-bet tree and
  the stack-off mixture instead of the batch 1 truncation.
- The Ranges import keeps the three first-decision nodes (B-81 list); the later nodes can be added with B-45.

### 9.4 Grid (format 3) and validation
- `PREFLOP_GRID_FORMAT = 3`: per responder, after `vs4bet`: `vs4betRaise` (rows of the classes j 3-bets) and `vs5bet`
  (rows of the classes k raises and 4-bets), only when the 4-bet to size exists. Same quantization and reach rules.
- Regenerated after the QA B-44a fixes (grid `7c5365a791`): 945 sub-games in 4 min 41 s (4 jobs); largest file
  11.8 KB gz (budget 12), 964.5 KB gz total, every §5.4 band passes (the new short-stack bands included), decoded
  exploitability ≤ 0.001 bb everywhere, trend checks 3159 / 3159. The first B-44a grid had 3147 / 3159: the SB
  opener's jam share of its RFI rose 20 → 25bb (19 → 28% with a BB ante). That was not a realization effect but the
  SRP stack-off bug (QA B-44a P-2): the BB folded 9–12 points more vs the SB min-raise at 15–22bb, which made the
  min-raise a better steal than the jam. With φ_SRP = 0 the SB jam share falls steadily (8-max BB ante: 82 / 59 / 46 /
  35 / 28 / 10% at 15 / 18 / 20 / 22 / 25 / 30bb), and the SB opener's jam-share trend is **blocking** again in
  `build-preflop` (`gridDashboard().blocking`).
- The fingerprint probes gained a short-stack SRP (8-max 15bb UTG): none of the earlier probes reached an SRP below
  SPR 3, so the SRP change had left the fingerprint unchanged.
- Unstored rows decode as pure fold before the best-response fill, and the opener's vs 3-bet fill values the 4-bet
  with the best continuation at vs 5-bet (QA B-44a R-1: on the grid path 422 of 111,848 unstored vs 3-bet rows were not
  the best response).
- `tests/p3-grid.test.ts` AC 2 now compares EVs only on facing nodes whose opener range is ≥ `PF_NARROW_RANGE` (the
  ones the view presents as stable): the SB's 0.29% open-jam range at 6-max 40bb moved the BB's call EVs by 0.17bb
  between the grid and a fresh solve (frequencies still within 0.005).

### 9.5 Batch 2b: ICM (built 2026-12-23, QA fixes B-44b) and PKO (deferred)
- **Payoffs.** `preflopSubgame(m, g, k, { payoff, foldValue })` takes a `PreflopPayoff` (`util(stacks, winner?, loser?)`
  → utility per seat, `linear`). chipEV is `CHIP_EV_PAYOFF` (the stacks); ICM is `preflopIcmPayoff(icmGame)`
  (lib/preflopIcm.ts) = push/fold's `gameUtility` (ICM equity of the final stacks, cached by stack multiset) divided by
  the table's `chipValue` (prize-pool share of an average bb), so every EV, margin and exploitability stays in bb
  (bb-equivalents under ICM; the Study labels them "bb tương đương").
- **ICM situation.** `preflopIcmGame(settings, stack)`: the payouts, players left and field of the tournament settings
  (as push/fold ICM). Only the table is uniform (every seat = the stack on screen); the other tables (the field) use
  the stage's average stack (`settings.avgStackBb`), so a 20bb table can be short against the field. The Study names
  the situation on every ICM answer (stage, players left, table stack, field stack).
- **Called pots as lotteries.** Each terminal is linear in the called-pot share σ and the all-in win / tie
  probabilities, per seat p: `u_p = c0 + cS·share + cW·win + cT·tie` with `c0 = (1−φ)·uB + φ·sd_lose`,
  `cS = (1−φ)(uA − uB)`, `cW = φ(sd_win − sd_lose)`, `cT = φ(sd_tie − sd_lose)` (φ: the stack-off part, §9.2; uA / uB:
  the opener wins / loses the realized pot). With linear payoffs the all-in part folds into the σ table as before
  (no win / tie sums, chipEV speed unchanged: ≈ parity per iteration with B-44a). The loops are shared; only the
  per-branch constants are utilities. Terminals that cannot happen (no 3-bet, no 4-bet to size, no raise) get zero
  constants instead of utilities (QA B-44b F-3: −15–18% on 30bb 9-max ICM requests, byte-identical output).
- **ICM single-raised pots (QA B-44b P-1).** chipEV keeps φ = 0 for a called single-raised pot (QA B-44a P-1: the
  realized share already nets out the chips behind). Under ICM that left a called SRP with no bust risk, so flats and
  min-raises looked too cheap: the BB defended *wider* under ICM than in chipEV at final tables (9-max FT 15bb vs BTN
  70.3 → 74.0%), and the SB min-raised instead of jamming. Non-linear payoffs only, an SRP now has a stack-off part with
  the 3-bet pots' weight φ = clamp(1 − spr / commitSpr, 0, 1) (commitSpr 3: SPR 1 ≈ 67%, 2 ≈ 33%, ≥ 3: 0) in which k
  wins the all-in pot with `p' = (s·pot + E − inv) / potAI` — the same mean chips as the realized share s, so chipEV
  is unchanged by construction (only the variance, i.e. the bust risk, is added). Linear in s, no win / tie sums:
  `c0 = (1−φ)·uB + φ·(sd_lose + (E−inv)/potAI·(sd_win − sd_lose))`, `cS = (1−φ)(uA − uB) + φ·pot/potAI·(sd_win − sd_lose)`.
  The chipEV path is untouched (grid fingerprint and files unchanged). A separate, larger threshold for SRPs
  (commitSpr 4, so 20bb SRPs would be affected) was measured and rejected: with the two-point all-in lottery (the
  high-variance end) the BB flatted 0–5% at the 15bb final table. Known limit: at ≥ 20bb (SPR ≥ 3) SRPs still carry no
  stack risk under ICM, so ICM BB calling and small-open ranges at 20–30bb may stay slightly wide (stated in
  "Vì sao xấp xỉ?"). Regression: tests/b44b-fix.test.ts (BB total defence does not rise under ICM at the FT, 15bb vs
  BTN and 20bb vs SB); winner-take-all at 15bb exercises the SRP stack-off at < 1e-8 (tests/b44b-icm.test.ts).
- **Fold values.** A responder who folds gets the utility of the terminal the hand then reaches (later responders'
  continuations, computed backward over the responders inside the sub-game; chipEV: his folded stack as before). The
  continuations depend on the opener's class only: a responder's own cards are not removed from the later
  responders' ranges (the same independence approximation as the reach weights; QA B-44b R-6, size unmeasured, a
  per-(h, x) version would cost ≈ N times more). A responder hand that cannot reach its node gets the steal utility as
  every action's EV (EV vs fold 0, shown greyed out): with no reaching opener hand there is no continuation to use (QA
  B-44b P-7, cosmetic).
  The opener's fold value is the value of the sub-game "folded to k + 1": `preflopFoldValue` walks back from the BB
  walk through openers n − 2 … k + 1 with `preflopSeatValues` (each seat's value of a sub-game under a profile).
  - **Full chain for the last openers (QA B-44b P-2).** When at most `PF_ICM_FULL_CHAIN_MAX` = 2 openers act after k
    (CO, BTN, SB), those later openers are ICM-solved too: their own `getIcm` answers form the chain (exact within the
    model; the rule is monotone, so their answers are full-chain as well and are cached on the way).
  - **Earlier openers: later openers play chipEV** (the shipped grid), evaluated under ICM payoffs: one request = one
    ICM solve instead of a full backward chain (≈ 8 solves at 9-max: 9-max FT 30bb UTG 4.4 s instead of 0.9 s). Bias,
    measured against the full chain (poker-critic B-44b): later openers playing chipEV are too loose under ICM, so the
    folded seats gain from their confrontations, the opener's fold value is too high and **his ICM range comes out
    slightly too tight**: ≤ 1 point of opening frequency on the bubble, up to ≈ 4 points at final tables ≤ 20bb. The
    Study says so on those answers. The chain's values for seats other than k are not used (only `foldValue[k]`).
  - **Cache (QA B-44b R-3).** Fold values are cached per (game, ICM game, chain kind): `chains` LRU(8) in
    preflopService, n floats per opener; the chain starts at the deepest cached opener, so walking UTG → UTG+1 → … on
    one table pays the chain once.
- **Exactness checks (tests/b44b-icm.test.ts).** Winner-take-all ICM (one prize, no field) reproduces the chipEV solve
  at a fixed 200 iterations to < 1e-8 in strategies and EVs of every node (QA B-44b R-5), at 6-max 20bb, 15bb (SRP
  stack-off) and 60bb (4-bet to size, stack-off mixtures); the chipEV chain conserves chips and reproduces the default
  solve exactly; on a 6-max bubble at 20bb the BB calls an open jam ≈ 6% vs ≈ 27% in chipEV and the BTN jams ≈ 24% vs
  ≈ 2.5%. With equal stacks both players risk the same bust (the same bubble factor), but only the shover has fold
  equity, so the caller's required equity rises far more — as in push/fold ICM.
- **Request.** Worker `{ kind: 'preflop', game, opener, icm }` → `preflopService.getIcm`: solved at the table size
  (folded seats keep their chips under ICM, so no canonical ring game), later openers from `get` (grid on grid
  settings) or `getIcm` (full chain), payoffs cached per ICM game (stacks, antes, payouts, field) so the openers of one
  table share ICM evaluations; the answer carries `icm.chipEv` (the chipEV answer of the spot), `icm.chain`. Study offers ICM on grid settings and stacks only (off-grid every later
  opener would be a chipEV solve first). A grid file that cannot be used fails the ICM request at once with a clear
  message (`ICM_GRID_FAILED`) instead of several silent chipEV solves (QA B-44b R-4).
- **Cost (perf B-44b, QA container, 1,000 runners, freezeout; budgets `preflop.icm.*` in bench/budgets.json).** A
  whole 9-max table needs only ≈ 29 distinct ICM evaluations (a UTG request: 23 after F-3 at 30bb; BTN ≈ 19, SB 10);
  the opener's own sub-game adds none after the chain. Per evaluation (measured before B-18; since then ≈ 1 ms or less after
  one field grid per solve, always exact): 60–90 ms in the bubble region, ≈ 0.1 ms at final tables. ICM CFR
  iterations cost 3–46% more than chipEV's at similar counts. Measured after the fixes: 9-max nearBubble 60bb UTG
  4.7 s (budget 8 s), next opener 1.35 s (2.2 s), bubble 30bb UTG 3.0 s (5.5 s), BTN 2.2 s with the full chain (3.6 s),
  final table 30bb UTG 0.9 s (1.4 s); CO (full chain over BTN and SB) 2.8 s at the 30bb bubble, 3.7 s nearBubble 60bb.
- **Study.** "Mô hình" fieldset: chipEV / ICM (so sánh với chipEV); ICM is disabled with the reason tied to the radio
  (no payouts, satellite with everyone seated, off-grid stack: "chọn 15, 20, … hoặc 60bb"). A chosen ICM is kept
  where it does not apply (chipEV shown, with "Đang hiển thị chipEV; ICM bật lại khi áp dụng được.") and the chipEV
  radio always stores chipEV. The ICM answer names its situation and approximations, shows a line "chipEV → ICM:
  Call 47.3% → 61.2% (+13.9 điểm %) · … · Fold … · N loại tay đổi ≥ 20% (◥ ở góc ô)" (plays first, the change in points
  from 5 points; after the hero's own action it notes that each model's % is of its own reaching range; a chipEV node
  never or rarely reached says so instead of percentages), flags the classes whose mix moved ≥ `PF_ICM_MOVED` (total
  variation) with a corner mark drawn above the bars, and adds "Tần suất chipEV" to the hand detail.
- **PKO: deferred.** With uniform stacks every all-in busts someone, which the product rule already turns off for
  push/fold (`stackChoice`: uniform stacks + PKO = off, QA B-3 P-2 / B-61). `PreflopPayoff.util` already takes
  winner / loser (bounty on a bust) — PKO preflop comes with per-seat stacks (B-48).
- **Not done.** Full backward ICM chain for the earlier openers (an option, or by default now that ICM
  evaluations are cheap, B-18); cooperative cancel + chain progress (F-6); warm start from the chipEV answer (F-7);
  ICM answers in the drills (B-45).

## 10. SB limp (B-46, built 2026-12-25)

`PreflopGame.sbLimp` (from `open.sb`; ignored for every opener but the SB, heads-up the button):
```
SB: fold | limp 1bb | raise o | all-in
  limp → BB: check   → POSTFLOP (limped pot, realization model)      [terminal]
             raise z → SB: fold | call → POSTFLOP | all-in → BB: call | fold
             all-in  → SB: call | fold
```
- **Sizes.** z = 3bb (`ISO_IP`), 3.5bb heads-up where the BB is out of position (`ISO_OOP`); only when z ≤ a third of the
  effective stack. No small limp-raise, no second size.
- **Pots.** Limped and raised-limp pots use the realization model of single-raised pots (no stack-off mixture in chipEV; the
  low-SPR one with ICM). All-ins are exact. ICM works as in §9.5: the limp also moves the fold values of the earlier openers.
- **Actions.** `call` is every passive action: limp first in, check behind the limp. That node (`vsLimp`) has no fold, so its
  EVs are relative to the check (`PreflopReport.base`). Nodes: `vsLimp`, `vsIso`, `vsLimpJam`, `vsLimpRaise`.
- **Grid (format 4).** Every file has one more opener entry, flagged `limp: true` (1,134 sub-games; 4.4 MB raw, 1.15 MB gzip).
  The 945 raise-only entries are byte-identical to format 3, so the solved flops of the bots stay valid.
- **Results** (BB ante, 15–60bb). The SB folds 15–19% instead of 35–40% (heads-up 7–14% instead of 20–30%), limps 39–62% and
  gains 0.04–0.10bb a hand.
- **Known limits.** (1) Speculative hands (22–66, suited connectors) are undervalued after the flop, so both the SB and the BB
  behind a limp jam them too deep: 15–30bb, heads-up up to 50bb (76s at 40bb: +0.11bb over the check). (2) Many hands are
  near ties: limp / raise for the SB, check / raise for the BB (72o raises for +0.02bb). The Study panel and the drill notes say
  both; the drill does not deal the jams of (1) from 25bb, nor BB hands whose check and best raise are within 0.05bb
  (`limpArtefact`). The cure is B-49.
- **Hand histories.** From 13bb the SB first in and the BB behind an SB limp are graded with this tree; a BB raise only when it
  is 2.5–4bb (heads-up 4.5bb) and about a third of the stack at most. Not yet: the limper's second decision.
