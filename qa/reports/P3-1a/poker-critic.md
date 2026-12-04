# Poker-critic: P3-1a (B-42) tournament preflop solver and Study "Preflop 15–60bb"

Branch `feat/P3-1-preflop-solver` @ c6efd41 (worktree /home/user/wt-P3-1, read-only; only `qa/` written).
All numbers below were measured with scripts in `qa/scripts/pc-P3-*` (8-max, BB ante 1bb, open 2bb, chipEV unless
stated). Default `flats: 'bb'`. `tests/p3-preflop*.test.ts`: 33/33 pass (incl. the `it.fails` BB-defence gap).

Scripts:
- `pc-P3-baseline.ts <stacks> <bb|all> [realization json]`: RFI per position, defence at 10 nodes, BB-vs-BTN hand EVs.
- `pc-P3-proto-preflop.ts`: a copy of `src/lib/preflop.ts` with an optional `gamma` (logit realization, P-1). Env
  `PC_IP3` / `PC_OOP3` override the 3-bet multipliers (sizing test). It is not shipped.
- `pc-P3-model-scan.ts`, `pc-P3-hands.ts`, `pc-P3-vs3bet.ts`, `pc-P3-15bb.ts`, `pc-P3-hu.ts`, `pc-P3-bands.ts`,
  `pc-P3-tables.ts`: model scan, hands per action, opener vs 3-bet / jam, 15bb vs push/fold, heads-up, §5.4 bands
  under the proposal, table sizes and antes.

References are used for validation only, never as data. I recall them as approximate bands from commonly published
MTT chipEV solutions (8-max, BB ante, 2bb opens, 20–40bb):
- RFI: UTG ≈ 14–19%, CO ≈ 28–34%, BTN ≈ 40–50%.
- BB defence: vs BTN ≈ 60–75%, vs UTG ≈ 35–45%.
- SB vs BTN reshove at 25bb: ≈ 15–20%.
- Reshoves over a 2bb open at 50bb or more: almost none.

---

## Verdict

**Ship blocker: yes.** I agree with your view. The BB defends 98–100% against every open, at every depth from 15 to
60bb, at every table size and with every ante type, including no ante and heads-up. The Study marks 72o call as
"★ tốt nhất" at +0.46bb. The bug is not confined to the BB node:
- Every opener range is solved against a 100% defender. Late-position RFI comes out too tight.
- At 15–20bb the opener jams instead of min-raising.
- The SB jam / BB-vs-SB nodes inherit the same problem.

Hiding the BB node alone would therefore not be enough. The fix in P-1 changes one formula plus two constants. It
costs nothing measurable at runtime. It brings every band in §5.4 into range, keeps the 15bb parity band green and
removes the 60bb reshove artifact (P-3).

---

## Findings

### P-1 (critical, ship blocker): the BB defends ≈ 100% against any open, so its calls are +EV for every hand

**Evidence (shipped model, `pc-P3-baseline.ts`, `pc-P3-hu.ts`, `pc-P3-tables.ts`):**

| BB defence (call + 3-bet + jam) | 20bb | 25bb | 40bb | 60bb |
|---|---|---|---|---|
| vs UTG | 100.0 | 99.9 | 99.9 | 100.0 |
| vs BTN | 100.0 | 100.0 | 100.0 | 100.0 |
| vs SB (3bb) | 98.3 | 99.9 | 100.0 | 100.0 |
| HU BB vs 2bb | 100 | 100 | 100 | 100 |

- At 25bb: 9-max 100.0, 6-max 100.0, classic ante 100.0, **no ante 100.0**.
- Call EV vs fold at 25bb vs BTN: 72o +0.46, 32o +0.53, 93o +0.54, T2o +0.55bb.
- The BB vs SB result is absurd: the BB is in position and needs 28.6% pot share, yet calls almost everything.

**Downstream damage (shipped):**
- **Late-position RFI too tight:** BTN 37.2% at 25bb, below the reference band. The opener faces a BB who never folds.
- **15–20bb openers jam instead of min-raising.** A min-raise wins nothing when the BB never folds.

  | Spot | Raise | Jam |
  |---|---|---|
  | 20bb BTN | 10.7 | 25.8 |
  | 20bb SB | 12.7 | 46.1 |
  | 15bb UTG | 5.4 | 7.5 |

