// QA B-4 tester: probes of the shipped Nash charts. Usage: npx tsx qa/scripts/b4-tester-probe.mts
import f from '../../src/lib/nash-charts.json' with { type: 'json' };
import { decodeChart, ChartFile, CHART_PLUS } from '../../src/lib/nashChart';
import { HAND_CLASSES } from '../../src/lib/hands';
const file = f as unknown as ChartFile;
const byLabel = new Map(HAND_CLASSES.map((h) => [h.label, h.index]));
for (const [k, e] of Object.entries(file.charts)) {
  const c = decodeChart(e);
  let suitedViol: string[] = [], pairViol: string[] = [], posViol = 0, posTotal = 0;
  for (const [kind, rows] of [['push', c.push], ['call', c.call]] as const) rows.forEach((row, o) => {
    for (const h of HAND_CLASSES) if (h.label.endsWith('o')) {
      const s = byLabel.get(h.label.slice(0, 2) + 's')!;
      if (row[s] < row[h.index]) suitedViol.push(`${kind}${o}:${h.label} ${row[h.index]}>${row[s]}`);
    }
    const pairs = ['AA','KK','QQ','JJ','TT','99','88','77','66','55','44','33','22'].map((l) => row[byLabel.get(l)!]);
    for (let i = 1; i < pairs.length; i++) if (pairs[i] > pairs[i - 1]) pairViol.push(`${kind}${o}:${pairs.join(',')}`);
  });
  for (let o = 1; o < c.push.length; o++) for (let h = 0; h < 169; h++) { posTotal++; if (c.push[o][h] < c.push[o - 1][h]) posViol++; }
  const tot = (row: number[]) => row.reduce((a, v) => a + v, 0) / 169;
  console.log(k, 'suitedViol', suitedViol.length, suitedViol.slice(0, 4), 'pairViol', [...new Set(pairViol)].slice(0, 3), 'posViol', posViol, '/', posTotal,
    'avgPush', c.push.map(tot).map((x) => x.toFixed(1)).join(' '), 'avgCall', c.call.map(tot).map((x) => x.toFixed(1)).join(' '));
}
