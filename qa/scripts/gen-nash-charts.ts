// Generates src/lib/nash-charts.json: the precomputed push/fold Nash charts (B-4) for 9-max and 8-max × no ante /
// BB ante 1bb / classic ante 12.5%, chipEV, uniform stacks 1..20bb step 0.5 (see src/lib/nashChart.ts).
//
// Usage (from the repo root; ~2 min on one core):
//   node node_modules/vite-node/vite-node.mjs qa/scripts/gen-nash-charts.ts
//
// Re-run whenever the solver, the equity / tie matrices or the chart method change (tests/nashChart.test.ts checks
// the shipped file against direct solves).
import { writeFileSync } from 'node:fs';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { TieMatrixData, withTies } from '../../src/lib/pushfoldMulti';
import {
  buildNashChart, CHART_MAX, CHART_MIN, CHART_STEP, CHART_THRESHOLD, chartKey, ChartFile, encodeChart, SHIPPED_SETUPS,
} from '../../src/lib/nashChart';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';

const OUT = new URL('../../src/lib/nash-charts.json', import.meta.url).pathname;
/** The solver's default exploitability target (bb per opening seat). */
const TARGET = 0.002;

const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const file: ChartFile = {
  grid: { min: CHART_MIN, max: CHART_MAX, step: CHART_STEP }, threshold: CHART_THRESHOLD, target: TARGET, charts: {},
};
for (const setup of SHIPPED_SETUPS) {
  const t0 = performance.now();
  const chart = buildNashChart(m, setup, { target: TARGET });
  file.charts[chartKey(setup)] = encodeChart(chart);
  const gaps = chart.pushGaps.flat().length + chart.callGaps.flat().length;
  console.log(`${chartKey(setup)}: ${((performance.now() - t0) / 1000).toFixed(1)} s, ${gaps} non-monotone class/position cells`);
}
writeFileSync(OUT, JSON.stringify(file) + '\n');
console.log(`wrote ${OUT}`);
