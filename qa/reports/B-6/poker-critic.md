# B-6 poker-critic: tournament drill (`src/lib/drill.ts`)

Setup: GG preset, 1000 runners, 8-max, BB ante 1bb, top15 payouts, PKO, default drill config (5–15bb random stacks, open + call, hardShare 0.6). Solves use the worker's path (`solveMultiPushFold(..., STUDY_SOLVE)` + `pickDrillNode`). 10 spots per stage, 200 deals per spot.
Scripts: `qa/scripts/pc-B6-drill.ts` (stats, `npx vite-node qa/scripts/pc-B6-drill.ts 10`), `qa/scripts/pc-B6-examples.ts`, `qa/scripts/pc-B6-bounty-sim.ts`.

Stage parameters the drill produces: early: 1000 left, chipEV. Bubble: 151 left / 150 paid (always the stone bubble), off-table field 43×10.2bb + 100×35.6bb. ITM: 113 left. FT: 8 left. Every spot had a drillable node (0/40 failures). The open/call mix was 6/4 early and 5/5 at the other stages.

Checked and fine: if you always answer the solver's majority action you get 100% accuracy (7,979 Best and 21 Correct out of 8,000). Every class the solver mixes (0.25 < f < 0.75, 33 classes) had |diff| < 0.05bb, so labelling EV-neutral hands Correct and the "gần như hoà EV" line agree with the solver. The `MIXED_FREQ` clause never fires outside the tie band. It is redundant but harmless. The "ICM → tighter than chipEV" claim held in 29 of 30 sampled nodes (1 equal). The 0.3 / 1.0bb chipEV limits are sensible at 5–15bb. PKO off by default early is justified: a 1× bounty is worth 60bb there.

## Findings

### P-1 (major): ICM losses use the table's average chip value, which roughly halves the hero's real chip loss, and the bubble halving double-counts ICM
- `lossBb = loss / r.chipValue`, where chipValue = Σ table $EV / Σ table chips. That average includes prize money that is already locked up. The hero's marginal chip value (`r.heroChipValue`) was measured as a ratio to it:

  | Stage | heroChipValue / chipValue (p10 / p50 / p90) |
  |---|---|
  | Bubble | 0.49 / 0.55 / 0.63 |
  | ITM | 0.47 / 0.50 / 0.52 |
  | FT | 0.34 / 0.43 / 0.52 |

- So an ICM "1bb" loss equals about 1.8–2.3bb of the hero's own chips. Example: BTN 5bb on the bubble folding AKs is shown as 0.307bb (Mistake), but it is 0.412bb of hero chips.
- In effect, grading is about 2× looser at ITM and FT than early (chipEV). On the bubble, `BUBBLE_TIGHTEN = 0.5` roughly cancels that by accident. ICM already prices the bubble, so halving the limits there counts the same effect twice. The result is inconsistent strictness across stages.
- Measured: always shoving or calling earns 565 Blunders out of 2,000 early, 755 on the bubble, 198 at ITM and 321 at FT.
- **Fix:** convert ICM losses with the hero's own chip value (`loss / r.heroChipValue`, "bb of your stack") and drop `BUBBLE_TIGHTEN`. Alternatively, grade ICM on buy-ins or % of the hero's $EV with stage-independent limits. Whichever you choose, label the unit in the feedback.

### P-2 (major): The bounty value in bb shown in ICM spots disagrees with what the solver uses
- The header "PKO: 1× bounty ≈ Xbb" and the "why" bounty line use `bountyBb(settings)`, which is chip-based (playersLeft × avgStack / pool). The ICM solver values a bounty at `bountyWorth × game.bounty.buyIn` (pool share). Converted at the same average chip value, the two numbers are:

  | Stage | Shown | Solver |
  |---|---|---|
  | Bubble | 3.17bb | 1.78–1.98bb |
  | ITM | 2.54bb | 1.46–1.64bb |
  | FT | 0.18bb | 0.10–0.13bb |

- So the display overstates the bounty by about 1.5–1.8×.
- **Fix:** in ICM mode, show `bountyWorth(units) × game.bounty.buyIn / r.chipValue` (or divide by `heroChipValue` if P-1 is adopted), so the explanation matches the solver.

### P-3 (major): `BOUNTY_RANGE` is far too low after early and ignores field size
- I simulated random KOs (progressive 50%, 1000 runners, 20 runs) to see the bounty sizes the drill should be drawing, in starting-bounty units:

  | Stage | Simulated mean | Simulated p10–p90 | Drill draws |
  |---|---|---|---|
  | Bubble (151 left) | 2.56 | 1.0–4.3 | U[1, 2.5] |
  | ITM (113 left) | 2.96 | 1.1–4.9 | U[1, 3] |
  | FT (8 left) | 11.4 | 3.9–17.0 | U[1.5, 5] |

