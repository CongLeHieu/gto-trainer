// poker-critic B-4: rebuild shipped charts at a 10x tighter exploitability target and diff against the shipped file;
// also list fold intervals of non-monotone cells.
import file from '../../src/lib/nash-charts.json';
import { decodeChart, ChartFile, buildNashChart, formatChartValue, CHART_GRID } from '../../src/lib/nashChart';
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { chartGame } from '../../src/lib/nashChart';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const key = process.argv[2] ?? '9|bb|1';
const [n, type, amount] = key.split('|');
const setup = { n: +n, ante: { type: type as any, amount: +amount } };
const shipped = decodeChart((file as unknown as ChartFile).charts[key]);
const tight = buildNashChart(m, setup, { target: 0.0002 });
for (const kind of ['push', 'call'] as const) {
  let diff = 0, big = 0; const ex: string[] = [];
  for (let k = 0; k < setup.n - 1; k++) for (let h = 0; h < 169; h++) {
    const a = shipped[kind][k][h], b = tight[kind][k][h];
    if (a !== b) { diff++; if (Math.abs(a - b) >= 2) { big++; if (ex.length < 25) ex.push(`${shipped.labels[k]} ${HAND_CLASSES[h].label} ${formatChartValue(a)}→${formatChartValue(b)}`); } }
  }
  console.log(`${key} ${kind}: cells differing ${diff}/${(setup.n - 1) * 169}, |Δ|≥2bb ${big}: ${ex.join('; ')}`);
  console.log(`  gaps shipped ${shipped[kind === 'push' ? 'pushGaps' : 'callGaps'].flat().length} tight ${tight[kind === 'push' ? 'pushGaps' : 'callGaps'].flat().length}`);
}
// fold intervals for tight-chart push gaps
const solves = CHART_GRID.map((s) => solveMultiPushFold(m, chartGame(setup, s), { target: 0.0002 }).push);
for (let k = 0; k < setup.n - 1; k++) for (const h of tight.pushGaps[k]) {
  const on = CHART_GRID.filter((_, g) => solves[g][k][h] >= 0.5);
  // compress into intervals
  const iv: string[] = []; let st = -1;
  CHART_GRID.forEach((s, g) => { const inn = solves[g][k][h] >= 0.5; if (inn && st < 0) st = s; if (!inn && st >= 0) { iv.push(`${st}-${CHART_GRID[g - 1]}`); st = -1; } });
  if (st >= 0) iv.push(`${st}-20`);
  console.log(`  ${tight.labels[k]} ${HAND_CLASSES[h].label}: shove at ${iv.join(', ')} (chart shows ${formatChartValue(tight.push[k][h])}*) n=${on.length}`);
}
