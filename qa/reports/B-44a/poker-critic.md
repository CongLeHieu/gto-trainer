# B-44a poker-critic: 4-bet / 5-bet tree and the stack-off model

Scope: `src/lib/preflop.ts` (4-bet to size, 5-bet jam, `commitSpr` stack-off mix), docs/PREFLOP.md §9, Study copy
(`src/lib/preflopStudy.ts`, `src/components/PreflopStudy.tsx`).
Method: fresh solves with `solvePreflopOpener` (shipped matrix + ties) and the shipped grid `public/preflop/f90042fad8`
(decoded with `decodeOpener` / `evaluateDecoded`). Unless stated: 8-max, BB ante 1bb, open 2bb, chipEV. "nostack" =
same game with `realization.commitSpr = 0` (the batch 1 called-pot model). Scripts (re-runnable):
- `qa/scripts/b44a-poker.ts <n> <S> <opener> <responders> [ante] [open] [nostack]`: node frequencies and ranges
- `qa/scripts/b44a-detail.ts <n> <S> <k> <j> <node> <hands|range>`: per-class frequency + EV per action
- `qa/scripts/b44a-sbtrend.ts <n> <k> <commitSpr...>` (env `STACKS`): RFI, jam share of RFI, BB defence by stack
- `qa/scripts/b44a-grid.ts f90042fad8`: RFI and BB defence from the shipped grid at 15 / 20 / 25bb

References are Tier B, validation only (published MTT preflop solutions and charts at 15–60bb with a BB ante, and HU
Nash / min-raise solutions); where I quote them I give a range, not an exact number.

## Summary
The 4-bet / 5-bet tree is implemented coherently, the sizes are standard, and the doc's headline number checks out
(UTG vs BTN 3-bet at 60bb: 4-bet to 15bb 23.1%, jam 2.8%, BTN folds 50.5% to the 4-bet). The labels are honest: no "exact
GTO" claims, and the stack-off mix is called "giả định của chúng tôi". There is one critical regression. The stack-off
mix also applies to single-raised pots at 15–18bb (SPR about 2.2–2.7). There it puts the BB's whole stack in at raw
preflop equity, which collapses BB defence: at 15bb it falls to 18% vs UTG and 41% vs the BTN (it was 52% / 70%). This
is in the shipped grid. The same thing causes the SB open-jam trend anomaly that §9.4 reports (20 → 25bb). Second
problem: the new nodes after a 3-bet carry the BB-only-flats bias into what students see (small pairs as 4-bet bluffs,
60bb 4-bet jams with 98s / 22), and no note on those nodes says so.

## Findings

### P-1 (critical): stack-off in single-raised pots collapses BB defence at 15–18bb (shipped grid), HU 12–15bb and SB vs BB 15–22bb
Evidence (measured, BB defence = call + jam, % of hands):

| Spot | shipped / commitSpr 3 | commitSpr 0 (batch 1) | reference (approx.) |
|---|---|---|---|
| BB vs UTG 2bb, 15bb | **17.7** (grid) / 17.6 (fresh: call 9.3, jam 8.3, fold 82.4) | 52.1 | about 40–50 |
| BB vs BTN 2bb, 15bb | **41.1** (grid) | 70 | about 60–75 |
| BB vs BTN 2bb, 18bb | 49 | 68 | about 60–75 |
| BB vs BTN 2bb, 20bb | 64 | 64 | unchanged (SPR 3.09, φ = 0) |
| BB vs SB 3bb, 15 / 20bb | 52 / 53 | 64 / 62 | |
| HU BB vs 2bb, 12 / 15bb | 65 / 68 | 84 / 80 | HU min-raise charts: about 75–85 |

Defence now drops as stacks get shorter (BB vs BTN 64% at 20bb, 49% at 18bb, 41% at 15bb). That is backwards: the
pot odds stay the same and the BB's jam gains fold equity. Example rows (BB vs UTG 15bb, EV in final bb, fold = 13.00):
98s call 12.73 / jam 12.88 → fold; K9o call 12.26 → fold; QTo, J8s, A5o all fold. These are routine defends at 4:1.

