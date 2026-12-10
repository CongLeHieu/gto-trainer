// poker-critic P3-1b: the dogfood P-1 examples (BTN 25bb, 8-max BB ante, open 2): raise EV vs fold, grid and live.
// Usage: npx vite-node qa/scripts/pc-P3b-p1-examples.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')) });
const g = { n: 8, stackBb: 25, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
for (const [lab, r] of [['grid', await svc.get(g, 5)], ['live', solvePreflopOpener(m, g, 5)]] as const) {
  console.log(lab, ['54s', '65s', '76s', '32o', 'J3o'].map((l) => { const h = HAND_BY_LABEL.get(l)!.index; const sb = r.vsResponderJam[6]!; return `${l} raise ${(r.open.ev[1][h] - r.open.ev[0][h]).toFixed(2)} (calls SB jam ${(sb.freq[1][h] * 100).toFixed(0)}%)`; }).join(' · '));
}
