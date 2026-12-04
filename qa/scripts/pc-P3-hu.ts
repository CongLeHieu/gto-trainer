// poker-critic P3-1a: heads-up open / BB defence, shipped vs prototype realization.
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import * as ship from '../../src/lib/preflop';
import * as proto from './pc-P3-proto-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
const rz = process.argv[2] ? JSON.parse(process.argv[2]) : undefined;
for (const S of [15, 25, 40, 60]) {
  const r = (rz ? proto : ship).solvePreflopOpener(m, { n: 2, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: rz }, 0);
  const o = r.open, b = r.vsRaise[1]!;
  console.log(`HU ${S}bb ${rz ? 'proto' : 'ship'}: SB ${o.actions.map((a, i) => `${a} ${pct(o.freq[i]).toFixed(1)}`).join(' / ')} | BB vs 2bb ${b.actions.map((a, i) => `${a}${b.sizes[i] ? '(' + b.sizes[i] + ')' : ''} ${pct(b.freq[i]).toFixed(1)}`).join(' / ')}`);
}
