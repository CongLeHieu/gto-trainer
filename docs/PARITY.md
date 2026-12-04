# Feature parity target (tournament-first)

Goal (user): functional parity with the leading commercial GTO study platform, focused on tournaments.
Rules: functionality only — own name, own visual design, own copy and our own computed solutions. No copied branding, layouts, assets, text or solution data.
Feature list below is from public descriptions/reviews; verify details before building. Status: ✅ done · 🟡 partial · ⬜ not started.

| Area | Capability (MTT focus) | Our item | Status |
|---|---|---|---|
| **Study** | Preflop solution browser for every node (RFI, vs open, vs 3bet, BvB, SB complete), by stack depth 10–100bb, antes | Phase 3 | ⬜ |
| | Strategy / Ranges / EV / Equity views, 13×13 action-mix grid, per-hand combo breakdown, hand-class filters | B-5, Phase 3–4 | 🟡 (Study tab B-5, push/fold ≤ 20bb: open shove / facing shove nodes from the tournament settings, action-mix grid, per-hand frequency + EV of each action + EV diff (bb; ICM % pool / buy-ins) + equity vs the opponent's range + P(called), range summary, pairs / suited / offsuit / broadway / Ax filters, borderline-hands list; deeper preflop nodes Phase 3, postflop Phase 4) |
| | ICM & final-table solutions (custom stacks + payouts), chipEV vs ICM compare, bubble factors | B-2, B-3, B-5 | 🟡 (ICM calculator + bubble factors; ICM push/fold B-3; Study B-5: chipEV ↔ ICM grids side by side + diff grid + bubble factor / risk premium of the hero's all-ins; ≤ 20bb push/fold only) |
| | PKO / bounty solutions | B-3, B-5 | 🟡 (push/fold ≤ 20bb only; Study B-5 compares with ↔ without bounty) |
| | Postflop solutions (flop/turn/river), board texture, hand categories, draws, blockers | Phase 4 | ⬜ |
| | Aggregated flop reports (strategy across all flops by texture) | Phase 4 | ⬜ |
| | Custom solving in-app (own engine, WASM) incl. ICM terminal payoffs | Phase 4 | ⬜ |
| | Pre-solved solution library for standard MTT spots (own solution factory, docs/SOURCES.md) | Solution factory (ROADMAP) | ⬜ |
| | Node-locking (force a strategy, re-solve) | Phase 4+ | ⬜ |
| | Range builder (build a range, compare to solution, scored) | Ranges tab → Phase 3 | 🟡 |
| | Equity calculator | Equity tab | ✅ |
| | Push/fold Nash charts | Solver tab → B-3/B-4 | ✅ (2–9 handed shove + call ranges with antes, chipEV / ICM / PKO, one-caller model; Nash chart view B-4: stack 1–20bb up to which each hand is played (lowest unbroken stack, deeper ranges listed, ≈ indifferent cells hatched; classified by EV margin of a tight solve) for every opener + every caller vs every opener, chipEV, precomputed 2/6/7/8/9-max × no / BB 1bb / classic 12.5% ante (+ HU 10%), other ante amounts computed on demand in parallel chart workers and kept in localStorage; ICM / PKO charts not offered — use the solver view) |
| **Practice** | Spot drills, full-hand vs bot, street drills | T-1…T-11, Phase 5 | 🟡 (Trainer tab: tournament push/fold drill B-6 — open shove / call vs shove ≤ 20bb; old preflop RFI drill kept; street / full-hand drills Phase 4–5) |
| | Tournament spot drills by stage / ICM / PKO (early, bubble, ITM, final table; table size; stack range, equal or per-seat random stacks; PKO bounties; boundary-weighted dealing) | B-6 (T-6) | 🟡 (push/fold ≤ 20bb, one-caller model, spots solved on the Study path with the next spot pre-solved; deeper nodes Phase 3) |
| | Difficulty levels, RNG mixed strategies, timebank, multi-table | T-2, T-3, T-5, T-12 | 🟡 (T-2: Cấp 1 Cơ bản = open shove, clear hands only (≥ 1bb from the line, shove and fold answers 50/50); Cấp 2 Trung bình = 80% boundary / near-EV-tie hands, call spots when enabled; Tự chọn = own config; adaptive promotion / demotion over the last 30 decisions at the level (Cấp 2 judged on Best/Correct of the hard hands) — heuristic thresholds, to be tuned with player data; levels change only the hands dealt and the node types. T-B: Cấp 3 Nâng cao = Cấp 2 + RNG mode + 90% hard hands, Cấp 4 Chuyên gia = Cấp 3 + 10 s timebank, same hard-hand gate (timeouts count as hard decisions); Cấp 3 → 4 also needs ≥ 70% "Đúng tần suất" on ≥ 5 mixed hands and a median decision time ≤ 6 s; Cấp 4 → 3 also on ≥ 20% timeouts over ≥ 20 decisions. T-5 RNG mode: a 0–99 roll shown on every hand; mixed = solver 10–90% and EV gap < 0.3bb; every hand keeps its EV grade and following the roll is an informational "Đúng / Sai tần suất" tag (QA T-B P-1: the solver's frequencies for these near-indifferent hands are not converged); the roll rule is shown with the roll; 25% of RNG deals from the mixed classes; "Đúng tần suất x/y" stat. Honest limit: push/fold Nash is almost pure (about half the nodes have no mixed hand, the others usually 1–3; EV gap < 0.3bb, usually < 0.05bb; unconverged solver frequencies), so RNG trains frequency discipline rather than EV. T-3 speed mode: 5 / 8 / 10 / 15 s timebank, paused while the page is hidden or settings are open; timeout = worse-EV action, at least Inaccuracy (also an answer recorded after the time ran out); decision time per answer (capped at the timebank), mean time (and of the timed answers), timeouts and the EV lost without them in the session panel / report; replays run without the timebank (RNG with a new roll). Multi-table (T-12) ⬜) |
| | EV-loss scoring + accuracy score per hand/session | T-1, T-4 | 🟡 (B-6 / T-1: EV loss per decision in bb and, under ICM, % prize pool + buy-ins; grades Best / Correct / Inaccuracy / Mistake / Blunder, tighter on the bubble; EV-weighted session accuracy, bb/100 lost, grade counts; history by session / stage / node type, saved to the account or locally; session report v1 (T-4): accuracy / EV lost, breakdowns by stage, node type, position, effective stack and level, the 10 worst mistakes, and "Drill lại" re-drilling exactly those spots — rebuilt on the current payout settings, so EVs can differ from the original) |
| | Custom saved drills, spot filters by format/position/stack | T-9 | ⬜ |
| | Tournament run simulation (rising blinds, ICM, PKO) | T-7 | ⬜ |
| **Analyze** | Hand history upload (GG, PokerStars…), per-decision EV loss, accuracy score, filters, replay | Phase 7 | ⬜ |
| | Leak reports, trends, personalized drill queue | T-8, Phase 6 | ⬜ |
| **Platform** | Tournament settings & presets (formats, payouts, antes) | B-1 | 🟡 (in QA) |
| | Accounts, saved ranges/drills/history | Supabase | ✅ basic |
| | Mobile-friendly UI, keyboard shortcuts, fast loading | ongoing | 🟡 |
| | Own brand identity (name, logo, design system) applied app-wide | Brand (ROADMAP) | ⬜ |
| Deferred | Spin & Go, Mystery Bounty, cash games, PLO, multiplayer arena | — | — |

The product-manager uses this table to pick work and updates Status when items ship; the player agent judges the app against it.
