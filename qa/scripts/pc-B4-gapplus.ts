// poker-critic B-4: shipped gap cells whose value is "20+" (tooltip says "every stack 1–20bb" and "non-monotone").
import file from '../../src/lib/nash-charts.json';
import { decodeChart, ChartFile, CHART_PLUS } from '../../src/lib/nashChart';
import { HAND_CLASSES } from '../../src/lib/hands';
let total = 0, plus = 0; const ex: string[] = [];
for (const [k, e] of Object.entries((file as unknown as ChartFile).charts)) {
  const c = decodeChart(e);
  for (const kind of ['push', 'call'] as const) (kind === 'push' ? c.pushGaps : c.callGaps).forEach((g, p) => g.forEach((h) => {
    total++; if (c[kind][p][h] >= CHART_PLUS) { plus++; ex.push(`${k} ${kind} ${c.labels[p]} ${HAND_CLASSES[h].label}`); }
  }));
}
console.log(`gap cells ${total}, of which "20+" ${plus}:\n${ex.join('\n')}`);