**Root cause.**
- Wrong lever: the realization factor scales equity by a near-constant per role. A 0.85–0.93 penalty barely moves a
  hand with 30% equity: 72o realizes a 0.26–0.28 share and needs 0.18.
- Real postflop play is not proportional. The hand that is behind folds before showdown, and the hand that is ahead
  gets paid. Trash out of position realizes about 40–60% of its equity, coin flips about 100%, strong hands
  105–120%.
- The SPR fade (full effect only at SPR 6) also switches most of the effect off at MTT depths:
  - SRP at 25bb: SPR ≈ 4.0, depth 0.6, so the effective OOP offsuit factor is ≈ 0.91.
  - SRP at 20bb: SPR ≈ 3.1, depth 0.42.
- The developer's scans (OOP 0.7–0.88, SPR_FULL 4) could not fix this, because they only move the proportional
  factor.

**Fix: logit realization (one new constant, `gamma`, plus a new SPR ramp).** Exact formulas:
```
depth  = clamp(spr / SPR_FULL, 0, 1)            SPR_NONE = 0, SPR_FULL = 3   (was 1 / 6)
γ      = 1 + depth · (GAMMA − 1)                GAMMA = 2.3
ê      = e^γ / (e^γ + (1 − e)^γ)                (e = all-in equity, ties half; e ∈ {0,1} → ê = e)
r_A    = 1 + depth · (R_role(A) − 1 + δ(h))     unchanged: R_IP 1.05, R_OOP 0.88, δ pair +0.02 / suited +0.04 / offsuit −0.03
shareA = ê·r_A / (ê·r_A + (1 − ê)·r_B)
```
- Equivalent form: `logit(shareA) = γ·logit(e) + ln(r_A / r_B)`. The pot share in log-odds is the all-in log-odds,
  stretched by γ, plus a position term.
- All §2.1 / §5.2 identities still hold: `share(e, rA, rB) + share(1 − e, rB, rA) = 1`; e = 0 / 1 exact.
- Depth 0 (all-in or tiny SPR) gives share = e. The model switches off with `gamma = 1, ip = oop = 1, δ = 0`.
- Full-depth effect, before position:

  | Pairwise all-in equity | Realized share | Realization |
  |---|---|---|
  | 0.30 | 0.125 | 42% |
  | 0.40 | 0.28 | 70% |
  | 0.50 | 0.50 | 100% |
  | 0.60 | 0.72 | 120% |
  | 0.85 | 0.98 | 116% |

  These numbers sit in the published range of equity-realization curves: weak and dominated hands realize least,
  coin flips are unchanged.
- Implementation: one `Math.pow` pair in the share-table loop inside `tables()`. Add `gamma` to `RealizationModel`,
  `REALIZATION` and `preflopKey`. Solve times did not change measurably (8-max 25bb, all 7 openers: 4.4 s → 4.5 s).
- Change `sprDepth` to `clamp(spr / sprFull, 0, 1)` (sprNone 0).

**Measured with the fix (`pc-P3-baseline.ts 20,25,40,60 bb '{"gamma":2.3,"sprNone":0,"sprFull":3}'`):**

| Stack | UTG | UTG+1 | LJ | HJ | CO | BTN | SB (jam) |
|---|---|---|---|---|---|---|---|
| 20bb RFI | 15.8 | 17.4 | 21.2 | 25.1 | 30.7 | 40.9 | 60.4 (26.5) |
| 25bb RFI | 17.0 | 19.6 | 22.3 | 27.1 | 31.8 | 41.4 | 60.8 (16.3) |
| 40bb RFI | 19.5 | 22.1 | 26.1 | 30.0 | 36.1 | 47.9 | 62.0 (1.2) |
| 60bb RFI | 19.0 | 21.7 | 25.2 | 30.1 | 37.8 | 49.5 | 63.2 (0) |

