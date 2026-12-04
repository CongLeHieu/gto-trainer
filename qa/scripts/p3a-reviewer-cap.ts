// reviewer P3-1a: look for UI-reachable sub-games that hit the 2,000-iteration cap (heavy classic ante, 15-25bb).
import { shippedTieMatrix } from '../../tests/helpers';
import { solvePreflopOpener } from '../../src/lib/preflop';
const m = shippedTieMatrix();
for (const S of [17, 18, 19, 21, 22, 23, 24]) for (const o of [2, 2.2, 2.5]) for (const k of [0, 3]) {
  const t0 = performance.now();
  const r = solvePreflopOpener(m, { n: 9, stackBb: S, ante: { type: 'classic', amount: 0.5 }, openBb: o }, k);
  console.log(`classic0.5 9max k=${k} S${S} o${o} it=${r.iterations} expl=${r.exploitability.toExponential(2)} conv=${r.converged} ${(performance.now() - t0).toFixed(0)}ms`);
}
