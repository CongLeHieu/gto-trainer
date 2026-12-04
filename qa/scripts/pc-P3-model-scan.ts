// poker-critic P3-1a: scan realization models (prototype solver) for BB defence and RFI at one stack.
// usage: vite-node qa/scripts/pc-P3-model-scan.ts <stack> <json list of partial RealizationModel>
import { HAND_CLASSES, HAND_BY_LABEL } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import { solvePreflopOpener, PreflopGame, RealizationModel } from './pc-P3-proto-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const S = Number(process.argv[2] ?? 25);
const models: Partial<RealizationModel>[] = JSON.parse(process.argv[3] ?? '[{}]');
const openers = (process.argv[4] ?? '0,4,5').split(',').map(Number);
for (const rz of models) {
  const g: PreflopGame = { n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: rz };
  const t0 = Date.now();
  const out: string[] = [];
  for (const k of openers) {
    const r = solvePreflopOpener(m, g, k);
    const bb = r.vsRaise[7]!;
    const d = (i: number) => pct(bb.freq[i]).toFixed(0);
    out.push(`${r.labels[k]} RFI ${pct(r.open.freq[0].map((x) => 1 - x)).toFixed(1)} (j${pct(r.open.freq[2]).toFixed(0)}) | BB def ${pct(bb.freq[0].map((x) => 1 - x)).toFixed(1)} [c${d(1)} ${bb.actions.includes('raise') ? '3b' + d(2) + ' ' : ''}j${d(bb.actions.length - 1)}]${r.converged ? '' : ' NC'}`);
    if (k === 5) {
      const ev = (l: string) => (bb.ev[1][I(l)] - bb.ev[0][I(l)]).toFixed(2);
      out.push('   call-vs-fold EV: ' + ['72o', '93o', 'T4o', 'J5o', 'Q6o', 'K4o', 'Q9o', '63s', '32s', 'A2o', '22'].map((l) => `${l} ${ev(l)}`).join(' '));
    }
  }
  console.log(`${S}bb ${JSON.stringify(rz)} (${Date.now() - t0} ms)\n  ` + out.join('\n  '));
}
