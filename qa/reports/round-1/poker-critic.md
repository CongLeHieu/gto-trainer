# Poker-critic report, round-1 (full baseline)

Scope: evaluator, equity, range notation, RFI presets, HU push/fold solver, trainer pedagogy, terminology and UX (including the Vietnamese UI text).
Verification scripts are in `qa/scripts/pc-*.ts`. They are plain `.ts` files, not `*.test.ts`, so `npm test` does not pick them up. Run one with `npx vite-node qa/scripts/<file>.ts`.

| Script | What it checks |
|---|---|
| `pc-evaluator.ts` | Compares the evaluator with an independent brute-force best-5-of-N reference, plus hand-built edge cases |
| `pc-equity.ts` | Compares Monte Carlo equity with exact board enumeration and published numbers, and checks card-removal weighting |
| `pc-ranges.ts` | Feeds the range parser the inputs a player would type |
| `pc-presets.ts` | RFI range sizes, holes, position monotonicity, SB vs BTN |
| `pc-pushfold.ts` | Matrix noise, exploitability, convergence, and spot hands at 2/5/10/15/20/30bb |
| `pc-misc.ts` | Boundary-hand flips caused by matrix noise, and the trainer's spot-difficulty mix |

## Verified correct (no findings)

- **Evaluator (pass).** I compared 120,000 random and biased 5-, 6- and 7-card hand pairs with the brute-force reference. There were **0 ordering mismatches and 0 category mismatches**, and every category was exercised (119 straight flushes, 464 quads). All 13 hand-built edge cases pass:
  - wheel < 6-high straight;
  - steel wheel < K-high straight flush, and steel wheel > quads;
  - two trips evaluate as a full house (AAA99);
  - three pairs use the best kicker (KKQQ+A > KKQQ+3, and KKQQ33 = KKQQ22+3);
  - a 7-card flush beats a straight and keeps its top 5 cards;
  - a quads kicker is used.
- **Equity (pass).**

  | Matchup | Measured | Reference |
  |---|---|---|
  | AhAd vs KsKc | exact 81.26%, Monte Carlo 81.17% | 81.9% for AA vs KK on average over suits |
  | AsKs vs QhQd | exact 46.21% | ≈46% |
  | 7h2c vs AsAd | exact 12.58% | n/a |
  | AA vs random | 85.31% | 85.2% |
  | AKs vs QQ (ranges) | 45.86% | ≈46% |
  | 72o vs AA (ranges) | 11.80% | ≈12% |
  | AsKs vs QhQd on Qs7s2d | Monte Carlo 25.53% | exact 25.56% |

  - **Card removal is handled correctly.** AsAh vs {AA, AKs}: Monte Carlo gives 75.16%, the correct combo-weighted value is 75.24%, and the naive class-weighted value would be 68.93%.
  - **Weights are handled correctly.** KhKd vs {AA:0.5, QQ}: Monte Carlo gives 60.69%, the exact combo average is 60.64%.
  - Rejection sampling over the joint deal is unbiased.
- **Push/fold model and EV accounting (pass).**
  - SB fold = −0.5. SB shove and BB fold = +1. Called = eq·2S − S. BB call is compared with −1. All EVs are relative to stacks before the blinds are posted.
  - At 10bb the solver gives SB shove 58.4% and BB call 37.3% (accurate matrix, 5000 iterations). This matches the commonly cited HU Nash 10bb figures of about 58% shove and 37% call.
  - At 2bb, 72o and 32o fold. This is correct under the model: shove EV = 0.35·4 − 2 = −0.6, which is worse than folding at −0.5.
  - The fictitious-play logic is correct, and exploitability goes to about 0 with more iterations.

## Findings

### P-1 (major): range dash notation for suited and offsuit hands always fails

- **Evidence (`pc-ranges.ts`).** `A5s-A2s`, `A2s-A5s`, `KJs-KTs`, `KTo-K7o` and `K2s-K5s` all return `Cannot parse token`. Pair dashes (`55-88`) work.
- **Cause.** `tok.toUpperCase()` turns `A5s-A2s` into `A5S-A2S`. The `/S$/` replacement then lowercases only the *last* S, which gives `A5S-A2s`. The `([so])` group in the dash regex never matches the uppercase S in the middle.
- **Impact.** This is the most common way players write suited-ace and offsuit-king bands, and the placeholder in the Import box implies standard syntax.
- **Fix.** Normalise with `tok.toUpperCase().replace(/[SO]/g, (c) => c.toLowerCase())`. S and O are never rank characters, so this is safe. Add tests for `A5s-A2s`, `KTo-K7o` and `k5s-k2s`.

### P-2 (minor): frequency weights are not validated

- **Evidence.**
  - `A5s:1.5` stores 1.5, so `rangePercent` counts 0.45% instead of 0.30%.
  - `A5s:-1` gives −0.30%.
  - `A5s:` silently becomes 0, because `Number('') === 0`.
  - `A5s:50%` is rejected.
