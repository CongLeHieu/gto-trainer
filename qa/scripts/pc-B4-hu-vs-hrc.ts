// poker-critic B-4: HU Nash chart (nashChart.buildNashChart, n=2) vs published HoldemResources HU push/fold tables
// (qa/scripts/pc-B4-hrc-hu.json, scraped from holdemresources.net/hune; values continuous, "20+" = all).
import ref from './pc-B4-hrc-hu.json';
import { buildNashChart, formatChartValue, CHART_PLUS } from '../../src/lib/nashChart';
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const target = Number(process.argv[2] ?? 0.002);
const R = ref as Record<string, string[]>;
const parse = (s: string) => s === '20+' ? CHART_PLUS : s.startsWith('*') ? NaN : Math.floor(Number(s) * 2) / 2;
for (const [name, ante] of [['hu_none', { type: 'none', amount: 0 }], ['hu_a10', { type: 'classic', amount: 0.1 }]] as const) {
  const c = buildNashChart(m, { n: 2, ante: { ...ante } }, { target });
  for (const kind of ['push', 'call'] as const) {
    const refRow = R[`${name}_${kind}`].map(parse);
    let exact = 0, half = 0, one = 0, cnt = 0; const bad: string[] = []; let sumAbs = 0;
    for (let h = 0; h < 169; h++) {
      const r = refRow[h]; if (Number.isNaN(r)) continue; cnt++;
      const o = c[kind][0][h]; const d = Math.abs(o - r); sumAbs += d;
      if (d === 0) exact++; else if (d <= 0.5) half++; else if (d <= 1) one++; else bad.push(`${HAND_CLASSES[h].label} ours ${formatChartValue(o)} HRC ${R[`${name}_${kind}`][h]}`);
    }
    console.log(`${name} ${kind} (target ${target}): n=${cnt} exact(grid-floored)=${exact} ±0.5=${half} ±1=${one} >1bb=${bad.length} meanAbs=${(sumAbs / cnt).toFixed(2)}`);
    if (bad.length) console.log('   ' + bad.join('; '));
    const gaps = (kind === 'push' ? c.pushGaps : c.callGaps)[0].map((h) => HAND_CLASSES[h].label);
    console.log(`   our gaps: ${gaps.join(' ')}`);
  }
}
