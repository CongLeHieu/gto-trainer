// Realism 5 checker: folding to a re-shove with and without a caller, and the price against normal ranges. npx vite-node qa/scripts/rc6-jamcall.mts
import { readFileSync } from 'node:fs';
import { scorePreflop } from '../../src/lib/drillPreflop';
import { preflopReport, callNode, nodeSolution } from '../../src/lib/preflopStudy';
import { parseRange } from '../../src/lib/hands';
import * as EQ from '../../src/lib/equity';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { idx, shippedTieMatrix } from '../../tests/helpers';
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url), service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
const g = (s: number) => ({ n: 8, stackBb: s, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 });
for (const s of [25, 30]) for (const [k, c, j] of [[5, 6, 7], [4, 5, 6], [2, 4, 6], [0, 5, 7]]) {
  const res = await service.get(g(s), k);
  for (const [nm, nd] of [['no caller', { kind: 'vs3betJam', hero: k, opener: k, responder: j }], ['caller', callNode('vsSqueezeJam', k, c, j)]] as any) {
    if (!nodeSolution(res, nd)) { console.log(s, k, c, j, nm, 'none'); continue; }
    const r = preflopReport(res, nd, res.equities), f = r.actions.indexOf('fold');
    console.log(s, `open${k} call${c} jam${j}`, nm, ['99', '88', 'AQs', 'AQo', 'AJs', 'KQs'].map((l) => { const x = scorePreflop(r, idx(l), f); return `${l} ${r.evVsFold[1][idx(l)].toFixed(1)}/${x.grade}`; }).join('  '));
  }
}
console.log(Object.keys(EQ));
