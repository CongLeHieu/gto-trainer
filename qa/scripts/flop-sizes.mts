// Time and precision of a flop solved during play with one or two bet sizes (R-3b): npx vite-node qa/scripts/flop-sizes.mts
import { nodeDeps } from '../../tests/playHelpers';
import { rng } from '../../src/lib/cards';
import { classesToCombos } from '../../src/lib/postflop/postflop';
import { liveFlop, rangeOn } from '../../src/lib/play/tableHand';
import { PRE_RANK } from '../../src/lib/play/tableRules';
const r = rng(4), deck = () => { const d = Array.from({ length: 52 }, (_, i) => i); for (let i = 51; i; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; };
const range = (from: number, to: number) => classesToCombos(Float64Array.from({ length: 169 }, (_, h) => +(PRE_RANK[h] >= from && PRE_RANK[h] < to)));
for (const [pot, stack, a, b] of [[5.5, 28, [0.05, 0.5], [0, 0.2]], [5.5, 18, [0.05, 0.6], [0, 0.35]], [7.5, 48, [0.03, 0.2], [0, 0.2]]] as const) for (const two of [false, true]) {
  const d = deck(), board = d.slice(0, 3);
  const c = liveFlop({ board, pot, stack, ranges: [rangeOn(range(a[0], a[1]), board, [d[3], d[4]], 0.04), rangeOn(range(b[0], b[1]), board, [d[5], d[6]], 0.04)] }, false);
  if (two) c.streets!.flop!.betSizes = [c.streets!.flop!.betSizes[0], [0.33, 0.66, ...c.streets!.flop!.betSizes[1].slice(1)]];
  const t = Date.now(), { sol } = await nodeDeps(() => 0).solve(c, { targetExploitability: 1, maxIterations: 60, maxMs: 20000 });
  console.log(pot, stack, two ? '33+66' : '33', `${((Date.now() - t) / 1000).toFixed(1)}s`, `${sol.exploitability.toFixed(2)}%`, sol.hands.map((x) => x.length).join('/'));
}
