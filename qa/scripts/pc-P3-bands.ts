// poker-critic P3-1a: would the prototype realization model pass the §5.4 15bb parity band (Nash push margin ≥ +1bb
// played ≥ 95%) and 72o UTG ≤ 1%? Prints violations only.
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { HAND_CLASSES, HAND_BY_LABEL } from '../../src/lib/hands';
import * as proto from './pc-P3-proto-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const rz = JSON.parse(process.argv[2] ?? '{"gamma":2.3,"sprNone":0,"sprFull":3}');
const pf = solveMultiPushFold(m, { stacks: new Array(8).fill(15), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' }, { target: 0.0002, maxIterations: 3000, margins: true });
let bad = 0;
for (let k = 0; k < 7; k++) {
  const r = proto.solvePreflopOpener(m, { n: 8, stackBb: 15, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: rz }, k);
  for (const h of HAND_CLASSES) {
    const mg = pf.margins!.push[k][h.index];
    if (mg >= 1 && 1 - r.open.freq[0][h.index] < 0.95) { bad++; console.log(`  ${r.labels[k]} ${h.label} margin ${mg.toFixed(2)} played ${(1 - r.open.freq[0][h.index]).toFixed(2)}`); }
  }
  if (k === 0) console.log('UTG 72o played', (1 - r.open.freq[0][HAND_BY_LABEL.get('72o')!.index]).toFixed(3));
}
console.log('15bb parity violations:', bad);