| BB defence vs | UTG | HJ | CO | BTN | SB |
|---|---|---|---|---|---|
| 20bb | 37.5 | 52.1 | 58.0 | **64.2** | 62.3 |
| 25bb | 38.7 | 54.8 | 60.1 | **65.5** (call 46.8 / 3-bet 0.1 / jam 18.5) | 61.1 |
| 40bb | 44.1 | 59.1 | 63.0 | **70.8** | 65.8 |
| 60bb | 43.6 | 59.5 | 64.1 | **71.9** (call 57.7 / 3-bet 13.2 / jam 0.9) | 66.5 |

- **Hand checks, BB vs BTN at 25bb:**
  - Fold: 72o −0.38, 93o −0.31, T2o −0.30, J4o −0.19, Q2o −0.09bb.
  - Call: K2o +0.34, A2o +1.30bb.
  - Mixed: 54s call 0.32 / jam 0.68.
- **Other tables at 25bb:**
  - BB vs BTN 65.5 at 9-max and 6-max, 65.6 with classic ante, 44.8 with no ante (a little tight, but the right
    direction).
  - BB vs UTG 9-max 36.5.
- **Heads-up:** BB defence vs 2bb is 80.9 / 80.6 / 83.6 / 84.8% at 15 / 25 / 40 / 60bb. SB opens 71–81%.
- **15bb:** UTG raises 14.4 / jams 0.1. BTN raises 18.9 / jams 21.4. The BB defends 53–74% vs min-raises.
- **§5.4 bands, all pass with the fix:**
  - AA / KK ≥ 99% open, and 72o UTG is 0.
  - RFI is monotone.
  - UTG 17.0 / 19.5 is in [10, 25]. BTN 41.4 / 47.9 is in [35, 65].
  - BB vs BTN is 65.5 (within [45, 85]) and above BB vs UTG.
  - 15bb parity band (Nash push margin ≥ +1bb played ≥ 95%): **0 violations** (`pc-P3-bands.ts`).
  - Every solve converged within the cap.
- **Sensitivity (BB vs BTN at 25bb):**

  | Variant | BB vs BTN | Note |
  |---|---|---|
  | γ 1.6, old ramp | 99.9 | |
  | γ 2.0, SPR/4 | 76.1 | |
  | γ 2.2, SPR/4 | 69.3 | 81.0 at 20bb |
  | γ 2.4, SPR/4 | 62.0 | |
  | γ 2.2, SPR/3 | 69.3 | 68.1 at 20bb, 76.1 at 60bb |
  | γ 1.6 + OOP 0.85 + offsuit −0.06 | 92.9 | |

  The ramp to SPR 3 keeps 20bb in band. γ is the lever: tuning the role constants alone cannot reach the band.

**Tests to change:**
- Turn the `it.fails` test into a normal test with a band of BB vs BTN ∈ [55, 78] at 20 / 25 / 40 / 60bb, above
  vs UTG at each stack.
- Add a test that 72o, 32o and T2o fold ≥ 95% as the BB vs BTN at 25bb.
- Add the P-3 test.
- Keep the realization-off identity test with `gamma: 1`.
- Update the comment block and PREFLOP.md §2.1 (and note B-49 as the later calibration against our own postflop
  solver).

### P-2 (major): BB-only flats are a sound v1 abstraction, but the UI must name the distortion

Question (A).

**Measured, `flats: 'all'` (shipped model, 25bb):**
- The tree degenerates: every opener opens 70.2–71.1%.
- UTG+1 vs UTG defends 99.9% (call 69.6). BTN vs CO defends 100% (call 69.7). SB vs BTN defends 100% (call 67.3).

**Measured, `flats: 'all'` with the P-1 fix:** it is no longer degenerate, but it is still unrealistic.
- RFI at 25bb: UTG 21.1 / CO 33.8 / BTN 44.1. At 40bb: UTG 26.4.
- Cold-call frequencies: UTG+1 vs UTG 20.2%, CO vs HJ 23.0%, BTN vs CO 24.6%, SB vs BTN 26.3%. Typical solver flats
  are about 2–5%, 5–8%, 8–12% and 0–8% respectively.
- Cause: with one responder at most, a cold call never faces a squeeze or an overcall, and the blinds and ante are
  dead money split two ways.
