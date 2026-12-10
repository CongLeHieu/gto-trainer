// poker-critic P3-1b: the B-62 copy claim on the shipped grid — BTN 25bb (8-max BB ante, open 2): share of opens that
// face an all-in (card removal via the solver's own vsRaise rows, SB then BB), and suited connectors vs offsuit Kx/Qx.
// Usage: npx vite-node qa/scripts/pc-P3b-b62.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_BY_LABEL, HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { callProb } from '../../src/lib/chips';
const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')) });
for (const S of [20, 25, 30, 40, 50, 60]) {
  const r = await svc.get({ n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 5);
  const sb = r.vsRaise[6]!, bb = r.vsRaise[7]!;
  const jamSB = sb.freq[sb.actions.indexOf('allin')], jamBB = bb.freq[bb.actions.indexOf('allin')];
  let num = 0, den = 0;
  for (const h of HAND_CLASSES) {
    const w = h.combos.length * r.open.freq[1][h.index];
    if (!w) continue;
    const pSB = callProb(m, h.index, jamSB), pBB = callProb(m, h.index, jamBB); // P(villain's action | hero holds h)
    num += w * (1 - (1 - pSB) * (1 - pBB)); den += w;
  }
  const f = (l: string) => `${l} ${(100 * r.open.freq[1][HAND_BY_LABEL.get(l)!.index] + 100 * r.open.freq[2][HAND_BY_LABEL.get(l)!.index]).toFixed(0)}`;
  console.log(`BTN ${S}bb: opens facing an all-in ≈ ${((100 * num) / den).toFixed(1)}% · ${['98s', '87s', '76s', '65s', '54s', 'K5o', 'K2o', 'Q8o', 'Q7o', 'J8o', 'T8o'].map(f).join(' · ')}`);
}
