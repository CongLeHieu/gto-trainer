# HH-2 poker-critic: hand-history EV-loss analysis (hhAnalysis.ts)

Scope: `planSpot` / `scorePushFold` / `scorePreflop` / `analyzeSpot`, `heroPreflopSpots` (stacksBb, heroIndex, opener, callsBefore) and the HandsTab disclaimers.
Evidence scripts (real solves in-process, shipped grid): `qa/scripts/hh2-poker-audit.test.ts`, `qa/scripts/hh2-poker-audit-b.test.ts`
(`npx vitest run qa/scripts/hh2-poker-audit*.test.ts`). Every hand below is a constructed PokerStars hand in those scripts.

## Findings (most important first)

### P-1 (critical): with a dead small blind, the BTN is scored as the SB
Hand: 6 players dealt, BB ante, button on seat 6 right before the BB, no SB posted. Hero on the BTN opens to 2bb with Q8o.
`handPositions` labels hero `BTN` (it drops the SB label), but `heroIndex` = 4 of 6, and `planSpot` sends it on unchanged:
measured plan `{ n: 6, node: { kind: 'rfi', hero: 4, opener: 4 } }`. Index 4 of a 6-seat game is the **SB**: the model opens
3bb with only the BB behind, posts an SB that does not exist and leaves out a player. The push/fold branch would do the same
(stacks has no SB, but the engine posts the SB at index n-2).
Fix: if no SB was posted (n ≥ 3), return not covered ("SB chết: chưa có mô hình"), or check
`positionLabels(n)[heroIndex] === spot.position` (and the same for the opener) before planning. Regression test with a dead-SB hand.

### P-2 (critical): SB open sizes are snapped as if they were non-SB opens (model SB open = openBb + 1)
The preflop model's SB open is `openBb + 1` (preflop.ts:159), but `sizeOf` snaps the SB's raise-to straight to 2 / 2.2 / 2.5. Measured (6-handed, 30bb, BB ante):
- Hero SB raises to **3bb** → `openBb 2.5`, so it is scored as a **3.5bb** SB open (note says "open 3bb → dùng lời giải open 2.5bb", which is not what is solved).
- Hero SB min-raises to **2bb** → `openBb 2`, scored as a **3bb** open, with **no note**.
- Hero BB vs an **SB open to 3bb**, calls 96o: mapped to openBb 2.5 (SB 3.5bb). Result: Mistake, 0.46bb. With the correct game (openBb 2 = SB 3bb) the same call loses 0.22bb.
  J6o: call EV−fold −0.31bb (wrong game) vs −0.01bb and called 7% (right game), so a fine call gets marked as an error.
  The 3.5bb game also has **no BB 3-bet** (actions fold/call/allin vs fold/call/raise/allin at openBb 2), so a BB 3-bet vs an SB 3bb open shows as not covered by mistake.

Fix: when the raiser is the SB and n ≥ 3, snap `toBb − 1` to PF_GRID.opens (and word the note as "SB open X → lời giải SB open g+1"). HU: keep as is (HU SB open = openBb).

### P-3 (major): open-size snapping has no limit, and near-all-in opens count as small opens
`sizeOf` always picks the nearest of 2 / 2.2 / 2.5bb and only adds a note.
- BB 40bb vs a **CO open to 5bb**: scored against a 2.5bb open. 85o call graded **Mistake 0.45bb**, J4s fold "best". Pot odds against a 5bb open (call 4 to win 10.5) and a 2.5bb open (call 1.5 to win 6) are very different spots, so the EV-loss number has no meaning.
- BB vs **CO 15bb raises to 13bb** (no all-in flag): mapped to `vsRaise`, 15bb, **open 2.5bb**, note "Đối thủ open 13bb → dùng lời giải open 2.5bb", A9o call graded "best". This is really a call of a jam. The same hand with the all-in flag goes to push/fold vsJam (correct).

Fix: (a) treat the opener as all-in when `o.toBb ≥ ALLIN_SHARE × opener stack` (so: vsJam / push/fold call node). (b) Return not covered when `|g − toBb| > ~0.4bb` (or > 20%), for hero opens and villain opens alike ("Open 5bb: chưa có lời giải cho cỡ này").

