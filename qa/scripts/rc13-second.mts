// Realism 13, second look at 6-8bb: hands where chart and drill disagree by a grade of "Sai" (0.3bb), and the spread of the settled widths over seeds is not tested. npx vite-node
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold, positionLabels } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { chartStackSolve, CHART_EPS } from '../../src/lib/nashChart';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), L = positionLabels(8), t0 = Date.now();
for (const S of [3, 5, 6, 6.5, 7, 7.5, 8]) { const g = { stacks: Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, res = solveMultiPushFold(m, g, { evs: true }), ch = chartStackSolve(m, { n: 8, ante: { type: 'bb', amount: 1 } } as never, S);
  for (const [o, h] of [[0, 0], [1, 1], [3, 3], [0, 1], [0, 2], [2, 5], [0, 7], [3, 6], [5, 7]]) { const r = studyReport(m, g, res, { action: o === h ? 'open' : 'call', hero: h, opener: o } as never), mg = o === h ? ch.push[o] : ch.call[o][h];
    const bad = HAND_CLASSES.map((c, i) => ({ l: c.label, d: r.diffBb[i], c: mg[i] >= -CHART_EPS })).filter((z) => z.c !== z.d > 0 && Math.abs(z.d) >= 0.3);
    if (bad.length) console.log(`${S}bb ${L[o]}${o === h ? '' : '>' + L[h]}${r.many ? '*' : ''}`, bad.map((b) => `${b.l} chart ${b.c ? 'play' : 'fold'} drill ${b.d.toFixed(2)}`).join(', ')); } }
console.log('s', (Date.now() - t0) / 1000);