- **Fix.**
  - Reject an empty value and any value outside [0, 1].
  - Accept `50%`, and arguably a bare `50`, as 0.5.
  - Note that `rangeToString` rounds to 2 decimals, so `0.333` round-trips as `0.33`. That is acceptable, but document it.

### P-3 (minor): common syntaxes are rejected or silently misread

- **Rejected:**
  - `[50]A5s[/50]` (GTO+ and Flopzilla export format);
  - `random` or `any`;
  - specific combos such as `AhKh` inside a range;
  - `A5s - A2s` with spaces around the dash, which is split into three tokens;
  - `;` as a separator;
  - `KQ+`.
- **Silently misread:** `AKs+` equals plain `AKs` (harmless), and `22-AA` works.
- **Fix.** Support at least specific combos, `random`, and whitespace around `-`. Give a clearer error message for the bracket format.

### P-4 (major): push/fold equity matrix noise flips boundary hands

- **Measurement.** The UI's matrix uses 400 samples per class pair. Against a 4000-sample matrix:
  - the RMS equity error is **2.4pp** and the maximum is **10pp**;
  - 72o vs AA = 9.0% in the 400-sample matrix vs 11.6% in the 4000-sample matrix, and AA vs KK = 82.6% vs 81.3%.
- **Flipped hands (`pc-misc.ts`).** Each pair is the UI value (400-sample matrix, 500 iterations) followed by the accurate value:

  | Stack | Flipped hands |
  |---|---|
  | 5bb | 65o push 0.84 → 0; 65s call 0.62 → 0.07 |
  | 10bb | 97o push 0.12 → 0.99; Q8o call 0.5 → 0 |
  | 15bb | Q3s 0.79 → 0; J4s 0.91 → 0; 85s 0 → 0.99; 22 call 0.06 → 1 |
  | 20bb | Q4s 0.67 → 0; 98o 0.32 → 0.99; 54s 0.02 → 0.98 |

  Range percentages shift by up to 0.9pp.
- **Context.** Exploitability is still small, at most 0.0035 bb per hand. However, these boundary hands are exactly what students memorise from charts.
- **Fix.** Precompute an exact (or 20k+ sample) 169×169 preflop equity matrix offline and ship it as static JSON, which is about 115 KB as a Float32 array. That removes both the noise and the start-up build time. A cheaper alternative is to raise the sample count to ≥3000 and cache the matrix in IndexedDB.

### P-5 (major): fictitious-play artefacts appear as fake mixed strategies

- **Measurement.** With the UI's 500 iterations, 11–18 cells are fractional, for example `J3s:0.72`, `T3s:0.17`, `Q6o:0.29` and `84s:0.19` at 10bb.
- **Why it matters.** HU push/fold Nash is essentially pure, with 0–2 genuinely mixed hands. With 5000 iterations (about 1s) the count drops to 1–3. The grid draws these cells as partial fills, so a student would read them as real mixing.
- **Fix.** Use about 5000 iterations (or CFR+). Optionally round cells above 0.9 or below 0.1 to pure, and show a "≈ indifferent" marker instead of a percentage.

### P-6 (major): the stack slider goes to 30bb with no warning that push/fold is a model restriction, and there is no ante option

- **Evidence.** The SB shove range at 30bb is 33%, with an SB EV of −0.27bb. That is a valid answer to the restricted game, but real HU play at 20–30bb uses min-raise and limp strategies, and pure shove/fold gives up a lot of EV. Most published HU Nash charts stop at 20bb. All solves are also ante-free, so MTT students cannot use them directly.
- **Fix.**
  - Cap the slider at 20bb, or add a warning above about 15bb, such as "push/fold chỉ là xấp xỉ hợp lý ≤ 15bb" (push/fold is only a reasonable approximation up to 15bb).
  - Add an `ante` parameter. The change is trivial: the dead money in the pot changes the fold and steal payoffs.
- **Related.** The SB EV label "so với stack trước khi post blind" (relative to the stack before posting the blind) is correct, but students would find it easier to read as "EV so với fold ngay (−0.5bb)" (EV relative to folding immediately, −0.5bb), or as EV per hand averaged over both seats.

### P-7 (major): the SB preset assumes raise-or-fold, but neither the trainer nor the ranges page says so, and no open size is stated

- **Evidence.** The SB preset is 48.1%, almost identical to BTN's 48.6%. The two ranges differ in only 9 cells: SB drops Q2s, J4s, 42s, 97o and 76o, and adds K6o and K7o. The trainer offers only Raise and Fold.
- **Why it matters.** Modern 100bb solver SB strategies mix limps heavily. A raise-only SB range is a legitimate simplification, but it must be labelled as one, and the open size matters (SB opens usually 3bb, others 2–2.5bb).
- **Fix.**
  - Add a note to the trainer and preset text: "SB: chiến lược raise-or-fold (không limp), open 3bb; các vị trí khác open 2.5bb" (SB: raise-or-fold strategy, no limping, 3bb open; other positions open 2.5bb).
  - Alternatively, add a Limp button with a limp-mix SB preset.

