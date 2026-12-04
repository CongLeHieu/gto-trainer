// fixer P3-1a: iteration / time scan of the R-4 worst cases (9-max classic 0.5bb, BB ante 2bb) after the P-1 model fix.
import { shippedTieMatrix } from '../../tests/helpers';
import { solvePreflopOpener } from '../../src/lib/preflop';
const m = shippedTieMatrix();
let worst = { it: 0, ms: 0, tag: '' };
for (const ante of [{ type: 'classic' as const, amount: 0.5 }, { type: 'bb' as const, amount: 2 }]) {
  for (const S of [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 30, 35, 45, 55]) for (const o of [2, 2.2, 2.5]) for (const k of [0, 1, 3]) {
    const t0 = performance.now();
    const r = solvePreflopOpener(m, { n: 9, stackBb: S, ante, openBb: o }, k);
    const ms = performance.now() - t0;
    const tag = `${ante.type}${ante.amount} 9max k=${k} S${S} o${o} it=${r.iterations} conv=${r.converged} ${ms.toFixed(0)}ms`;
    if (r.iterations > worst.it) worst = { it: r.iterations, ms, tag };
    if (r.iterations >= 800 || !r.converged) console.log('HIGH', tag);
  }
}
console.log('worst:', worst.tag);
