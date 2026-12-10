// poker-critic dogfood 2026-12-10, B-62 probe: BTN 25bb continuation strategies / EVs of selected hands after its raise.
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import { solvePreflopOpener } from '../../src/lib/preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const r = solvePreflopOpener(m, { n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 5);
for (const l of ['98s', '76s', '54s', 'K2o', 'Q8o', 'A5o']) {
  const h = I(l);
  const parts = [6, 7].map((j) => {
    const vj = r.vsResponderJam[j]!;
    return `vs ${r.labels[j]} jam: call ${vj.freq[1][h].toFixed(2)} EVc−f ${(vj.ev[1][h] - vj.ev[0][h]).toFixed(2)}`;
  });
  console.log(`${l}: raise−fold ${(r.open.ev[1][h] - r.open.ev[0][h]).toFixed(2)} allin−fold ${(r.open.ev[2][h] - r.open.ev[0][h]).toFixed(2)} | ${parts.join(' | ')}`);
}
