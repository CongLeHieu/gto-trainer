// Realism 5 checker: price of calling a squeeze shove over an open and a call against normal ranges. npx vite-node qa/scripts/rc6-price.mts
import { calcEquity } from '../../src/lib/equity';
import { parseRange } from '../../src/lib/hands';
const c = (s: string) => '23456789TJQKA'.indexOf(s[0]) * 4 + 'cdhs'.indexOf(s[1]);
for (const [n, r] of [['tight TT+,AQs+,AKo', 'TT+,AQs+,AKo'], ['solid 88+,AJs+,KQs,AQo+', '88+,AJs+,KQs,AQo+'], ['wide 66+,ATs+,A5s-A4s,KTs+,QTs+,AJo+,KQo', '66+,ATs+,A5s-A4s,KTs+,QTs+,AJo+,KQo']])
  for (const h of ['AsQs', 'AsQd', '9s9d', '8s8d', 'AsJs', 'KsQs']) { const e = calcEquity([{ cards: [c(h.slice(0, 2)), c(h.slice(2))] }, { range: parseRange(r) }], [], [], 60000, 1).equity[0];
    // hero BTN opens 2, SB calls 2, BB (S, ante 1) shoves: stake S-1 behind a posted ante
    console.log(n, h, (e * 100).toFixed(1) + '%', ...[25, 30].map((S) => { const to = S - 1, pot = to + 2 + 2 + 1; return `S${S} need ${(100 * (to - 2) / (pot + to - 2)).toFixed(0)}% EV ${(e * (pot + to - 2) - (to - 2)).toFixed(1)}`; })); }
