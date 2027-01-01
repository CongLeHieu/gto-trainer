// Realism 13: calls behind an UTG shove at 7, 7.5 and 8bb: the grade's EV and the same hand played out (settled ranges, 100,000 deals). npx vite-node
import { HAND_CLASSES } from '../../src/lib/hands';
import { manyCallers, settledRows } from '../../src/lib/manyCallers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy, rangeWidth } from '../../src/lib/shortRanges';
import { studyReport } from '../../src/lib/study';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), H = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l), hs = ['44', '55', 'A9o', 'A9s', 'ATo', 'AJo', 'AQo', 'KQs', '77'];
for (const S of [12, 14, 15, 16, 18]) { const g = { stacks: Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, res = solveMultiPushFold(m, g, { evs: true }), x = realStrategy(g, res), s = settledRows(g, x, 0);
  x.push = [...x.push]; x.call = [...x.call]; x.push[0] = s.push; x.call[0] = s.call;
  const node = { action: 'call', hero: 1, opener: 0 } as never, r = studyReport(m, g, res, node), e = manyCallers(g, x, node, 100000, 5)!.ev;
  console.log(`${S}bb ${r.many ? 'played out' : 'one caller'} shove ${rangeWidth(s.push).toFixed(0)} calls ${s.call.slice(1).map((c) => rangeWidth(c).toFixed(0)).join(' ')}`, hs.map((h) => `${h} graded ${r.diffBb[H(h)].toFixed(2)} / played ${(e[H(h)] - S).toFixed(2)}`).join(' | ')); }
