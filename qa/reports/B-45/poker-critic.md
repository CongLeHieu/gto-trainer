# B-45 poker-critic: preflop drill 15–60bb

Scope: `git diff origin/main...HEAD`, which covers `src/lib/drillPreflop.ts`, `src/components/PreflopDrill.tsx` and `docs/TRAINER.md` §6.
Every measurement goes through the shipped grid path (`preflopService` reading `public/preflop/<gridId>/`, the worker's code), using 8-max, BB ante 1bb and open 2bb unless stated otherwise. 6-max and 9-max gave similar results.
Scripts are in `qa/scripts/b45/`:
- `poker.ts`: per kind × stack, usable nodes, the hard set, and how the solver's own mix is graded.
- `sim.ts`: simulates `prepare()` + `dealPreflop` exactly as the component does.
- `detail.ts`: class rows of one node, from the grid or from a fresh solve.
- `hard.ts` / `hardalt.ts`: what the close-decision set contains.
- `acc.ts`: session accuracy.
- `texts.ts`: prompts, seats, buttons and notes.
- `ui.cjs`: Playwright on :4173.

Run them with `npx vite-node qa/scripts/b45/<x>.ts …`.

## What is right (checked)
- **Tree fidelity.** Prompts and seat states match the solver's tree (PREFLOP.md §1.3 / §9.1):
  - One responder, and everyone else folds after a raise.
  - Seats still to act are "chờ" only on RFI and on facing-open nodes.
  - The BB is the only seat that can flat. Non-BB vsRaise buttons are Fold / 3-bet / All-in, and Fold / All-in when no small 3-bet exists.
  - The SB has no limp.
- **Sizes match §1.2 / §9.1.**
  - SB open 3bb.
  - 3-bets: IP 6bb, OOP 8bb, BB vs SB 9bb.
  - 4-bets: UTG vs BTN 15bb (2.5×), BTN vs SB 17.5bb (2.2×8 rounded), SB vs BB 22.5bb.
  - All-ins equal the live stack (e.g. "BB shove 14bb" at 15bb with a BB ante).
- **Dealing.** Only classes the hero brings to the node are dealt (own reach ≥ `PREFLOP_REACH_EPS`), weighted by combos × reach.
- **Model labels.** ICM losses are labelled "(tương đương)". Approximations are stated in "Cách chấm điểm và giới hạn mô hình". PKO gets a notice. Nothing claims exact GTO.
- **Normal play is graded fairly.** Across all dealt hands (default config, 20k simulated), a student who plays the solver's most frequent action gets Best/Correct 99.5% of the time. Grading is stable on RFI and vs open raise (0.0% unfair). The problems are concentrated in narrow later nodes (P-1).
- **UI run.** 12 hands on the served build: no console errors, and the feedback table has one row per action.

## Findings

### P-1 (critical): the drill grades by EV on nodes whose EVs it says are unstable, so the solver's own main action can get Mistake or Blunder with huge "losses"
`usableReport` drops only *rare* nodes (villain range < 0.1%). *Narrow* nodes stay in and are graded by EV:
- below 1% after a raise;
- below 3% on vs open / vs shove.

On those nodes, and on low-reach classes, the CFR average strategy is not at equilibrium per class: actions the solver plays ≥ 25% differ by several bb. Measured (grid; "fresh" = a fresh `solvePreflopOpener`):

| Node (8-max) | Hand | Solver mix | EV vs fold | Drill grade if you follow the solver |
|---|---|---|---|---|
| 50bb UTG vs BB 5-bet shove (villain 0.83%) | A8s | fold 34 / **call 67%** | call −9.00bb | Call = **Blunder, 9.0bb** |
| 60bb SB vs BTN 4-bet (villain 0.22%) | 66 | fold 30 / call 41 / **jam 28%** | call −5.00, jam −7.76 | Call / jam = **Blunder 5–7.8bb** |
| same node, fresh solve | 66 | 31 / 38 / 31% | call −1.28, jam −2.29 | grid and fresh EVs differ by 3.7–5.5bb |
| 60bb BB vs UTG 4-bet shove | AQo | call 6% | call −12.77bb | (5–25% band) |
| 50bb BB vs UTG 4-bet shove (villain 1.00%, *not* flagged narrow: exactly at the limit) | QQ | **call 66%** | −0.53bb | Mistake |
| 20bb UTG vs 3-bet (narrow) | 66 | **call 85%** | best by 0.80bb | Mistake |
| 30bb UTG vs LJ 3-bet shove (narrow) | QTs | **fold 72%** | −0.65bb | Mistake |

How often a student meets this (`sim.ts`, default config):
- 10.1% of dealt hands are on narrow-villain nodes.
- 0.93% of hands have an action the solver plays ≥ 25% that is graded below Correct; 0.46% for the solver's most-played action.
- With "Chỉ tay khó": 1.2%.
- By kind: vs5bet 2.4–3.5%, vsJam-only config 3.1% (13.3% at 40–60bb), vs4bet-only 2.6%.

The UI also contradicts itself. On those hands it shows "Range của LJ rất hẹp … EV ở đây nhạy với làm tròn / hội tụ (±0.4bb); xem tần suất hơn là EV", and then grades by EV. The feedback table then shows "Solver chơi A8s: Call 67% · EV −9.00bb", which a student cannot make sense of.

**Fix:**
- In `usableReport`, return null when `r.narrow` is true (or when villain freq < 2 × `PF_NARROW_LATER`). Narrow nodes stay in Study, not in a graded drill.
- Exclude "unconverged rows" from dealing and from `hard`: a reached class where an action with freq ≥ `MIXED_FREQ` loses ≥ `GRADE_LIMITS.inaccuracy`. Optionally also require own reach ≥ ~0.05 for the dealt class.
- As a safety net in `scorePreflop`, an action the solver plays ≥ 25% is never graded worse than Inaccuracy.
- Regression test: 8-max 60bb SB vs BTN vs4bet (66) and 50bb UTG vs BB vs5bet (A8s) are not dealt and not graded as Blunder.

### P-2 (major): "close decisions" (`HARD_BB` = 0.5bb) cover almost the whole range on raise/fold nodes, so "Chỉ tay khó" mostly deals obvious folds
`PFD_HARD_BB` reuses the push/fold drill's 0.5bb. That threshold was built for jam/fold, where errors are expensive. On open-raise nodes a min-raise risks 2bb, so even trash is within 0.5bb of folding.

What the hard set contains:
- RFI UTG 25bb: 155 of 169 classes (92.8% of combos), including **72o** (raise −0.499bb), J2s (−0.30), Q2s. 82% of these hard combos are pure folds.
- BB vs BTN open 25bb: 96.4% of combos.

What "Chỉ tay khó" deals:
- RFI only: 85% of hands the solver plays purely (≥ 99%), 63% pure folds.
- All kinds: 56% pure.
- Natural dealing gives nearly the same mix on RFI.

Effects:
- "Nhiều tay khó / Chỉ tay khó" barely differ from "Tự nhiên" on RFI and vs open.
- The session line "Tay khó: X% Best/Correct" (`spot.hard`) measures nearly every hand, so it carries no signal.
- In the UI run, the second hand was "LJ RFI 20bb, 53s", flagged hard (raise −0.45bb).

Alternatives measured (`hardalt.ts`, share of hard-set combos that are pure):

| Kind | Shipped (mixed or gap < 0.5bb) | Mixed or gap < 0.15bb |
|---|---|---|
| RFI | 85% | 57% |
| vsRaise | 82% | 61% |
| vs3bet | 47% | 20% |
| vs3betJam | 41% | 11% |
| vs4betJam | 42% | 14% |
| vsJam | 35% | 5% |

The pure classes that remain at 0.15bb really are close (K7s UTG −0.07bb, JTs −0.05).

**Fix:** use a preflop-specific threshold: hard = mixed, or gap < 0.15bb, or (like the push/fold drill's `isNearBoundary`) a grid neighbour has a different best action. Document it in TRAINER.md §6 and in the "Tay khó" term.

### P-3 (major): some kind/stack configs fail to deal, and kinds are not drawn uniformly as documented
- **Failure rates.**
  - "Gặp 4-bet" only, all stacks: 8.7% of hands end in the error "Không tìm được tình huống…".
  - "Gặp 5-bet shove" only: 15.2%.
  - "Gặp open shove" only: 24.6%; with stacks 40–60: 90.7% (and 100% of the hands it does deal are narrow).
  - "Gặp 4-bet" with stacks ≤ 40bb: 100%.
  - Cause: at 8-max the 4-bet to size, and so vs4bet / vs5bet, exists only at ≥ 50bb in practice (usable nodes: 0 of 28 at 15–40bb), and opener jams are rare at ≥ 40bb. `ATTEMPTS = 8` draws stacks uniformly, so a narrow config regularly runs out.
  - **Fix:** draw the stack only among stacks where the enabled kinds have usable nodes. Know the availability up front (e.g. vs4bet / vs5bet need ≥ 44–50bb; vsJam is mostly ≤ 30bb), or retry until every (stack, opener) has been tried once. Also grey out or annotate impossible checkbox combinations in Cấu hình ("Gặp 4-bet: chỉ có ở ≥ 50bb").
- **Kind distribution.** Shown kinds with the default config (20k hands): RFI 14.9%, vsRaise 23.7%, vsJam 4.3%, vs3bet 17.0%, vs3betJam 15.7%, vs4bet 4.4%, vs4betJam 16.5%, vs5bet 3.3%. Fallback within the same opener sub-game moves draws from rare kinds to vsRaise / vs3betJam / vs4betJam. The docs say "a kind is drawn uniformly"; that is true of the first draw only.
  - **Fix:** after a miss, redraw the stack/opener for the *same kind* before falling back to other kinds, or state the real mix in the docs.

### P-4 (major): "Tự nhiên (như khi chơi thật)" is not how often spots happen in real play
Only the *hand* is natural. The *spot* is uniform by kind: a student faces a 4-bet shove (16.5%) as often as an RFI decision (14.9%). In a real tournament, first-in decisions are by far the most common, and facing a 4-bet jam is rare.
**Fix:** either rename the option "Tay theo tần suất tự nhiên", or add a "Tình huống theo tần suất thật" mode that weights nodes by reach probability (RFI ≫ vs open ≫ vs 3-bet ≫ vs 4-bet).

### P-5 (minor): model notes are slightly wrong or unclear in some spots
- **Non-BB vsRaise with no small 3-bet.** At 15bb, CO vs UTG has buttons Fold | All-in 15bb, but the note says "CO chỉ fold, 3-bet hoặc all-in". Fix: build the list from `actions` ("CO chỉ fold hoặc all-in").
- **SB RFI note.** "SB chỉ raise hoặc fold" leaves out the all-in button. Fix: "SB không limp trong mô hình này: chỉ fold, raise hoặc all-in."
- **HU.** The no-limp note is suppressed (`n >= 3`), but in HU at 15–25bb the SB/BTN limp is a core strategy, and the model's raise-only SB is a bigger distortion there. Add the note for n = 2 as well.
  - The HU vs3bet / vs3betJam prompts also say "những người khác fold", but there is nobody else. Omit that clause when n = 2.
- **vs4bet / vs4betJam with a non-BB hero.** The note names the hero by seat ("…range 3-bet của SB rộng hơn thực tế") and does not say why it matters for this decision. Suggested: "Mô hình không cho bạn (SB) flat call open, nên range 3-bet của bạn rộng hơn thực tế, và range 4-bet của BTN cũng lệch theo."
- **Missing note for players behind.** On a vs-open node, seats behind the hero show "chờ", but the EV of a 3-bet assumes they always fold (no cold 4-bet or squeeze). Add a per-hand note on vsRaise when seats are behind: "Người sau bạn được giả định fold (không cold 4-bet / squeeze)."

### P-6 (minor): Vietnamese wording: "Chia tay"
The select label "Chia tay" and the loading text "Đang chia tay…" read as "break up / breaking up" in Vietnamese. Poker usage is "chia bài". The rest of the app does not use "chia tay".
**Fix:** "Chia bài" / "Cách chia bài: Tự nhiên · Nhiều tay khó (60%) · Chỉ tay khó", and "Đang chia bài…".

### P-7 (minor): stack and price shown inconsistently
- Every seat shows the starting stack ("BB 15bb"), while the prompt and buttons use live stacks after the ante ("BB shove 14bb", "All-in 14bb"). Show the posted blinds/ante per seat (e.g. "BB 14bb + 1 ante"), or use one convention.
- The prompts give no pot size and no amount to call. On every call/fold node (vsJam, vs3betJam, vs4betJam, vs5bet), the key number is the price. The feedback shows the hand's equity (e.g. "Equity all-in của AQo vs range của LJ: 45%") but not the equity needed. Add "Pot X bb, cần call Y bb → cần Z% equity" to the prompt or the feedback.

### P-8 (minor): one session table mixes chipEV and ICM losses
"Phiên này" survives "Áp dụng & chia lại". After switching chipEV → ICM, or when ICM is off for a hand (`icmOff`, scored in chipEV), chip bb and bb-equivalents are added into one accuracy and one bb/100. Records set `ev_loss_icm: null`.
**Fix:** start a new session when the model changes, or show per-model stats. Put the model in each row: the title already carries it, so the stats are the part to fix.

## Ideas (not bugs)
- **Mixed-strategy feedback.** When the grade is Correct through the mixed rule, say so ("Solver trộn: Call 41% / Fold 30% — cả hai đều được"), and offer the RNG mode (already planned in B-45b).
- **Pot-odds coaching line on call/fold nodes.** Required equity vs the hand's equity vs the villain's range, with the gap in bb. This turns a grade into a reusable heuristic.
- **"Xem range" button in the feedback.** It would open Study at the same node (B-45b lists the link); the hand would be highlighted in the 13×13 grid.
- **Spot filters by position pair** (e.g. "BB vs BTN only", "SB vs BB only"). Blind-vs-blind and BB defence are where tournament players leak most at 15–40bb.
- **Weighting the session score by how often the spot happens.** Accuracy weighted by node frequency would show how much a leak actually costs a player per tournament.
- **ICM pressure contrast after an answer.** "chipEV: Call +0.4bb → ICM: Fold +0.3bb tương đương" (the data exists in Study).