- Real fields are more skewed than this, because chip leaders collect the KOs. At the final table the drill therefore under-weights bounties by about 3×.
- Bounties are also drawn independently of stack size. In practice, big stacks hold the big bounties.
- **Fix:** derive the mean from fieldSize / playersLeft (≈ 1 + 0.5·log2(field/left) is a reasonable fit to the simulation). Draw a skewed (log-normal) value around that mean and correlate it with the seat's stack.

### P-4 (major): "Hard" hands include many obvious ones
- `hardClasses` also adds any class with a grid neighbour that takes the other action, however large its EV margin.
- Share of hard-dealt hands with |diff| > 1bb (Blunder-sized), and the median |diff| of hard deals:

  | Stage | Share > 1bb | p90 | Median |diff| |
  |---|---|---|---|
  | Early | 31% | 2.2bb | 0.56bb |
  | Bubble | 25% | — | 0.35bb |
  | ITM | 12% | — | — |
  | FT | 13% | — | — |

- Example from an early spot (BB 15bb vs a UTG 12bb shove): the "hard" set has 39 classes with |diff| > 1.5bb, including QQ (+6.66bb), JJ (+5.55bb), TT (+4.54bb) and AQo (+3.28bb).
- **Fix:** keep edge classes only when |diff| ≤ about 1bb, or sample hard classes with weight ∝ exp(−|diff|/0.3).

### P-5 (major, labelling): Stone-bubble pure ICM makes 5–15bb stacks fold almost everything
- `withStage('bubble')` always sets playersLeft = paid + 1. Pure ICM has no blind pressure or future-game modelling. Range widths, ICM vs chipEV (chipEV solved on the same game with bounties):

  | Spot | ICM | chipEV |
  |---|---|---|
  | BTN 5bb open | 6% | 77% |
  | CO 8bb open | 10% | 70% |
  | Calls vs shoves, 6.5–9.5bb (3 spots) | 4–6% | 76–100% |

- The solver output is correct for the model, but it teaches an extreme fold-everything bubble that FGS-based trainers (HRC/ICMIZER with future-game simulation) would loosen. The drill also never shows near-bubble pressure.
- **Fix:** draw playersLeft in [paid+1, ≈1.1·paid] for the bubble stage. Add a feedback note: "ICM tĩnh, không tính việc bị blind ăn dần (không FGS): stack rất ngắn sẽ quá chặt".

### P-6 (minor): The final-table chip total is wrong for PKO in chipEV mode
- `bbPerBuyIn` uses playersLeft × avgStackBb = 8 × 30 = 240bb. But at the final table the table is the whole field and holds Σ stacks ≈ 80bb (5–15bb each).
- In chipEV + FT + PKO, the bounty's chip value (`game.bounty.buyIn`) is therefore about 3× too large.
- **Fix:** when playersLeft ≤ table size, use Σ table stacks as the chips in play.

### P-7 (minor): An "FT bubble" stage in the settings drills the money bubble
- `drillStageOf('ftBubble')` returns 'bubble', and then `withStage(..., 'bubble')` gives 151 left instead of 9.
- **Fix:** add an `ftBubble` drill stage (playersLeft = table + 1), or map it to finalTable with table + 1 players.

### P-8 (minor): The accuracy score hides boundary errors
- EV-weighted accuracy for a player who is right on every hand with |diff| > 0.5bb and wrong on every closer hand: 92.3% early, 88.8% bubble, 70.7% ITM, 68.5% FT.
- For reference, random answers score 47–49%. Always shove/call scores 27% early, 14% bubble, 55% ITM and 16% FT, so at ITM it beats random answers.
- **Fix:** next to accuracy, show "% Best/Correct" and accuracy on hard-dealt hands only.

### P-9 (minor): Open shoves are drilled at 15–20bb
- Default max 15bb, allowed up to 20bb. UTG/LJ open-shoving 15–20bb is not standard MTT play: real play is minraise/fold, then reshove. A pure push/fold Nash at those depths teaches a non-standard line.
- **Fix:** cap open nodes for early positions at about 12bb (or show "mô hình push/fold" with a warning above 12bb). Keep 15–20bb for call and reshove nodes.

### P-10 (minor): The "% pool" label is ambiguous in PKO
- In PKO, `lossPct` is a share of the non-bounty pool (pool = 500 buy-ins of 1000).
- **Fix:** label it "% quỹ thưởng (không tính bounty)".

## Ideas
- **Reshove nodes** (vs a minraise or a 2.2x open, 12–25bb) and **BvB SB limp/shove** drills: the most common short-stack MTT spots that push/fold alone misses.
- **Stack/bounty correlation and realistic table compositions:** one big stack covering the table, mixed 8–40bb.
- **Spaced repetition on leaks:** re-deal classes and nodes the user got Mistake or Blunder on, and track accuracy by position and stack bucket.
- **"Compare to chipEV" toggle** in the feedback: show the same hand's chipEV answer, so the ICM adjustment is the lesson.
- **Frequency answers for mixed hands,** and a "range mode": paint the whole shove/call range for the spot, scored by EV.