### P-4 (major): the scoring model depends on the hero's action, not the spot (13–20bb, late positions)
At 13–20bb from CO/BTN/SB (pushFoldSkip lets them through), a **fold** or a **shove** goes to push/fold (shove-or-fold, no min-raise), but a **min-raise** in the same spot goes to the preflop grid. The two models disagree, so the grade depends on which button you pressed. Measured: BTN, 17bb everywhere, 6-handed BB ante (push/fold at the real stacks vs the 15bb grid):
- Folds graded **best** by push/fold that the preflop model calls errors (its best play is Raise): K9o (fold loss 0.29bb), K8o (0.21), K7o (0.15).
- Shoves graded **best** by push/fold that the preflop model calls inaccuracies: QQ 0.27, KK 0.25, JJ 0.22, AA 0.19, TT 0.17, 99 0.11 (best = Raise); KTs 0.10, and T9o 0.14 / J7s 0.12 (preflop best = Fold).
So a player who always shoves or folds at 17bb is never told that min-raising is better, while a player who min-raises is scored on the full tree.
Fix: pick the model from the spot only: preflop grid whenever eff ≥ PF_EFF_MIN and the spot is covered there, push/fold only below 13bb (or when the grid cannot serve it). Or score with both and keep the bigger loss, with a note. At the least, add a per-row note on push/fold RFI rows ≥ 13bb: "mô hình push/fold không có min-raise".

### P-5 (major): ALLIN_SHARE uses the hero's own stack, not the effective stack
`allIn = toBb ≥ 0.85 × s.stackBb`. Hand: hero BB with 45bb, CO with 20bb opens to 2bb, hero re-raises to 19bb (95% of the effective 20bb; the CO is all-in in practice). Measured: action `raise` → the 20bb game has no small 3-bet for the BB → **not covered: "Mô hình không có 3-bet ở đây"**. It should be scored as an all-in (preflop vsRaise "allin", which exists). The same happens for a deep hero who opens to cover a short table (RFI).
Fix: compare against `min(stackBb, largest stack still in the hand)` (vsRaise: the opener's stack, RFI: `effStackBb`).

### P-6 (minor): uniform-stack and classic-ante approximations are only partly noted
- 5-handed classic ante (12.5%) is mapped to the **6-max classic** file (isRing is false for classic), so the pot has 6 antes (0.75bb) instead of 5 (0.625bb). The code comment only claims exactness for BB / no ante. The note "coi các ghế đầu đã fold" is literally true, but it does not tell the player the extra ante is dead money. Small error, but it should be in the note.
- The note "mọi stack bằng nhau" only appears when the stack snap is ≥ 0.5bb. A BTN with exactly 40bb, an SB with 40bb and a BB with 6bb gets the 40bb uniform game with no per-row note, though the 6bb BB plays a completely different strategy. Fix: add the note whenever the stacks still in the hand differ from the snapped stack by more than ~20%.

### P-7 (minor): PKO hands are scored chipEV with no per-row warning
PKO hand (every seat shows `$5 bounty`): hero BTN 12bb folds K9o to a CO 9bb jam. Measured: scored by push/fold chipEV, "Fold" best, `notes: []`.
In PKO, calling a shove you cover earns a bounty share, so chipEV call ranges are too tight. The only warning is the general footer. Fix: when `hand.seats.some(s => s.bounty)` or `buyIn.bounty`, add a note "Giải PKO: chưa tính bounty → call / shove thực tế rộng hơn", or grade those rows as informational only.

### P-8 (minor): labels in the model column
The column says "Preflop 15–60bb", but effective stacks from 13 to 70bb are accepted and snapped (13 → 15, 70 → 60). Fix: show the solved stack ("Preflop 15bb (6-max, BB ante 1bb, open 2bb)") so every row says exactly which game was used. The footer's "stack sâu hơn 70bb" is consistent with PF_EFF_MAX.

## Checked and OK
- HU (n = 2 → HU grid, SB = button), 7–9 handed (direct grid tables), 10+ not covered.
- Limped pots, cold callers (`callsBefore`), 3-bets and later, BB check, SB limp: not covered, with clear reasons.
- Calling a jam: push/fold call node at the real stacks when the jammer has ≤ 20bb, otherwise preflop vsJam at min(hero, jammer). The opener index is correct when there are no dead seats.
- Antes: push/fold uses the hand's real ante (BB or classic, ≤ 2bb). The preflop path snaps to 1bb BB ante / 12.5% classic with a note when they differ.
- Scoring: preflop loss = EV(best) − EV(chosen) on evVsFold, with `gradeOf` mixed-frequency leniency. Push/fold uses drill `scoreDecision`. Forced all-in blinds are excluded. `summarize` counts only scored rows.

## Ideas
- Show both models side by side on 13–20bb rows (push/fold vs grid) so the student sees what a min-raise adds.
- PKO: when the session has bounties, offer an "approximate bounty" toggle using the drill's PKO model (bounty in bb from buy-in split).
- Per-row link "Mở trong Study" with the exact game/node, so the student can see the whole range.
- Aggregate leak report: EV lost grouped by position × situation × stack band (e.g. "BB defend vs BTN 20–30bb: −3.2bb over 14 hands").