- **Recommendation: keep `flats: 'bb'` for v1, even after P-1.** Revisit with B-47 (squeeze / multiway), for example
  by allowing IP flats with a "players behind" realization penalty.

**What BB-only flats distort (measured):**
1. **IP responders' jams are too wide at 20–40bb.** The flat hands move into the jam.
   - BTN vs CO, 25bb: defend 20.4 = jam 19.7 / 3-bet 0.8 (with fix). Shipped: 17.2 jam.
   - BTN vs CO, 40bb, shipped: jam 13.5% with 22–66, JTs, T9s, 98s, KQo.
   - The total continue rate (≈ 20%) is about right. The composition is wrong: references flat pairs and suited
     connectors and jam far fewer hands at 40bb.
2. **IP 3-bets are too wide and merged at 60bb.** BTN vs CO 3-bets 21.5% (with fix), including 22–66, A2s–A9s, ATo,
   A7o, 98s, JTs. References show about 8–12% 3-bet plus 8–12% flat.
3. **SB vs BTN reshoves are too wide.** At 25bb: 26.3% (shipped) / 29.6% (fix) jam. It includes A2o–A6o, KTo, QTo,
   JTo, 87s, 97s; the reference band is about 15–20%. Two causes: no SB flat, and the BB behind can never wake up.
   The second is the one-caller bias, not only the flat rule.
4. **The opener's RFI is barely affected.** Responders who cannot flat still 3-bet or fold, so fold equity is roughly
   right. The BB node itself is the correct heads-up node (SB folded).

**UI copy (add to "Vì sao xấp xỉ?"; replace the current flat sentence):**

> Chỉ BB được call (flat) open raise. Các vị trí khác chỉ fold / 3-bet / all-in, nên những tay lẽ ra flat (đôi nhỏ, đồng chất nối, broadway đồng chất) bị dồn sang all-in hoặc 3-bet: range all-in / 3-bet của các vị trí trước BB rộng hơn thực tế, nhất là ở 25–60bb. Không có squeeze, overcall hay pot nhiều người.

On every "Gặp open raise" node where the hero is not the BB, add a one-line `.pf-notice`:

> {HERO} không có lựa chọn call trong mô hình này — tay lẽ ra flat nằm trong 3-bet / all-in hoặc fold.

### P-3 (major): reshoves over a 2bb open at 40–60bb include small pairs and suited connectors (fixed at 60bb by P-1; 40bb remains)

**Shipped (`pc-P3-hands.ts 60 5 7`):**
- BB vs BTN at 60bb jams 59bb with 6.1% of hands: 22, 33, 99, TT, JTs, J9s, T9s, QJs, QTs, AKo, KQs.
- BTN vs CO at 60bb jams 5.0%.
- At 40bb: BB vs BTN jam 13.6%, BTN vs CO jam 13.5%.
- Teaching "jam 59bb with 22 over a min-raise" is wrong.

**With P-1:**
- 60bb reshoves drop to BB vs BTN 0.9%, BTN vs CO 0.0%, SB vs BTN 2.4%. Small 3-bets take over (13.2 / 21.5 / 23.2%).
- **At 40bb the BB still jams 14.4% and small 3-bets only 0.7%.** The jam range includes J7s, T6s, 96s, 75s, 64s, 54s,
  22, 33.
- Changing the OOP 3-bet size does not help: 3.5× gives 3-bet 2% / jam 14%, 4.5× gives 1% / 15%.
- `pc-P3-vs3bet.ts`: the BTN 4-bet-jams 16% of its 48% opening range over the 8bb 3-bet. With only fold / call / jam
  after a 3-bet (§1.3 truncation), small 3-bets lose value against a wide jam.
- The same truncation appears at 60bb: the CO 4-bet-jams 25% of its range (≈ 9.6% of hands, 60bb deep) over a BTN
  3-bet. This node is hidden in Study, but it shapes the BTN 3-bet range.

**Fix:**
- Ship P-1.
- Add a test: responder jam over an open ≤ 2% of hands at 60bb (BB vs BTN, BTN vs CO, SB vs BTN).
- Until B-44 (4-bet to size), add one line to "Vì sao xấp xỉ?":

  > Sau 3-bet, người open chỉ có fold / call / all-in, nên ở 35–60bb tỉ lệ all-in (3-bet jam và 4-bet jam) cao hơn thực tế.

