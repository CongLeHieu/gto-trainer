// Realism 5 checker: grade of each option for every hand the resteal exercise deals. npx vite-node qa/scripts/rc6-resteal.mts
import { readFileSync } from 'node:fs';
import { pfdUnits, scorePreflop, usableReport } from '../../src/lib/drillPreflop';
import { restealClasses, restealConfig } from '../../src/lib/resteal';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { shippedTieMatrix } from '../../tests/helpers';
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
const g = (s: number) => ({ n: 8, stackBb: s, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 });
for (const u of pfdUnits(8, restealConfig('chipEV'), g) as any[]) {
  const res = await service.get(g(u.stackBb), u.node.opener), x: any = usableReport(res, u.node, res.equities), c = x && restealClasses(x.r); if (!c) continue; const r = x.r;
  for (const [side, hs] of [['J', c.jams], ['N', c.others]] as any) for (const h of hs) console.log(side, u.stackBb, `${r.labels[u.node.hero]}v${r.labels[u.node.opener]}`, HAND_CLASSES[h].label, `best=${r.actions[r.best[h]]}`, r.actions.map((a: string, i: number) => `${a}:${(100 * r.freq[i][h]).toFixed(0)}%/${r.evVsFold[i][h].toFixed(2)}/${scorePreflop(r, h, i).grade}`).join(' '));
}
