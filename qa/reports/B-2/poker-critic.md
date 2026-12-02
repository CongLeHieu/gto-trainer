# Poker-critic — round B-2 (ICM engine + ICM tab)

Measurement script: `qa/scripts/pc-B2-icm.ts`. Run it with `npx vite-node qa/scripts/pc-B2-icm.ts [brute|mc|uneven|merged|sat|pko]`. It uses three independent oracles: permutation recursion, memoised remaining-set recursion, and a separate exponential-race Monte Carlo with its own PRNG and common random numbers.

**Verdict:** the Malmuth–Harville engine is correct to machine precision, and so are the bubble-factor and risk-premium definitions. There are two real problems for tournament players:
1. The "rest of field at average stack" model understates short-stack ICM pressure on real bubbles by 10–25% (BF).
2. The PKO bounty column ignores the progressive split.

## Verified OK (no action)
- **Exact DP vs brute force:**
  - 200 random cases (n = 2..9, random paid places, payouts summing to less than 1): max |Δ| = 2.3e-15.
  - n = 14 vs memo oracle: 2.4e-16.
  - Table + field (field players made explicit in the oracle, 60 cases): 1.7e-16, including `othersEach`.
- **Textbook 5000/3000/2000 @ 50/30/20:** 0.38393 / 0.32750 / 0.28857 (exact, matches both oracles).
- **Bubble factor:** matches the oracle over 60 cases (max rel. Δ 4e-15). Definition = equity lost / equity gained for the effective stack, with the busted player taking the last remaining place. That is the standard HRC/ICMIZER definition.
- **Risk premium:** BF/(1+BF) − 0.5. This is the standard no-dead-money definition. SNG bubble reference values, 4 left, 50/30/20:
  - Equal stacks: BF 1.87 everywhere (required equity 65.2%).
  - 5000/2500/1500/1000: leader vs others 1.29/1.14/1.09; others vs leader 2.91/2.34/1.80.
  - This is the familiar pattern: the covered player pays the most.
- **Locked-in money after ITM:** `payouts.slice(0, playersLeft)` gives every remaining player at least the current min-cash. So "$EV (buy-in)" correctly includes cash that is already locked in.
- **Monte Carlo (exponential race = M-H order, proof OK):**
  - n = 18 vs exact: the reported stdErr is honest (worst |err|/stdErr = 1.66 at the default 52k samples, 1.27 at 200k).
  - Sums are exact.
- **Merged-field approximation in the BF matrix:** it is triggered on realistic big-field bubbles (10,000 entries / 1,501 left, 5,000 / 751 left), because `MATRIX_STATE_BUDGET` = 2^18. Its error against exact is small: worst |ΔBF| = 0.016 and 0.024 (e.g. 11 vs 30bb: 1.862 vs 1.885). It is labelled "(xấp xỉ)". Fine.
- **Satellite (10 seats, 11 left):**
  - Equal stacks: BF = 10.00 exactly. Analytic: (1/11) / (1/10 − 1/11) = 10, so 90.9% equity is needed.
  - Uneven stacks: near-locked big stacks show BF 750 and 21,523. The shortest stack vs the leader has BF 1.76.
  - Qualitatively correct satellite behaviour. Leftover cash for the first non-seat place is still ignored; that is known as B-14.

## Findings

### P-1 (major) "Rest of field at the average stack" understates short-stack equity and pressure on real bubbles
**Evidence:** independent MC with the whole field explicit (log-normal field, CV 0.8, mean 30bb). Table: 8/45/22/14/60/30/11/26bb.

| Spot | Hero 8bb $EV (avg-field → explicit) | BF 8 vs 45 | BF 14 vs 22 | BF 22 vs 45 | BF 45 vs 22 |
|---|---|---|---|---|---|
| 1000 entries, 100 paid, 101 left | 0.392% → 0.451% (+15%) | 1.56 → 1.89 | 1.62 → 1.75 | 1.59 → 1.65 | 1.14 → 1.14 |
| same, 110 left | 0.313% → 0.374% (+20%) | 1.26 → 1.47 | 1.37 → 1.58 | 1.46 → 1.61 | 1.17 → 1.16 |
| 200 entries, 30 paid, 31 left | 1.397% → 1.537% (+10%) | 1.67 → 1.92 | 1.86 → 2.00 | 1.92 → 2.01 | 1.22 → 1.21 |
| 10,000 entries, 1,500 paid, 1,501 left | 0.0293% → 0.0317% (+8%) | 1.96 → 2.43* | 1.80 → 1.78 | 1.59 → 1.60 | 1.04 → 1.04 |

\*200k samples, so this number is noisier.

**Why it happens:** with a uniform field, nobody in the field is shorter than hero. Under Malmuth–Harville, hero then busts first far too often, so hero's survival equity, and with it the cost of busting, is understated.

**Effect on decisions:** big-stack numbers are fine. Short and medium stacks, which are exactly the people who use a bubble calculator, are told they can gamble about 10–25% more loosely than the same model allows on a real, uneven bubble. In risk-premium terms, 8 vs 45bb on the 1000-entry bubble needs 61.0% (avg-field) vs 65.4% (explicit). The UI only says "xấp xỉ" and does not say which way the error goes.

