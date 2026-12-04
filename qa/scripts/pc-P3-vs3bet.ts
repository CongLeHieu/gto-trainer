// poker-critic P3-1a: opener's response to a responder's small 3-bet (vs3bet) and to a jam (vsResponderJam), shipped vs prototype.
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import * as ship from '../../src/lib/preflop';
import * as proto from './pc-P3-proto-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const [S, k, j] = process.argv.slice(2, 5).map(Number);
const rz = process.argv[5] ? JSON.parse(process.argv[5]) : undefined;
const r = (rz ? proto : ship).solvePreflopOpener(m, { n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: rz }, k);
const open = r.open.freq[1];
const w = (f: ArrayLike<number>) => HAND_CLASSES.reduce((a, h) => a + f[h.index] * open[h.index] * h.combos.length, 0);
const tot = w(new Float64Array(169).fill(1));
for (const [name, s] of [['vs 3-bet', r.vs3bet[j]], ['vs jam', r.vsResponderJam[j]]] as const) {
  if (!s) continue;
  console.log(`${S}bb ${r.labels[k]} ${name} of ${r.labels[j]}: ` + s.actions.map((a, i) => `${a} ${(100 * w(s.freq[i]) / tot).toFixed(1)}%`).join(' / ') + ' (of the raising range)');
}