### P-4 (major): the "Vì sao xấp xỉ?" text and the badge tooltip misstate the model

The first bullet says IP gets 105% equity and OOP 88% (±2–4% by hand type), moving towards 100% at low SPR.

**Measured:** these are full-depth values (SPR ≥ 6), but the shown stacks never reach full depth.
- At 25bb the SRP has SPR ≈ 4 and depth 0.6, so the actual factors are IP ≈ 1.03 and OOP offsuit ≈ 0.91. At 20bb
  they are ≈ 1.02 / 0.94.
- The share is normalised (`e·rA / (e·rA + (1−e)·rB)`), so a player does not "receive 105% equity". At e = 0.5 the
  IP share is 54.4% at full depth and 52.6% at 25bb, not 0.5 × 1.05 = 52.5%.
- The third bullet says "BB defend có thể quá rộng". In the shipped model it **is** about 100% in every spot, which is
  an understatement.

**Fix:**
- With P-1, replace the first bullet with:

  > Sau flop không được giải mà ước lượng: phần pot mỗi người nhận = equity all-in được "kéo giãn" (tay đang dẫn nhận nhiều hơn equity, tay yếu nhận ít hơn — tay rác thường chỉ hiện thực hoá ~40–60% equity), cộng lợi thế vị trí (IP ×1.05, OOP ×0.88, ±2–4% theo đôi / đồng chất / khác chất). Hiệu ứng đầy đủ khi SPR ≥ 3, giảm dần về equity all-in khi SPR → 0. Đây là giả định của chúng tôi, chưa phải solver postflop.

- Drop the "BB defend có thể quá rộng" sentence once P-1 ships.
- If P-1 does not ship, the claim must be shown **on the node**. Add a `.warn` on every vsRaise node with hero BB:

  > Mô hình hiện tại cho BB defend ~100% — sai so với thực tế (~60–75% vs BTN ở 25bb). Đừng học range này.

  This also applies to every RFI node at 15–20bb (see P-1 downstream damage). That is why I recommend the fix over
  flagging.

The "xấp xỉ" badge itself is honest and present on h2, h3 and the view switch. The chipEV, ICM / PKO and SB-limp
notices are correct.

### P-5 (minor): small 3-bets are almost never chosen at 20–25bb

**Measured at 25bb, with P-1:**
- Small 3-bets: BTN vs CO 0.8%, CO vs HJ 0.6%, UTG+1 vs UTG 1.8%, BB vs BTN 0.1%.
- Shipped: ≤ 0.5% everywhere.
- With IP 2.5× (5bb): 1.9 / 1.8 / 2.6%. Sizing is not the main cause; the flat restriction and truncation are.

**Rule check:**
- 3× IP / 4× OOP with "≤ 1/3 of the effective stack" is a sensible commitment heuristic and is implemented exactly
  (tests at 15 / 20 / 25 / 60bb).
- Knife-edge: at 25bb with a 1bb BB ante the BB's live stack is 24, so 8 ≤ 8 is allowed only by equality (`+1e-9`).
  A 1.25bb ante removes the BB's small 3-bet at 25bb. That is fine, but it is worth a comment.
- 3× IP (6bb) is on the large side for 20–40bb. Modern MTT IP 3-bets are about 2.2–2.7×.