Cause (model soundness): at 15bb an SRP has SPR = (14 − 2) / 5.5 = 2.18, so φ = 0.27. With weight φ the hand is
treated as all-in on the full effective stack at **raw preflop equity**, for both players, whatever the board. For a
dominated or wide defending hand (e ≈ 0.35) the all-in part costs e·(2E + dead) − E ≈ −3.4bb, against −0.75bb in the
realized-share part. φ = 0.27 adds about −0.9bb, and that pushes every marginal defend below fold. Even φ = 0.09 (18bb)
removes about 19 points of defence. Real stack-offs at SPR 2–3 are selective: the player who is behind on the board
folds when he misses and stacks off when he improves. Equity-realization factors are, by definition, net of the chips
behind, so adding a blind all-in on top double-counts the underdog's reverse implied odds. In 4-bet pots, where both
ranges are strong and stacks nearly always go in, the mix is a fair approximation. In SRPs with wide BB ranges it is
not. The bands in §5.4 check BB defence only at 20 / 25 / 40 / 60bb, so the grid build passed.

The doc claims are also wrong as written. §9.2 says "SRPs at ≥ 20bb unchanged (SPR ≥ 3)" (false for the SB opener: SB
SRP at 20bb has SPR 2.3) and "RFI and BB defence move by < 1.5 points". At 15bb they move by 29–34 points, and 15bb is a
grid stack and in the Study range.

Fix (in order of preference):
1. Apply the stack-off mix only to 3-bet and 4-bet pots (φ_SRP = 0), or give SRPs their own much lower `commitSpr`
   (for example 1.5, so φ = 0 at 15bb+). That keeps the 4-bet result the mix was built for. Re-check with
   `b44a-sbtrend.ts` that BB defence at 15 / 18bb returns to the commitSpr-0 values ±3 points.
2. Longer term (B-49): make stack-off selective, for example use the realized share σ on the current pot plus a
   transfer of the stacks behind that favours the hand ahead **after** realization, calibrated against the postflop
   solver. Do not use raw preflop equity on the whole stack.
3. Add §5.4 bands: BB defence vs BTN in [55%, 80%] and vs UTG ≥ 35% at **15 and 18bb**, HU BB vs a min-raise ≥ 70% at
   12–15bb. Add a regression test in `tests/` and run the bands in `build-preflop --check`.
4. Correct the two §9.2 sentences, then regenerate the grid.

### P-2 (major, same root cause as P-1): the SB open-jam trend from 20 to 25bb (§9.4) comes from the BB defending less, not from the SB's realization
Evidence (SB opener, jam share of RFI / BB defence vs SB):

| commitSpr | 15 | 18 | 20 | 22 | 24 | 25 | 27 | 30 |
|---|---|---|---|---|---|---|---|---|
| 3 (shipped) | 49% / 52 | 26% / 53 | **20%** / 53 | **20%** / 56 | 25% / 59 | **28%** / 61 | 19% / 62 | 10% / 63 |
| 0 | 82% / 64 | 59% / 63 | 46% / 62 | 35% / 61 | 30% / 61 | 28% / 61 | 19% / 62 | 10% / 63 |
| 5 (sensitivity) | 21% | 6% | 5% | 3% | 2% | 1% | 1% | 0% |

With commitSpr 0 the jam share falls steadily as stacks deepen, which is what published charts show. With commitSpr 3 it
dips at 20–22bb and comes back at 25bb, because the BB folds 9–12 points more vs the SB min-raise at 15–22bb (P-1). That
makes the min-raise a better steal than the jam. §9.4's explanation ("the SRP at 20bb now stacks off part of the time,
which makes the min-raise better") is the right trigger but the wrong mechanism, so it should not be accepted as a
plausible poker effect. The commitSpr-5 row also shows how fragile the constant is: the SB jam almost disappears from
18bb up. Fix: P-1 option 1 removes the anomaly. Then turn the trend check (3147 / 3159) back into a blocking check for
the SB jam share.

