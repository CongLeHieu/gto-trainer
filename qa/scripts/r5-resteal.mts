// The spots and hands of the resteal exercise on the shipped 8-max grid. Run: npx vite-node qa/scripts/r5-resteal.mts
import { readFileSync } from 'node:fs';
import { pfdUnits, usableReport } from '../../src/lib/drillPreflop';
import { restealClasses, restealConfig } from '../../src/lib/resteal';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { shippedTieMatrix } from '../../tests/helpers';
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
const gameAt = (stackBb: number) => ({ n: 8, stackBb, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 });
for (const u of pfdUnits(8, restealConfig('chipEV'), gameAt)) {
  const res = await service.get(gameAt(u.stackBb), u.node.opener), x = usableReport(res, u.node, res.equities), c = x && restealClasses(x.r);
  if (!x || !c) { console.log(u.key, x ? 'hardly shoves' : 'unusable'); continue; }
  const name = (hs: number[]) => hs.map((h) => HAND_CLASSES[h].label).join(' ');
  console.log(u.key, x.r.labels[u.node.hero], 'vs', x.r.labels[u.node.opener], x.r.summary.map((s) => `${s.action} ${s.pct.toFixed(0)}`).join(' '), '\n   ALL-IN', name(c.jams), '\n   NOT', name(c.others));
}