**Fix (pick one):**
- (a) Let the field be 2–4 stack groups (e.g. "số người < 10bb / 10–25bb / > 25bb" plus their average), and extend `FieldGroup` to an array. The DP state becomes 2^t × Π(c_g+1), capped by paid places; fall back to MC for large groups.
- (b) Monte Carlo over an explicit synthetic field: a log-normal with a user-chosen spread around the average, optionally pinned to "the N shortest stacks". MC is already accurate (see above).
- (c) At minimum, add a warning in "Giả định của mô hình", for example: "Sân thật có nhiều stack ngắn hơn stack TB → $EV và bubble factor của stack ngắn bị đánh giá thấp (≈10–25% BF ở bubble)". Also add a regression test in which an uneven explicit field changes the short stack's BF in the expected direction.

### P-2 (major, PKO is the default GG preset) The bounty column ignores the progressive split and overstates what you win
**The code:**
- `bountyBuyIns(units, share) = units × share`. `bounty.progressive` is never read anywhere (it does not appear in `src/lib/icm.ts` or `IcmTab.tsx`).
- The note says: "giá trị bounty trên đầu người đó … bạn chỉ nhận được bằng cách loại người đó".

**Why it is wrong:** in a PKO (progressive 0.5), busting a 2× player pays **0.5 buy-in in cash** and adds 0.5 to your own head. The column shows 1.00. That doubles the immediate cash value and will make PKO calls look about twice as good as they are. For a standard KO (progressive 0) the column is correct.

**Fix:**
- Show two values: "Tiền nhận ngay khi loại" = units × share × (1 − progressive), and "Cộng vào đầu bạn" = units × share × progressive.
- Optionally also show the bb-equivalent of the cash part (see Ideas).
- Reword the note: "PKO: loại người này bạn nhận ngay 50% bounty, 50% còn lại cộng vào bounty của bạn".
- Unit test: `bountyCash(2, {share: .5, progressive: .5}) = 0.5`.

### P-3 (minor) The "required equity" tooltip ignores dead money
"cần X% equity" = BF/(1+BF) is correct only for a 2-way all-in with no blinds or antes in the pot. Real bubble calls (shove into the blinds with a BB ante) always have dead money, so the no-dead-money threshold overstates what is needed by several points.
**Fix:**
- Keep the label "không có dead money", which is already present in the panel text but not in the cell tooltip. Add it to the tooltip.
- Later (B-5), add an ICM call-threshold calculator: required = BF·risk / (BF·risk + reward + dead money).

### P-4 (minor) Huge satellite BFs are printed raw
Values like "21523.05" break the cell width and are not meaningful at that precision.
**Fix:** display "> 100" (or "∞ (đã chắc vé)" when gain < 1e-6 of the seat value). Keep the exact number in the tooltip.

### P-5 (minor) The test comment about the "often-quoted" textbook values is wrong
`tests/icm.test.ts` calls 0.3842 / 0.329 / 0.2868 "rounded approximations" of 0.38393 / 0.3275 / 0.28857. 0.3290 is not a rounding of 0.3275, and the test passes only because of its 0.002 tolerance. The exact values are confirmed by two independent oracles.
**Fix:** drop the "often-quoted" assertion, or correct the comment. This is the fixer's change; this audit does not edit tests.

### P-6 (minor) Monte Carlo default sample count is too low for long plain lists
This path is API only; the UI never reaches it, because the table has at most 10 seats and the field is aggregated.

| Plain list size | Default samples | Chip leader's relative SE |
|---|---|---|
| n = 200 | 2,614 | 5% |
| n = 1,000 | 401 | 41% |
| n = 5,000 | 200 | 565% |

**Fix:** size samples from a target relative error on the watched players (or k paid places), or document that only `stdErr` makes the result usable. Consider ranking only the top-k keys (partial selection) so that larger sample counts are affordable.

### P-7 (minor, wording) Entries, not players; and why $EV does not sum to 100%
- "Prize pool = số người × buy-in" should say **số entry** for re-entry and rebuy events.
- After ITM, the $EV column sums to less than 100% because money has already been paid to busted players. Add one line: "Tổng $EV < 100% vì đã trả thưởng cho X người bị loại (Y% pool)".
- Optionally mention the known Malmuth–Harville bias: it slightly overvalues short stacks and undervalues big stacks compared with real results and FGS.

## Ideas
- **Bounty in bb:** convert the cash bounty to chips (bounty $ / ($ per chip at the current pool and stack sizes), or the "bounty ÷ starting bounty × starting stack / 2" rule of thumb) so PKO players can add it to the pot for calling decisions.
- **"What-if" all-in panel:** pick hero and villain, enter the pot (blinds + antes + bounty) and see the required equity under ICM vs chipEV. This links directly to B-3/B-5.
- **Field-distribution presets** for P-1: "đều", "bình thường", "nhiều stack ngắn (bubble)".
- **Show ICM pressure per seat:** the average BF vs covering stacks, or the "chip value of 1bb in $" at the current stack, as a one-number summary.
- **Satellite:** mark seats that are "đã chắc vé" and show the "chips needed to lock a seat" threshold.
