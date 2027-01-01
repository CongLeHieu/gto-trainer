// What the tournament run uses in the crowded prize-money spot of P-4: cut ranges, `off`, and what its one-caller report says against the settled node.
import { shortStrategy } from '../../src/lib/manyCallers'; import { studyReport } from '../../src/lib/study';
import { A, evw, f, HAND_CLASSES, lab, m, real, solve, w } from './pc13-lib.mts';
for (const s of [3, 4]) { const g = { stacks: Array(6).fill(s), ante: A.bb, mode: 'icm', payouts: Array.from({ length: 30 }, (_, i) => (30 - i) / 465), field: [{ count: 30, stack: 20 }] } as any, r = solve(g), c = real(g, r);
  for (const [k, j] of [[0, 0], [3, 3], [0, 1], [0, 4], [3, 4]]) { const ss = shortStrategy(g, r, k)!, nd = { action: k === j ? 'open' : 'call', hero: j, opener: k } as any, a = studyReport(m, g, r, nd, { many: false }), b = studyReport(m, g, r, nd), pick = (x: any) => f(w(k === j ? x.push[k] : x.call[k][j]));
    const bad = HAND_CLASSES.map((h, i) => [h.label, a.diffBb[i], b.diffBb[i]] as const).filter((x) => x[1] * x[2] < 0 && Math.abs(x[2]) > .15).sort((x, y) => Math.abs(y[2]) - Math.abs(x[2]));
    console.log(`${s}bb ${lab(6)[j]}${k === j ? ' shove' : ' v ' + lab(6)[k]}: off ${c.off[k]} run villains ${pick(c)} settled ${ss ? pick(ss) : '-'}; run report ${f(evw(a))} drill ${f(evw(b))}; opposite by >0.15bb: ${bad.length} ${bad.slice(0, 6).map((x) => `${x[0]} ${f(x[1], 2)}/${f(x[2], 2)}`).join(' ')}`); } }
