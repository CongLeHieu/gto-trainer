// poker-critic P3-1b: the same dominated slivers in live solves (app target 0.002 and build target 0.001) vs the grid.
// Usage: npx vite-node qa/scripts/pc-P3b-live-sliver.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { evaluatePreflopProfile, PreflopGame, solvePreflopOpener } from '../../src/lib/preflop';
import { decodeOpener } from '../../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const cases: [string, PreflopGame, number, number, string[], 'open' | 'vsRaise'][] = [
  ['pf-none-ring-o2.5-s40', { n: 9, stackBb: 40, ante: { type: 'none', amount: 0 }, openBb: 2.5 }, 0, 8, ['AQo', '99', 'AJs'], 'vsRaise'],
  ['pf-bb1-ring-o2.5-s20', { n: 9, stackBb: 20, ante: { type: 'bb', amount: 1 }, openBb: 2.5 }, 0, 0, ['55', '44', 'A9o'], 'open'],
];
const count = (rows: Float64Array[], ev: Float64Array[]) => { let c = 0; for (let h = 0; h < 169; h++) { const b = Math.max(...ev.map((e) => e[h])); rows.forEach((f, a) => { if (f[h] > 0.0025 && f[h] <= 0.01 && b - ev[a][h] > 0.05) c++; }); } return c; };
for (const [name, g, k, j, hands, node] of cases) {
  const d = decodeOpener(JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), k);
  const rg = evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, { iterations: d.iterations, target: d.target });
  for (const [lab, r] of [['grid', rg], ['live 0.002', solvePreflopOpener(m, g, k)], ['live 0.001', solvePreflopOpener(m, g, k, { target: 0.001, maxIterations: 4000 })]] as const) {
    const s = node === 'open' ? r.open : r.vsRaise[j]!;
    const fold = s.actions.indexOf('fold');
    console.log(`${name} ${node} ${lab} it=${r.iterations}: dominated slivers (0.25% < f ≤ 1%, > 0.05bb below best) = ${count(s.freq, s.ev)}; ` + hands.map((l) => { const h = HAND_BY_LABEL.get(l)!.index; return `${l}: ` + s.actions.map((a, i) => `${a} ${(s.freq[i][h] * 100).toFixed(2)}% ${(s.ev[i][h] - s.ev[fold][h]).toFixed(2)}`).join(', '); }).join(' | '));
  }
}
