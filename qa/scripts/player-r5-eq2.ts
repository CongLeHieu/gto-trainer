import { calcEquity } from '../../src/lib/equity';
import { parseRange } from '../../src/lib/hands';
const c = (s: string) => '23456789TJQKA'.indexOf(s[0]) * 4 + 'cdhs'.indexOf(s[1]);
for (const [n, r] of [['tight', 'TT+,AQs+,AKo'], ['solid', '88+,AJs+,KQs,AQo+'], ['wide', '66+,ATs+,A5s-A4s,KTs+,QTs+,AJo+,KQo']])
  for (const h of ['AsJs', 'TsTd']) { const e = calcEquity([{ cards: [c(h.slice(0, 2)), c(h.slice(2))] }, { range: parseRange(r) }], [], [], 60000, 1).equity[0];
    console.log(n, h, (e * 100).toFixed(1), 'EV call 22bb', (e * 48 - 20).toFixed(2), '30bb', (e * 64 - 28).toFixed(2)); }
