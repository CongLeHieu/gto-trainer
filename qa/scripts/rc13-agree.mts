// Realism 13: chart (cut ranges) against drill / Study (played out): widths, hands where they disagree, by stack, ante and table size. npx vite-node
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold, positionLabels } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { chartStackSolve, CHART_EPS } from '../../src/lib/nashChart';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), w = (ok: boolean[]) => 100 * HAND_CLASSES.reduce((a, h, i) => a + (ok[i] ? h.combos.length : 0), 0) / 1326;
for (const [n, type, amount] of [[8, 'bb', 1], [8, 'none', 0], [6, 'bb', 1], [3, 'bb', 1]] as const) for (const S of [2, 3, 4, 5, 6, 7, 8]) {
  const g = { stacks: Array(n).fill(S), ante: { type, amount }, mode: 'chipEV' } as never, res = solveMultiPushFold(m, g, { evs: true }), ch = chartStackSolve(m, { n, ante: { type, amount } } as never, S), L = positionLabels(n);
  const nodes = [...Array(n - 1)].map((_, p) => ({ action: 'open' as const, hero: p, opener: p })).concat([[0, 1], [0, n - 1], [n - 3, n - 1], [n - 3, n - 2], [n - 2, n - 1]].filter(([a, b]) => a < b).map(([o, h]) => ({ action: 'call' as never, hero: h, opener: o })));
  const out = nodes.map((x) => {
    const r = studyReport(m, g, res, x), marg = x.hero === x.opener ? ch.push[x.hero] : ch.call[x.opener][x.hero];
    const chart = HAND_CLASSES.map((_, h) => marg[h] >= -CHART_EPS), dr = r.diffBb.map((d) => d > 0);
    const bad = HAND_CLASSES.map((c, h) => ({ l: c.label, d: r.diffBb[h], c: chart[h], k: c.combos.length })).filter((z) => z.c !== (z.d > 0) && Math.abs(z.d) > 0.1).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    return `${L[x.opener]}${x.hero === x.opener ? '' : '>' + L[x.hero]} ${w(chart).toFixed(0)}/${w(dr).toFixed(0)}${r.many ? '*' : ''}${bad.length ? `[${bad.length}: ${bad.slice(0, 2).map((b) => `${b.l} chart ${b.c ? 'play' : 'fold'} ${b.d.toFixed(2)}`).join(', ')}]` : ''}`;
  });
  console.log(`n${n} ${type} ${S}bb:`, out.join(' | '));
}
