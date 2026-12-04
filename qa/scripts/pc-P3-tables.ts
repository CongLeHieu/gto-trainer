// poker-critic P3-1a: UTG / BTN RFI and BB defence vs BTN across table sizes and antes, shipped vs prototype.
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
const lib = rz ? proto : ship;
const S = 25;
for (const [n, ante] of [[9, { type: 'bb', amount: 1 }], [6, { type: 'bb', amount: 1 }], [8, { type: 'classic', amount: 0.125 }], [8, { type: 'none', amount: 0 }]] as const) {
  const g = { n, stackBb: S, ante: { ...ante }, openBb: 2, realization: rz };
  const u = lib.solvePreflopOpener(m, g, 0), b = lib.solvePreflopOpener(m, g, n - 3);
  const nf = (f: Float64Array) => pct(f.map((x) => 1 - x)).toFixed(1);
  console.log(`${rz ? 'proto' : 'ship '} ${n}-max ${ante.type} ${S}bb: UTG RFI ${nf(u.open.freq[0])} BTN RFI ${nf(b.open.freq[0])} | BB def vs UTG ${nf(u.vsRaise[n - 1]!.freq[0])} vs BTN ${nf(b.vsRaise[n - 1]!.freq[0])}`);
}
