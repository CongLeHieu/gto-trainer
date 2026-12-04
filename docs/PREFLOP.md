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

### 2.1 Equity-realization factors (our assumptions)
When a raise is called (single-raised pot, SRP) or a 3-bet is called (3-bet pot, 3BP) the hand is not played out;
each player gets a share of the pot from all-in equity adjusted by a realization factor.

For players A (holding class h) and B (class x), all-in equity `e = eq(h, x)` (ties count half; shipped matrix):
```
pot    = 2·I + dead          I = each player's total preflop investment (o_k or x_kj, blinds included)
                             dead = every ante posted + the blinds of the seats that folded
behind = E_AB − I            (E = effective live stack)
spr    = behind / pot
depth  = clamp((spr − SPR_NONE) / (SPR_FULL − SPR_NONE), 0, 1)        SPR_NONE = 1, SPR_FULL = 6
r_A    = 1 + depth · (R_role(A) − 1 + δ(h))                            R_IP = 1.05, R_OOP = 0.88
δ(h)   = +0.02 pair, +0.04 suited, −0.03 offsuit
shareA = e·r_A / (e·r_A + (1 − e)·r_B)        (e = 0 or 1: shareA = e)
final_A = live_A − I + shareA · pot,   final_B = live_B − I + (1 − shareA) · pot
```
Folded seats end with `live − blind`. Chips are conserved exactly (Σ finals = Σ stacks; test §5.2).
Properties: `r_A = r_B ⇒ share = e`; `share(e, rA, rB) + share(1 − e, rB, rA) = 1`; low SPR (3-bet pots at 15–25bb)
→ realization → 1 (close to all-in equity), deep SRP → full IP edge (at e = 0.5: IP share 0.544 with δ = 0).

All constants live in one exported object `REALIZATION` in `src/lib/preflop.ts` with this comment block; the game may
override them (tests set `ip = oop = 1, δ = 0` to switch the model off).

**Where the numbers come from (validation-only, docs/SOURCES.md Tier B).** They are **our own round-number
assumptions**, not copied from any chart or database. The concept and order of magnitude are the commonly published
ones: equity realization as defined in the poker-theory literature (e.g. W. Tipton, *Expert Heads Up No-Limit Hold'em*;
M. Janda, *Applications of No-Limit Hold'em*) and public training-site articles on equity realization, which describe
in-position ranges realizing roughly their equity or more (≈ 95–110%) and out-of-position ranges clearly less
(≈ 70–90%, lowest for weak offsuit hands), suited / paired hands realizing better than offsuit ones, and realization
approaching 100% as SPR falls. The poker-critic checks the resulting ranges against published references (§5.4); the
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
- Regret matching+ with N actions, simultaneous updates, counterfactual values weighted by the opponents' reach (chance
  = combo-pair weights, the earlier responders' folds, the other player's strategy).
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
vs the same opener). The preflop view adds what push/fold cannot show: the min-raise option, flat calls, small 3-bets.

### 4.6 Honest labels (Vietnamese copy)
- Title `h3.pf-title`: "{HERO} mở bài — {S}bb — chipEV", "{HERO} vs {OPENER} open {o}bb — {S}bb — chipEV",
  "{HERO} vs {OPENER} all-in — {S}bb — chipEV", followed by the badge `.pf-approx` "xấp xỉ" (tooltip: first sentence
  of the panel below).
- Collapsible panel "Vì sao xấp xỉ?" (open the first time, state remembered in the module store):
  "Sau flop không được giải mà ước lượng bằng hệ số hiện thực hoá equity: người có vị trí nhận 105% equity, không vị
  trí 88% (±2–4% theo loại tay: đôi, đồng chất, khác chất), tiến dần về 100% khi SPR thấp. Các nhánh all-in tính chính
  xác. Mô hình một người theo: người đầu tiên call / 3-bet kết thúc lượt, người sau fold (không squeeze, không pot
  nhiều người) — call nguội vì vậy hơi rộng. Sau 3-bet, người open chỉ có fold / call / all-in. Chỉ chipEV. Solver
  postflop thật: Giai đoạn 4."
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
0.01bb.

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
**Known gap (B-42 implementation):** the BB defends ≈ 100% vs any 2bb open at 25–60bb (the band asks ≤ 85%): with the
§2.1 factors the BB's 1bb call into a pot with the dead SB + ante is +EV for every class (72o vs the BTN range: share
≈ 0.28 vs 0.18 needed), whatever the role constants (OOP 0.7–0.88 and SPR_FULL 4 tried: still ≈ 100%). Fixing it needs
realization that falls with equity (weak offsuit hands OOP realize ≈ 50–60%), i.e. B-49. The test is `it.fails` so it
turns red once the model is recalibrated.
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
export interface RealizationModel { ip: number; oop: number; pair: number; suited: number; offsuit: number; sprNone: number; sprFull: number }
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

## 8. Batch 1b outline (B-43)
- `scripts/build-preflop.mjs`: solves the standard grid (§3.2) in Node `worker_threads`, target 0.001 bb, writes one
  file per (table, ante, open, stack) to `src/lib/preflop-charts/` with metadata {solver version, settings,
  exploitability per opener, realization constants}; strategies quantized to 1/200 (one byte per action-1 per class,
  base64), EVs **not** shipped (recomputed by one evaluation pass on load, ≤ 20 ms).
- Lazy loader like `shippedCharts.ts`; lookup order shipped file → worker LRU → on-demand solve. Stack slider snaps to
  the grid stacks when the setting is standard, with "Giải stack khác" for other stacks.
- Tests: decoded file ≡ fresh solve within 0.005 per frequency; every file's exploitability ≤ 0.001 bb per opener.
- Poker-critic validation report against published references (§5.4).
- Budgets: per file ≤ 12 KB gz, grid ≤ 4 MB raw; `app.study.preflop.first` ≤ 500 ms on a shipped setting.