### P-8 (minor): presets are on the loose side compared with commonly published 6-max 100bb ranges

- **Measured sizes.** UTG 18.2%, HJ 23.4%, CO 31.1%, BTN 48.6%, SB 48.1%.
- **Reference.** Commonly published solver RFI ranges are roughly UTG 15–18%, HJ 19–22%, CO 25–28% and BTN 40–48%. These are approximate reference values, not solves I ran.
- **Hands that stand out:**
  - UTG: 76s and 65s at 100%. These are typically low-frequency or folds at UTG.
  - HJ: 64s and 75s at 100%. These are typically folds.
  - CO: 64s at 100%. This is typically mixed or folded.
  - CO: A5o at 100% while A6o and A7o are at 0 and 0.5. This is defensible as blocker logic.
- **Fix.** Trim HJ (drop 64s and 75s, or set them to 0.25) and CO (64s to 0.5, T7s to 0.5). Set UTG 76s and 65s to 0.5. The existing honesty label ("xấp xỉ", approximate) is good; keep it.

### P-9 (minor): CO preset has a hole at Q6s and Q7s

- **Evidence (`pc-presets.ts`).** CO opens Q6s at 0.5 but Q7s at 0. No other position has such a hole. A5o > A6o at CO is intentional.
- **Fix.** Set Q7s to 0.5 at CO, or remove Q6s.

### P-10 (major, pedagogy): scoring is binary, ignores EV, and most dealt spots are trivial

- **Evidence (`pc-misc.ts`).**
  - At UTG, 80.2% of dealt spots are pure folds and 16.4% are pure raises. Only 3.3% are mixed, and in those spots either answer counts as correct because the threshold is `f >= 0.25`.
  - At BTN the split is 48.0% pure fold and 6.3% mixed.
  - Folding AA scores the same as raising 72o: just "✗ Sai" (wrong).
  - Session accuracy is therefore dominated by obvious hands like 72o and inflates quickly. It also says nothing about the boundary hands a student actually needs to learn.
- **Fix.**
  - Deal near-boundary hands more often. For example, sample class *c* with weight proportional to combos × (1 + k·[c is within one or two cells of the range edge or mixed]), or give a "chỉ hand khó" (hard hands only) toggle.
  - Score on frequency or EV: credit = frequency of the chosen action, or a severity scale with "pure mistake" versus "minor (mixed spot)".
  - In mixed spots, show "Cả hai đều OK — solver mix 50/50" (both are fine — the solver mixes 50/50) instead of "✓ Đúng" (correct).

### P-11 (minor): terminology and UX

- The trainer prompt "Bạn ở UTG, mọi người fold tới bạn" ("You're UTG, everyone folds to you") is odd for UTG, because UTG is first to act. Use "Bạn mở đầu (first in) ở UTG" ("you open first in from UTG") for UTG.
- The raise size is never stated. Say "Raise 2.5bb", or "3bb" for SB.
- The keyboard shortcuts `r` and `f` ignore uppercase, so they do not work with Caps Lock on.
- The trainer and the preset buttons say "RFI", which is fine for players. "Effective stack" could also carry the Vietnamese "Stack hiệu dụng".
- The equity tab shows 2 decimals (for example 81.17%), but 100k Monte Carlo samples have an SE of about 0.13pp. Show 1 decimal or "± 0.1%".
- The equity tab has no dead-card input, although `calcEquity` already supports one.

## Ideas (feature suggestions, not bugs)

1. Add a static exact preflop equity matrix (see P-4). It also enables instant hand-vs-hand equity and a "range vs range heatmap".
2. Push/fold improvements:
   - antes, and SB and BB stacks that differ;
   - a "Nash chart" view that shows the maximum shove and call stack per hand, the classic HRC/SAGE-style chart;
   - a push/fold drill mode in the trainer, using the solver output as the answer key.
3. Trainer improvements:
   - facing-open spots (3-bet, call or fold vs an open from each position) and BB defence;
   - per-hand mistake history, a "your leaks" heat-grid built from the Supabase drills, and spaced repetition of missed hands.
4. Make the presets switchable between "raise-only SB" and "SB limp-mix", with the source and assumptions (rake, open size) stated next to each preset.
5. In the range editor:
   - a combo counter (for example "AKs: 4 combos, blocked 1 by board");
   - suit-specific painting.
6. Equity tab improvements:
   - exact enumeration when the board has 3 or more cards (it is cheap: at most C(45,2) = 990 runouts heads-up);
   - a hand-strength breakdown by category on the river.
