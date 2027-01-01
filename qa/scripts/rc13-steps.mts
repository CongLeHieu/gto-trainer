// Realism 13: one hand over the stacks 5-9bb (8-max, BB ante, chipEV, even stacks): EV of shove / call against fold as the drill grades it. npx vite-node
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { realStrategy, rangeWidth } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), H = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
const show = (opener: number, hero: number, hands: string[]) => { console.log(`opener ${opener} hero ${hero}`, hands.join(' ')); for (const S of [5, 6, 6.5, 7, 7.5, 8, 9]) {
  const g = { stacks: Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, res = solveMultiPushFold(m, g, { evs: true }), r = studyReport(m, g, res, { action: hero === opener ? 'open' : 'call', hero, opener } as never), x = realStrategy(g, res);
  console.log(`${S}bb ${r.many ? 'played out' : 'solver    '} good ${rangeWidth(r.diffBb.map((d) => +(d > 0))).toFixed(1)}% ranges: shove ${rangeWidth(x.push[opener]).toFixed(1)} calls ${x.call[opener].slice(opener + 1).map((c) => rangeWidth(c).toFixed(0)).join(' ')} (solver shove ${rangeWidth(res.push[opener]).toFixed(1)} calls ${res.call[opener].slice(opener + 1).map((c) => rangeWidth(c).toFixed(0)).join(' ')}) | ${hands.map((l) => `${l} ${r.diffBb[H(l)].toFixed(2)}`).join(' ')}`);
} };
show(0, 0, ['A7o', 'A5o', 'A8o', 'KTo', '22', '44', 'K9s']); show(0, 1, ['A4s', 'A6s', 'A9s', 'ATo', 'KQo', '55', '66']); show(1, 1, ['A3o', 'A5o', 'K9s', '22']);
