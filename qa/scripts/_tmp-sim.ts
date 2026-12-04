import { shippedTieMatrix } from '../../tests/helpers';
import { solvePreflopOpener, PreflopGame } from '../../src/lib/preflop';
const m = shippedTieMatrix();
const cases: [PreflopGame, number][] = [
  [{ n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 5],
  [{ n: 2, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0],
  [{ n: 9, stackBb: 19, ante: { type: 'classic', amount: 0.5 }, openBb: 2 }, 0],
];
for (const [g, k] of cases) { const s = solvePreflopOpener(m, g, k, { updates: 'simultaneous' } as any); console.log(g.n, g.stackBb, s.iterations, s.converged); }
