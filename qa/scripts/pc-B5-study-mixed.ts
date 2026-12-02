// poker-critic B-5: number of "mixed" classes shown by rangeSummary at the default vs a tighter solve target.
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold, MultiGame } from '../../src/lib/pushfoldMulti';
import { studyReport, rangeSummary } from '../../src/lib/study';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const games: [string, MultiGame, any][] = [
  ['HU10 SB', { stacks: [10, 10], ante: { type: 'none', amount: 0 }, mode: 'chipEV' }, { action: 'open', hero: 0, opener: 0 }],
  ['HU10 BB', { stacks: [10, 10], ante: { type: 'none', amount: 0 }, mode: 'chipEV' }, { action: 'call', hero: 1, opener: 0 }],
  ['9max10 UTG', { stacks: Array(9).fill(10), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' }, { action: 'open', hero: 0, opener: 0 }],
  ['9max10 BB v BTN', { stacks: Array(9).fill(10), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' }, { action: 'call', hero: 8, opener: 6 }],
];
for (const [name, g, node] of games) for (const target of [0.002, 0.0002]) {
  const t0 = Date.now();
  const res = solveMultiPushFold(m, g, { evs: true, target, maxIterations: 20000 });
  const s = rangeSummary(studyReport(m, g, res, node));
  console.log(`${name} target ${target}: ${Date.now() - t0} ms, range ${s.pct.toFixed(1)}%, pure ${s.pure} mixed ${s.mixed} never ${s.never}`);
}
