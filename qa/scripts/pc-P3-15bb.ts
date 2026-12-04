// poker-critic P3-1a: 15bb preflop (raise / jam / fold) vs multiway push/fold Nash (8-max BB ante 1bb, chipEV).
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import * as ship from '../../src/lib/preflop';
import * as proto from './pc-P3-proto-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
const S = Number(process.argv[2] ?? 15);
const rz = process.argv[3] ? JSON.parse(process.argv[3]) : undefined;
const pf = solveMultiPushFold(m, { stacks: new Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' }, { target: 0.0005 });
for (let k = 0; k < 7; k++) {
  const r = (rz ? proto : ship).solvePreflopOpener(m, { n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: rz }, k);
  const push = pf.push[k];
  const lost = HAND_CLASSES.filter((h) => push[h.index] > 0.5 && r.open.freq[0][h.index] > 0.5).map((h) => h.label);
  const bbCall = r.vsRaise[7]!;
  console.log(`${S}bb ${r.labels[k]}: raise ${pct(r.open.freq[1]).toFixed(1)} jam ${pct(r.open.freq[2]).toFixed(1)} total ${pct(r.open.freq[0].map((x) => 1 - x)).toFixed(1)} | Nash push ${pct(push).toFixed(1)} | Nash-push hands folded: ${lost.join(' ') || '-'} | BB vs raise defend ${pct(bbCall.freq[0].map((x) => 1 - x)).toFixed(1)} | expl ${r.exploitability.toFixed(4)}`);
}
