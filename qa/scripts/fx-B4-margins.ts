// Fixer B-4 exploration: EV margins (shove − fold) vs solver target for boundary hands. Not part of the test suite.
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { solveMultiPushFold, TieMatrixData, withTies } from '../../src/lib/pushfoldMulti';
import { HAND_BY_LABEL } from '../../src/lib/hands';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';

const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const [n, type, amount, stack] = [+(process.argv[2] ?? 9), (process.argv[3] ?? 'none') as 'none', +(process.argv[4] ?? 0), +(process.argv[5] ?? 16)];
const hands = (process.argv[6] ?? 'A3s,99,A5s,AJo').split(',');
const k = +(process.argv[7] ?? 0);
for (const [target, maxIterations] of [[0.002, 1000], [0.0005, 3000], [0.0002, 3000], [0.00005, 10000]]) {
  const t0 = performance.now();
  const r = solveMultiPushFold(m, { stacks: Array(n).fill(stack), ante: { type, amount }, mode: 'chipEV' }, { target, maxIterations, margins: true });
  const ms = performance.now() - t0;
  console.log(`target ${target}: ${ms.toFixed(0)} ms conv=${r.converged} it=${r.iterations.join(',')}`);
  for (const h of hands) {
    const i = HAND_BY_LABEL.get(h)!.index;
    console.log(`  ${h}: freq ${r.push[k][i].toFixed(3)} margin ${r.margins!.push[k][i].toFixed(5)}`);
  }
}
