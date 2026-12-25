# Poker-critic: QA round P4-2 (flop + turn + river postflop solver)

Commit 8a5a9bb. No critical finding: the solver's math checked out everywhere it was measured. 1 major (sample content), 6 minor.

## Verified correct
- **EV, best response, card removal, chance nodes, suit isomorphism**: an independent TypeScript walk of the whole exported tree (`evaluator.ts` scores) on 4 narrow-range games (rainbow with donk + all-in, two-tone, monotone, paired). Root EVs match to 5 decimals, every hand's EV within 3e-9 bb, exploitability to 4 decimals (e.g. 0.8679% on both sides).
- **Flop equity**: all 501 x 430 sample combos over all runouts, max per-hand difference 5e-15. OOP range equity 48.1%.
- **Sample convergence**: 50 iterations, 0.471% pot, 39 s (Node), EV 2.378 / 3.522, sum = 5.9.
- **Arithmetic**: 2.2 + 2.2 + 0.5 + 1 = 5.9; 5.9 + 2 x 2.95 = 11.8 (copy: 12); 32.8 - 2.95 = 29.85 (copy: 30).
- **Sizing per street**: flop 50% = 2.95 bb; turn 66% of 11.8 = 7.79 bb; the river 66% snaps to all-in 22.06 bb into 27.38 (it would leave < 10% of the pot); raises reset per street and respect the min-raise; labels count from the start of the street.
- **Donk option**, 11 lines each way: off removes OOP's lead at the first street and after IP was the last aggressor. OOP can still bet after its own check-raise is called and after a checked-through street. The checkbox text matches this.
- **Turn re-solve**: on 2c after bet-call, a fresh turn solve with the reaching ranges gives IP bet 50.9% / OOP fold 37.6%, against 52.1% / 37.6% in the flop solve.
- **Strategies fit known principles** (medium ranges, 33% and 75% c-bets):

| Flop | IP equity | Check | Bet 33% | Bet 75% |
|---|---|---|---|---|
| AK4 rainbow | 62.6% | 14% | 45% | 41% |
| 772 rainbow | 59.0% | 25% | 73% | 2% |
| 765 two-tone | 53.6% | 62% | 34% | 4% |

  On K85r, sets, two pair and AA always bet, QQ checks and JJ mostly checks; BB raises two pair+ most, folds air, calls pairs. After check-check BB probes 53% on the 7c and 14% on the Ac.

## Findings
- **P-1 (major, content): the flop sample's only check-raise is 5x.** `PRESETS.flop.raises = '100'` turns a 2.95 bb c-bet into a raise to 14.75 bb (45% of the stack). The usual size is about 3x. Re-solving the full sample with 50 (raise to 8.85 bb = 3x):

| | Raise 100 (shipped) | Raise 50 |
|---|---|---|
| IP c-bet | 62.7% | 46.9% |
| BB check-raise | 12.0% | 22.2% |
| BB fold | 38.7% | 43.0% |
| IP fold to the raise | 58.7% | 43.8% |
| Entries / time (Node) | 46.6M / 39 s | 61.0M / 53 s |

  A student would learn the wrong c-bet and check-raise frequencies. Fix: `raises: '50'` in the flop preset, update the time and memory copy and docs. Turn and river presets are not affected by this measurement.
- **P-2 (minor): "no donk" is costly on low connected boards and nothing says so.** The flop preset leaves the box off when the user types another board. Medium ranges, 33% lead: on K85r OOP leads 4.9% and gains 0.04 bb (good default); on 7h6h5c it leads 56.4% and gains 0.11 bb (1.9% pot). Exploitability does not show this, as it only measures inside the tree. Fix: add to the checkbox hint "nên bật trên board thấp, liên kết như 7-6-5".
- **P-3 (minor): the first screen after solving "Mẫu flop" is OOP "Check 100%"** on every hand, because donk is off. It looks like a result, but it is the only action allowed. Fix: when a node has one action, say "OOP chỉ được check (donk đang tắt)" and open or link the IP node.
- **P-4 (minor): the page does not say that the flop sample has no raises and one size on the turn and river.** Only docs/POSTFLOP.md does. Allowing one later raise (medium ranges, K85r) moved the c-bet from 90.3% to 98.1% and OOP's EV from 1.616 to 1.658 bb; part of the c-bet shift is convergence noise (P-5). Fix: add "turn và river chỉ có 1 size 66%, không có raise" to the sample text.
- **P-5 (minor): per-hand percentages at the 0.5% stop look more exact than they are.** From 0.48% to 0.11% pot (medium ranges), c-bet mixes moved 4.4 points on average and up to 25 points for one hand class; responses to the c-bet moved 1.5 on average, 10 at most. EV moved 0.001 bb. Fix: on flop solves add "tỉ lệ từng tay có thể lệch vài chục điểm %; EV đáng tin hơn".
- **P-6 (minor, content): both sample ranges miss weak offsuit Kx, on a K-high flop.** BTN opens 36.3%, against 42.2% (30 bb) and 45.2% (40 bb) in the app's own preflop grid, which opens K8o-K4o, A3o and A2o at 99-100%. BB's flat stops at K7o; the grid calls K6o-K2o 100%. (The grid is itself a simplified model; the page does call these ranges illustrative.) Fix: BTN `K7o+`, `A2o+`; BB add `K6o-K2o`; then re-measure the solve time.
- **P-7 (minor, content): Mẫu turn does not follow from Mẫu flop**, though the text presents one line. The turn's BTN "c-bet range" has QQ and JJ at full weight, while the flop solve checks them 100% and 86%; the turn's BB range has KQo at full weight, while the flop solve raises it 99%. Re-check after P-1. Fix: build the turn ranges from the flop solution, or say they were chosen by hand separately.

## Ideas
- "Giải lại turn này": re-solve an opened turn with the reaching ranges and a richer tree.
- EV per action at each node, and equity against the range at the node.
- Hand-category summary (sets, top pair, draws, air) next to the grid; turn-card overview shaded by bet frequency.
- % pot on raise and all-in labels (the sample's river jam is 81% pot).

## Scripts
`qa/scripts/p42-poker-{common,verify,sample,textures,variants,donk,ranges}.mts`, run from the repo root with `node node_modules/vite-node/dist/cli.mjs <script>`. The full sample was solved twice (raise 100 and 50).
