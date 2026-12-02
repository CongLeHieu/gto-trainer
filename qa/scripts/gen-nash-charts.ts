// Generates src/lib/nash-charts/<file>.json: the precomputed push/fold Nash charts (B-4) of SHIPPED_SETUPS (every table
// size × no ante / BB ante 1bb / classic ante 12.5%, plus HU with a 10% ante), chipEV, uniform stacks 1..20bb step 0.5,
// solved to CHART_TARGET and classified by EV margin (see src/lib/nashChart.ts). One file (one lazy chunk) per setup.
//
// Usage (from the repo root; the 9-max charts take ~1 min each, run in parallel):
//   node node_modules/vite-node/vite-node.mjs qa/scripts/gen-nash-charts.ts            # every setup
//   node node_modules/vite-node/vite-node.mjs qa/scripts/gen-nash-charts.ts nash-9-bb-1  # only these files
//   ls-free parallel run: printf '%s\n' nash-9-none-0 nash-9-bb-1 ... | xargs -P 4 -I{} node node_modules/vite-node/vite-node.mjs qa/scripts/gen-nash-charts.ts {}
//
// Re-run whenever the solver, the equity / tie matrices or the chart method change (tests/nashChart.test.ts checks
// the shipped files against direct solves).
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { TieMatrixData, withTies } from '../../src/lib/pushfoldMulti';
import { buildNashChart, chartFileName, encodeChartFile, SHIPPED_SETUPS } from '../../src/lib/nashChart';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';

const DIR = new URL('../../src/lib/nash-charts/', import.meta.url).pathname;
mkdirSync(DIR, { recursive: true });
const only = process.argv.slice(2);
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
for (const setup of SHIPPED_SETUPS) {
  const name = chartFileName(setup);
  if (only.length && !only.includes(name)) continue;
  const t0 = performance.now();
  const chart = buildNashChart(m, setup);
  writeFileSync(`${DIR}${name}.json`, JSON.stringify(encodeChartFile(chart)) + '\n');
  const rows = [...chart.push, ...chart.call.flat().filter((r) => r !== null)];
  const islands = rows.reduce((a, r) => a + Object.keys(r!.islands).length, 0);
  const mixed = rows.reduce((a, r) => a + r!.mixed.length, 0);
  console.log(`${name}: ${((performance.now() - t0) / 1000).toFixed(1)} s, ${islands} non-monotone cells, ${mixed} mixed cells`);
}
