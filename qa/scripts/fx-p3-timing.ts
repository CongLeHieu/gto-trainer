// fixer P3-1a: iterations / time of the worst-case and benched preflop sub-games (vite-node qa/scripts/fx-p3-timing.ts).
import { shippedTieMatrix } from '../../tests/helpers';
import { PreflopGame, solvePreflopOpener } from '../../src/lib/preflop';
const m = shippedTieMatrix();
const g = (n: number, S: number, ante: PreflopGame['ante'] = { type: 'bb', amount: 1 }, openBb = 2): PreflopGame => ({ n, stackBb: S, ante, openBb });
const cases: [string, PreflopGame, number][] = [
  ['9max classic0.5 19bb UTG', g(9, 19, { type: 'classic', amount: 0.5 }), 0],
  ['9max classic0.5 18bb UTG', g(9, 18, { type: 'classic', amount: 0.5 }), 0],
  ['9max classic0.5 18bb UTG o2.2', g(9, 18, { type: 'classic', amount: 0.5 }, 2.2), 0],
  ['9max classic0.5 19bb UTG+1 o2.5', g(9, 19, { type: 'classic', amount: 0.5 }, 2.5), 1],
  ['9max classic0.5 21bb UTG', g(9, 21, { type: 'classic', amount: 0.5 }), 0],
  ['9max classic0.5 22bb HJ', g(9, 22, { type: 'classic', amount: 0.5 }), 3],
  ['8max 25bb UTG', g(8, 25), 0],
  ['8max 25bb BTN', g(8, 25), 5],
  ['9max 60bb UTG', g(9, 60), 0],
  ['9max 40bb UTG', g(9, 40), 0],
  ['HU 40bb', g(2, 40), 0],
  ['HU 50bb', g(2, 50), 0],
  ['HU 30bb none', g(2, 30, { type: 'none', amount: 0 }), 0],
];
const only = process.argv[2];
for (const [label, gm, k] of cases) {
  if (only && !label.includes(only)) continue;
  solvePreflopOpener(m, gm, k, { maxIterations: 20 });
  const t0 = performance.now();
  const r = solvePreflopOpener(m, gm, k);
  console.log(`${label.padEnd(28)} it=${String(r.iterations).padStart(4)} expl=${r.exploitability.toExponential(2)} conv=${r.converged} ${(performance.now() - t0).toFixed(0)}ms`);
}
