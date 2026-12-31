// Realism round 5: what standard plays lose on the shipped 8-max grid. Run: npx vite-node qa/scripts/r5-grades.mts
import { readFileSync } from 'node:fs';
import { pfdUnits, PFD_KINDS, usableReport, scorePreflop } from '../../src/lib/drillPreflop';
import { preflopReport, nodeSolution, callNode } from '../../src/lib/preflopStudy';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { idx, shippedTieMatrix } from '../../tests/helpers';
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
const g = (stackBb: number) => ({ n: 8, stackBb, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 });
console.log('3-bet small over an open: raw loss vs best (graded)');
for (const s of [25, 30, 40, 50, 60]) for (const k of [0, 2, 4, 5]) for (const j of [1, 3, 5, 6, 7]) {
  if (j <= k) continue;
  const res = await service.get(g(s), k), r = preflopReport(res, { kind: 'vsRaise', hero: j, opener: k } as any, res.equities), i = r.actions.indexOf('raise');
  if (i < 0) continue;
  console.log(s, k, j, r.summary.map((x) => x.action[0] + x.pct.toFixed(1)).join(' '), ['JJ', 'TT', 'AQs', 'AJs', 'ATs', 'KQs', 'KJs', 'AQo', 'A5s'].map((l) => { const h = idx(l), x = scorePreflop(r, h, i); return `${l} ${(r.evVsFold[r.best[h]][h] - r.evVsFold[i][h]).toFixed(2)}/f${r.evVsFold[i][h].toFixed(1)}/${x.grade[0]}`; }).join('  '));
}
console.log('fold to an all-in over an open (and a call): raw loss of folding');
for (const s of [15, 20, 25, 30]) for (const [k, c, j] of [[2, 4, 6], [3, 5, 6], [4, 5, 7], [0, 5, 7]]) {
  const res = await service.get(g(s), k);
  for (const [name, node] of [['caller', callNode('callVsSqueezeJam', k, c, j)], ['opener', callNode('vsSqueezeJam', k, c, j)], ['cold', callNode('coldJam', k, c, j)], ['vs3bJam', { kind: 'vs3betJam', hero: k, opener: k, responder: j }]] as any) {
    if (!nodeSolution(res, node)) continue;
    const r = preflopReport(res, node, res.equities);
    console.log(s, k, c, j, name, 'villain', (r.openerFreq * 100).toFixed(1), ['99', 'TT', 'AJs', 'AQs', 'AQo', 'KQs'].map((l) => { const h = idx(l); return `${l} ${r.evVsFold[1][h].toFixed(1)} eq${((r.equityVsOpener?.[h] ?? 0) * 100).toFixed(0)}${r.reach && r.reach[h] < 0.01 ? '*' : ''}`; }).join('  '));
  }
}
