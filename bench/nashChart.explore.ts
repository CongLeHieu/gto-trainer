// B-4 perf exploration (not part of `npm run bench`): where the on-demand Nash chart time goes and what the proposed
// speed-ups would buy. Usage: node node_modules/vite-node/vite-node.mjs bench/nashChart.explore.ts [n] [anteType] [amount] [mode]
//   mode = profile (default): per-stack time / iterations; target: chart diff vs looser solver targets;
//   coarse: how many half-step solves a 1bb grid + refine would still need; part=i/k: solve grid slice i of k (parallel test).
import { loadEquityMatrix, EquityMatrixData } from '../src/lib/pushfold';
import { solveMultiPushFold, TieMatrixData, withTies } from '../src/lib/pushfoldMulti';
import { buildNashChart, chartGame, CHART_GRID, CHART_THRESHOLD, ChartSetup, NashChart } from '../src/lib/nashChart';
import matrixData from '../src/lib/equity-matrix.json';
import tieData from '../src/lib/equity-ties.json';

const [n = '9', type = 'bb', amount = '1', mode = 'profile'] = process.argv.slice(2);
const setup: ChartSetup = { n: +n, ante: { type: type as ChartSetup['ante']['type'], amount: +amount } };
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const now = () => performance.now();

const diff = (a: NashChart, b: NashChart) => {
  let cells = 0, maxBb = 0;
  for (const kind of ['push', 'call'] as const) a[kind].forEach((row, k) => row.forEach((v, h) => {
    const d = Math.abs(v - b[kind][k][h]); if (d > 0) { cells++; maxBb = Math.max(maxBb, d); }
  }));
  return { cells, of: 2 * (setup.n - 1) * 169, maxBb };
};

if (mode === 'profile') {
  const rows: string[] = [];
  let tot = 0;
  for (const s of CHART_GRID) {
    const t = now();
    const r = solveMultiPushFold(m, chartGame(setup, s));
    const dt = now() - t; tot += dt;
    rows.push(`${s}\t${dt.toFixed(0)}ms\tit=${r.iterations.reduce((a, b) => a + b, 0)}\tmaxSeat=${Math.max(...r.iterations)}\tconv=${r.converged}`);
  }
  console.log(rows.join('\n')); console.log(`total ${tot.toFixed(0)} ms`);
} else if (mode === 'target') {
  let t = now(); const base = buildNashChart(m, setup); const tb = now() - t;
  console.log(`target 0.002 (default): ${tb.toFixed(0)} ms`);
  for (const target of [0.005, 0.01, 0.02]) {
    t = now(); const c = buildNashChart(m, setup, { target }); const dt = now() - t;
    console.log(`target ${target}: ${dt.toFixed(0)} ms (${(tb / dt).toFixed(2)}x), diff vs default`, diff(base, c));
  }
} else if (mode === 'coarse') {
  // Frequencies at every half-step; a 1bb coarse grid (1,2,...,20) needs the half-step between two coarse stacks
  // whenever some class/position flips across the threshold inside that interval.
  const freq = CHART_GRID.map((s) => {
    const r = solveMultiPushFold(m, chartGame(setup, s));
    return [...r.push, ...r.call.slice(0, setup.n - 1).map((c) => c[setup.n - 1])];
  });
  let need = 0, intervals = 0;
  for (let g = 0; g + 2 < CHART_GRID.length; g += 2) {
    intervals++;
    const a = freq[g], mid = freq[g + 1], b = freq[g + 2];
    const flips = a.some((row, r) => row.some((_, h) => (a[r][h] >= CHART_THRESHOLD) !== (b[r][h] >= CHART_THRESHOLD)
      || (mid[r][h] >= CHART_THRESHOLD) !== (a[r][h] >= CHART_THRESHOLD)));
    if (flips) need++;
  }
  console.log(`coarse 1bb grid: ${intervals + 1} solves + ${need}/${intervals} refine solves = ${intervals + 1 + need} vs ${CHART_GRID.length}`);
} else if (mode.startsWith('part=')) {
  const [i, k] = mode.slice(5).split('/').map(Number);
  const grid = CHART_GRID.filter((_, g) => g % k === i); // interleaved: balances the per-stack cost
  const t = now(); buildNashChart(m, setup, { grid }); console.log(`part ${i}/${k}: ${grid.length} stacks ${(now() - t).toFixed(0)} ms`);
}