**Fix:**
- Consider 2.5× IP at ≤ 40bb in B-44, when 4-bets to size exist.
- In the UI, the 15–20bb note is fine. At 20–30bb, mention that small 3-bets are rare in this model ("3-bet nhỏ hiếm
  ở 20–30bb trong mô hình này; phần lớn là all-in").

### P-6 (minor): RFI vs references

**Shipped (with P-1 in brackets):**

| Stack | UTG | CO | BTN |
|---|---|---|---|
| 25bb | 14.4 (17.0) | 27.4 (31.8) | 37.2 (41.4) |
| 40bb | 18.1 (19.5) | 35.3 (36.1) | 45.8 (47.9) |
| 60bb | 21.6 (19.0) | 39.7 (37.8) | 52.2 (49.5) |

- Shipped late positions are tight at 20–25bb (P-1) and UTG is wide at 60bb (21.6).
- With P-1, everything is inside the reference bands except UTG at 40–60bb (19–19.5%, about 1–3 points wide). That
  comes from the missing IP flats and squeezes (the P-2 abstraction): label it, no change.

**SB raise-only (3bb):**
- Shipped SB opens 56–65%, of which jam is 46.1 (20bb), 31.5 (25bb), 13.9 (40bb). With P-1 the jam share is 26.5 /
  16.3 / 1.2.
- Raise-or-fold is a legitimate simplified SB strategy and is labelled. Solver SB strategies at 15–40bb with BB ante
  limp a large share, so the BB-vs-SB node is the least representative node.
- Add to the SB notice: "BB vs SB cũng dựa trên SB chỉ raise".

### P-7 (minor): push/fold parity at 15bb

- `allowRaise: false` parity with `solveMultiPushFold` passes (tests: 8-max 15bb BB ante, 6-max 12bb no ante, every
  opener).
- Full tree at 15bb, shipped: total opens match Nash push within 1 point. Example: UTG 12.9 vs 12.5, BTN 36.3 vs 36.2.
  The cause is wrong, though: the shipped BB defends 100% vs a min-raise, so the min-raise only traps.
- With P-1, 15bb UTG becomes raise 14.4 / jam 0.1 (Nash push 12.5). K9s, QTs, JTs, T9s and 55 fold; all are marginal
  Nash pushes (margin < 1bb, 0 band violations).
- References at 15bb mix min-raise with some jams (small pairs, Ax). Neither model is exact. The link to push/fold
  Study at ≤ 20bb is the right safety net, and its note is accurate.

### P-8 (minor): Vietnamese terminology and copy

- **"Mở bài (RFI)" and the title "BTN mở bài — 25bb".** In everyday Vietnamese, "mở bài" means the introduction of an
  essay. Poker players say "open" / "mở". The Trainer tab already uses "mở đầu (first in)".
  - Use "Open (RFI)" for the node.
  - Use "BTN open — 25bb — chipEV" or "BTN mở đầu (RFI) — 25bb — chipEV" for the title.
  - Keep the smoke regex `/mở bài — 25bb — chipEV/` in sync.
- **"hỗn hợp: N tay"** counts hand classes (of 169), not hands. Use "hỗn hợp: N loại tay" (or "N ô").
- **"Exploitability … bb / lượt tới BTN"** is OK. "Gặp open raise / Gặp open all-in", "Người open", "Defend" and
  "EV (so với fold)" read naturally to Vietnamese MTT players.
- **"Equity vs range open của BTN … (all-in equity, card removal)"** is accurate. Consider "equity all-in (không tính
  hiện thực hoá)" so students do not compare it with the realized share.

---

## Ideas (not bugs)

1. **Show the break-even next to the equity on facing nodes.** For example: "Cần 18.2% pot share để call; tay này nhận
   ≈ 14% (sau hiện thực hoá)". The detail panel then explains why 72o folds despite 31% raw equity. That is the
   lesson the BB node should teach.
2. **"Realization off" toggle (teaching).** Show the same node with `gamma = 1, ip = oop = 1` ("chỉ pot odds + equity
   all-in"). Students then see how much of the BB fold range is postflop playability rather than raw equity.
3. **Calibration hook for B-49.** Keep `gamma` and the SPR ramp in `REALIZATION`, so the Phase 4 postflop sub-solver
   can fit them per role and hand bucket instead of hand-tuning.
4. **Sanity dashboard in `qa/`.** A fast script (like `pc-P3-baseline.ts`) that prints RFI per position, BB defence vs
   each opener and reshove share at 20 / 25 / 40 / 60bb for every model change. B-43 shipped files can then be checked
   against the bands before they are generated.
5. **Squeeze / IP-flat abstraction for B-47.** Allow IP flats with a realization penalty per player left to act (for
   example −0.05 per seat behind) as a cheap intermediate step before real multiway trees.
