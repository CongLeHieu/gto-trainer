# Trainer design (tournament-first)

Benchmarked against the features commercial study tools advertise: GTO Wizard trainer, DTO MTT, ICMIZER MTT Coach, Poker Academy, PokerCraft-style post-session review. Their feature lists come from secondary sources (reviews, store listings), not verified hands-on. We take ideas for *functionality* only; UI, naming, content and solutions are our own.

## 1. Training modes
| Mode | What the user does | Depends on |
|---|---|---|
| **Spot drill** | One decision per hand in a chosen spot (e.g. 12bb BvB shove/fold, CO open vs BB at 25bb) | B-3 solver / preflop tables |
| **Street drill** | Play one street of a postflop spot | Phase 4 postflop solver |
| **Full hand vs bot** | Play the whole hand preflop → river vs solver-driven bot | Phase 4–5 |
| **Tournament run** | Sequence of spots with rising blinds, changing stacks, bubble/FT, PKO bounties; results in $EV | B-2 ICM + B-3 |
| **Speed / timebank** | Same spots with a 5–15 s timer; timeouts count as the worst action | any |
| **Multi-table** | 2–4 drills at once to simulate online volume | any |
| **Custom drill** | User saves a drill: settings + spot filters + hand filters + difficulty; shareable link | B-1 settings |

## 2. Difficulty ladder (makes training progressively harder)
1. **Beginner**: pure-strategy hands only (frequency 0% or 100%), simple spots (first-in push/fold), answers Raise/Fold.
2. **Intermediate**: hands near the range boundary, call-off spots, ICM stages, simplified sizing buckets.
3. **Advanced**: mixed strategies must be played *at frequency* (RNG roll shown 0–99, "raise if RNG < 63"), all real sizings, 3-bet/4-bet/jam trees, PKO.
4. **Expert**: full-hand and tournament-run modes, timebank, multi-table, multiway, final table ICM with uneven stacks.
Adaptive mode: the system raises or lowers the level based on rolling EV loss (e.g. promote at < 0.5 bb/100 decisions over 50 decisions).

## 3. Scoring and feedback
- Per decision: the user's action, the solver strategy (frequencies), **EV of every action**, **EV loss** in bb (chipEV) and in **$ / % prize pool (ICM)**.
- Grades by EV loss: Best / Correct (mixed) / Inaccuracy / Mistake / Blunder (thresholds in bb, tighter on bubble).
- **Accuracy score** per session (0–100, EV-weighted, not just % right) and **bb/100 lost**.
- Explanation card: why (bubble factor, risk premium, blockers, bounty value, stack-to-blind), plus a compact 13×13 grid with the hand highlighted.

## 4. Personalization
- **Leak profile** from history: EV loss heat-map by stage × stack depth × position × spot type × hand class.
- **Spaced repetition**: missed spots/hands come back after 1, 3, 7, 21 days; mastered ones fade out.
- **Daily plan**: 10–15 minutes generated from the biggest leaks.
- Goal tracking: accuracy and bb/100 trend over time.

## 5. Post-session analysis
- Session report: decisions, accuracy, total EV loss, worst 10 mistakes with replay.
- Filters (stage, stack, position, grade); export/share a hand.
- "Drill this again" button builds a custom drill from the mistakes.

## Build order (mapped to the backlog)
Do now with existing data → after B-2/B-3 → after the postflop solver:
- Now: T-1 EV-loss scoring for the push/fold solver data; T-2 difficulty levels 1–2; T-3 speed/timebank; T-4 session report v1; T-5 RNG mixed-strategy mode.
- After B-2/B-3: T-6 tournament spot drills (stage/ICM/PKO), T-7 tournament run mode, T-8 leak profile + spaced repetition + daily plan, T-9 custom drills.
- After Phase 4–5: T-10 street drills, T-11 full hand vs bot, T-12 multi-table.
