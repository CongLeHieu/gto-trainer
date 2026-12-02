// poker-critic B-4: decode shipped Nash charts, print key hands, gaps, ranges %, HU chart vs HU solver.
import file from '../../src/lib/nash-charts.json';
import { decodeChart, ChartFile, formatChartValue, buildNashChart } from '../../src/lib/nashChart';
import { HAND_BY_LABEL, HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';

const f = file as unknown as ChartFile;
const KEY = ['22','55','A2o','A2s','A9o','K9s','K2s','K9o','Q7s','QTo','J9s','T9s','76s','54s','KTo','Q2s','J8o','98o','72o','32o'];
const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
const pct = (row: number[], s: number) => { let c = 0; for (const h of HAND_CLASSES) if (row[h.index] >= s) c += h.combos.length; return (100 * c / 1326).toFixed(1); };
for (const [k, e] of Object.entries(f.charts)) {
  const c = decodeChart(e);
  console.log(`\n=== ${k} labels ${c.labels.join(',')}`);
  for (let p = 0; p < c.push.length; p++) {
    const gp = c.pushGaps[p].map((h) => HAND_CLASSES[h].label);
    const gc = c.callGaps[p].map((h) => HAND_CLASSES[h].label);
    console.log(`${c.labels[p]} push: ` + KEY.map((l) => `${l}=${formatChartValue(c.push[p][idx(l)])}`).join(' ')
      + ` | %@10=${pct(c.push[p],10)} %@15=${pct(c.push[p],15)} %@20=${pct(c.push[p],20)}`);
    console.log(`   gaps push(${gp.length}): ${gp.join(' ')}`);
    console.log(`   BB call vs ${c.labels[p]}: ` + KEY.map((l) => `${l}=${formatChartValue(c.call[p][idx(l)])}`).join(' ') + ` | %@10=${pct(c.call[p],10)}`);
    console.log(`   gaps call(${gc.length}): ${gc.join(' ')}`);
  }
}
if (process.argv.includes('--hu')) {
  const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
  const hu = buildNashChart(m, { n: 2, ante: { type: 'none', amount: 0 } });
  console.log('\n=== HU no ante');
  const ALL = ['22','A2o','K2s','K2o','K5o','K9o','Q2s','Q5s','Q2o','Q7o','J2s','J2o','J7o','T2s','T6o','92s','93o','82s','85o','72s','72o','62s','64o','52s','53o','42s','43o','32s','32o','T9o','98o','87o','76o','65o','54o'];
  console.log('push: ' + ALL.map((l) => `${l}=${formatChartValue(hu.push[0][idx(l)])}`).join(' '));
  const CALL = ['22','33','44','A2o','A5o','A9o','K2s','K9s','K2o','K7o','KTo','Q8s','QTo','QJo','J9s','JTo','T9s','98s','76s'];
  console.log('call: ' + CALL.map((l) => `${l}=${formatChartValue(hu.call[0][idx(l)])}`).join(' '));
  console.log('gaps push', hu.pushGaps[0].map((h) => HAND_CLASSES[h].label).join(' '), 'call', hu.callGaps[0].map((h) => HAND_CLASSES[h].label).join(' '));
  for (const s of [5, 10, 15, 20]) {
    const r = solveMultiPushFold(m, { stacks: [s, s], ante: { type: 'none', amount: 0 }, mode: 'chipEV' });
    const pp = (row: number[]) => (100 * HAND_CLASSES.reduce((a, h) => a + row[h.index] * h.combos.length, 0) / 1326).toFixed(1);
    console.log(`HU ${s}bb push% ${pp(r.push[0])} call% ${pp(r.call[0][1])} mixed: ` + HAND_CLASSES.filter((h) => r.push[0][h.index] > 0.02 && r.push[0][h.index] < 0.98).map((h) => `${h.label}:${r.push[0][h.index].toFixed(2)}`).join(' '));
  }
}