### P-3 (major): the new nodes after a 3-bet show the BB-only-flats bias as strategy, with no note on the node
The 3-bettors before the BB cannot flat, so their 3-bet ranges are about twice as wide as in references. The opener's
answers (vs3bet), the 5-bets (vs4bet) and the opener's calls vs a 5-bet (vs5bet) are solved against those ranges, and
they produce lines a student would copy:
- UTG vs BTN 3-bet (6bb), 60bb: the 4-bet to 15bb uses **22 1.00, 33 0.99, 44 0.44**, KJs 0.99 and QJs 0.93 as bluffs.
  A5s goes jam 0.59 / fold 0.41 and A4s mostly folds. EVs: 33 4-bet 58.52 vs fold 58.00. References 4-bet bluff with
  Axs blockers; small pairs call or fold.
- BTN vs UTG 4-bet, 60bb: **66 5-bet jams 0.62** (EV 54.05 vs fold 54.00), 77 0.10, while 88 and 55 fold. The BTN's
  3-bet range itself is 10.8% of hands with 44–88 pure and no A2s–A5s (references: about 5–6% with Axs bluffs).
- UTG vs BTN 3-bet, 40bb: **4-bet jam 27.8%** of the open range (≈ 5% of all hands), including JTs, QTs 0.47, 55 1.00,
  KJs, KTs. References: about 15–20% of the open range (QQ+, AK, a few Axs).
- BTN vs SB 3-bet (8bb), 60bb: **4-bet jam 19.3%** (about 9.5% of all hands, a 7.5× overbet) with 98s 0.93, T8s 0.77,
  J9s, Q9s, KQo 0.98 and 22 0.78. 4-bet small is 1.1%. The SB's 3-bet range is 25.2% of hands. References: BTN 4-bets
  about 10–12% at 60bb, almost all of it small.
- UTG vs UTG+1 3-bet, 25bb: jam 40.5% of the open range. UTG+1 enters 10.4% (3-bet 7.2 + jam 3.2) vs a UTG open.

§1.3 and "Vì sao xấp xỉ?" say that the responders' 3-bet / jam ranges are wider than real. They do not say that every
later node vs a non-BB 3-bettor inherits this, and the `pf-noflat` notice appears only on `vsRaise`.
Fix: show a per-node notice on vs3bet / vs3betJam / vs5bet when the villain is not the BB, and on vs4bet / vs4betJam
when the hero is not the BB. Suggested text: "Range 3-bet của {X} rộng hơn thực tế (không có lựa chọn call), nên
4-bet / all-in / call ở đây cũng lệch: bluff 4-bet bằng đôi nhỏ, all-in rộng là hệ quả của mô hình." Add one sentence
to the "Vì sao xấp xỉ?" flats bullet. Consider defaulting the vs3bet hero's villain to the **BB** (the least biased
3-bettor) instead of the BTN, at least until B-47.

### P-4 (minor): 4-bet sizing choice vs the blinds is jam-heavy and many rows are exact EV ties; the doc example is vs the BTN only
- UTG vs BB 3-bet (8bb → 4-bet 17.5bb): 60bb small 3.4% / jam 7.5%, 50bb small 3.7% / jam 5.0%. The small 4-bet is
  value-only (combos reaching: AA 1.86, KK 2.28, AKs 1.24, AKo 1.56, plus about 1.4 combos of A5s–A3s). AA raise 78.75 =
  jam 78.75, KK 68.42 / 68.39, A5s fold 58.00 / call 58.07 / 4-bet 58.08 / jam 58.03. Facing that value-only range the
  BB folds QQ 0.63 to the 4-bet, which is consistent but not a lesson to teach.
