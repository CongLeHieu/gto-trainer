// What the BB and the opener hold at the start of the shipped flops (hands with real weight), by kind. npx vite-node qa/scripts/r10-critic-ranges.mts
import { readFileSync, readdirSync } from 'node:fs';
import { decodeFlop, SUIT_MAPS } from '../../src/lib/play/flopSet';
import { realHands } from '../../src/lib/play/flopLookup';
import { rankOf } from '../../src/lib/cards';
const dir = 'public/flops/' + readdirSync('public/flops')[0];
for (const k of ['btn40-srp', 'co30-srp', 'btn20-srp', 'sb25-srp', 'hu40-srp', 'hu22-srp', 'hu17-srp']) {
  const s = realHands(decodeFlop(JSON.parse(readFileSync(`${dir}/${k}-00.json`, 'utf8')), SUIT_MAPS[0]).sol);
  console.log(k, s.hands.map((hs, p) => { const t = hs.reduce((a, h) => a + h.weight, 0), of = (f: (a: number, b: number, su: boolean) => boolean) => { let w = 0; for (const h of hs) { const [x, y] = h.cards, r = [rankOf(x), rankOf(y)].sort((a, b) => b - a); if (f(r[0], r[1], x % 4 === y % 4)) w += h.weight; } return w.toFixed(1); };
    return `${p ? 'IP' : 'OOP'} combos ${t.toFixed(0)} pairs ${of((a, b) => a === b)} Ax suited ${of((a, b, u) => a === 12 && b < 12 && u)} Ax off ${of((a, b, u) => a === 12 && b < 12 && !u)}`; }).join(' | '));
}