- At 40bb, UTG vs BTN: the 4-bet to size exists (15 ≤ 0.4 × 39) but is used 0.4%. The node "Gặp 4-bet" then has a
  0.1% reach (vs5bet).
- §9.2 says "UTG 60bb vs a 3-bet: 4-bet to size 22–23%, 4-bet jam 3%". That is vs the BTN only; vs the BB it is 3.4 / 7.5.
Fix: write "vs BTN 3-bet" in §9.2 and add the vs-BB numbers. In Study, mark actions whose EV is within ~0.05bb of the
best action as "tương đương EV", so a 31/69 AA split is not read as a strategy. The 7.5× 60bb jam is a model artifact
of a single 4-bet size with near-tied EVs, not a recommendation, and the copy should say so.

### P-5 (minor): missing-node text for "Gặp 5-bet shove" sends the opener to a node where the hero is the other player
`missingNodeText` gives vs4bet and vs5bet the same text: "4-bet là all-in — xem 'Gặp 4-bet shove'". For vs5bet the
hero is the opener, and "Gặp 4-bet shove" is the 3-bettor's node. Fix: for vs5bet, "…không có 4-bet nhỏ: 4-bet của
bạn là all-in — xem 'Gặp 3-bet' (cột All-in)."

### P-6 (minor): the 4-bet availability threshold (≤ 40% of the effective stack) removes the 4-bet to size vs the blinds below about 44bb
At 40bb, 17.5bb > 0.4 × 39, so vs the BB only the jam is left. Solvers at 40bb mostly jam there, so this is acceptable.
Just add a line in "Vì sao xấp xỉ?" that the threshold is our own choice (the current bullet gives "≈ 40–50bb" and is
fine). No change needed beyond documenting the vs-IP / vs-blind difference (38bb vs about 44bb) in the UI copy.

## Checked and OK
- Sizes: 4-bet 2.5× OOP (6 → 15bb) and 2.2× IP (8 → 17.5bb) are standard. The 5-bet is always a jam, which is right at
  ≤ 60bb.
- The σ mix formula conserves chips (σ_A + σ_B = 1). φ values match the doc (SPR 1.4 → 0.53, 2 → 0.33, ≥ 3 → 0).
  depth and φ both use SPR = (E − I) / pot.
- For 3-bet / 4-bet pots the stack-off direction is sound. UTG 60bb vs BTN: the BTN calls a 4-bet with 38.4% and jams
  11.1% (it was 57% calls). At 25bb the opener calls a 3-bet 4.4% and jams or folds otherwise, which matches charts at
  SPR ≈ 1.4.
- The opener's calls vs a 5-bet (60bb, vs BTN: AA, KK, QQ, JJ, TT, AKs, AKo 0.73; folds 22 / 33 / KJs / QJs) are sensible.
- Honesty: no "exact GTO" or "Nash" claims in the new copy. Stack-off and realization are called "giả định của chúng
  tôi", and "Các nhánh all-in tính chính xác" refers only to real all-in terminals. Titles end in "chipEV".

## Ideas
- An "EV gần bằng nhau" badge per cell (|ΔEV| < 0.05bb) on the later nodes. Most mixed rows there are indifferent, and
  students over-read 60/40 splits.
- Show the node's SPR and φ ("pot này ≈ 54% đi hết stack") in the node detail, so the stack-off assumption is visible
  where it matters.
- A "range 3-bet tham khảo" toggle: re-solve vs3bet against a user-supplied (narrower) 3-bet range to show how much of
  the opener's 4-bet / jam width comes from the flats bias (P-3).
- Drill the new nodes by EV loss vs the model, like the push/fold drills, only for nodes whose villain range is
  ≥ PF_NARROW_RANGE and whose villain is the BB (least biased) until B-47.
- B-49 calibration targets for φ: published stack-off frequencies of 3-bet / 4-bet pots by SPR, and BB defence at 15bb
  as a guard-rail metric.
