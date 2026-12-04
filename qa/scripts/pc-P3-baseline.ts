// poker-critic P3-1a: ranges of the shipped preflop model (8-max BB ante 1bb, open 2bb, chipEV), or of the prototype
// realization model when a realization JSON is given: vite-node pc-P3-baseline.ts <stacks> <flats> [realization json]
import { HAND_CLASSES, HAND_BY_LABEL } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import * as ship from '../../src/lib/preflop';
import * as proto from './pc-P3-proto-preflop';
type PreflopGame = ship.PreflopGame; type PreflopNodeSolution = ship.PreflopNodeSolution;
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const mix = (s: PreflopNodeSolution) => s.actions.map((a, i) => `${a}${s.sizes[i] ? '(' + s.sizes[i] + ')' : ''} ${pct(s.freq[i]).toFixed(1)}`).join(' / ');
const stacks = (process.argv[2] ?? '20,25,40,60').split(',').map(Number);
const flats = (process.argv[3] ?? 'bb') as 'bb' | 'all';
const rz = process.argv[4] ? JSON.parse(process.argv[4]) : undefined;
const solvePreflopOpener = rz ? proto.solvePreflopOpener : ship.solvePreflopOpener;
for (const S of stacks) {
  const g: PreflopGame = { n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, flats, realization: rz };
  const rfi: string[] = [];
  const t0 = Date.now();
  const res = [0, 1, 2, 3, 4, 5, 6].map((k) => solvePreflopOpener(m, g, k));
  for (const r of res) rfi.push(`${r.labels[r.k]} ${pct(r.open.freq[0].map((x) => 1 - x)).toFixed(1)} (jam ${pct(r.open.freq[2]).toFixed(1)}${r.converged ? '' : ' NC'})`);
  console.log(`\n=== ${S}bb flats=${flats} ${rz ? JSON.stringify(rz) : 'shipped'} (${Date.now() - t0} ms) RFI: ${rfi.join(' | ')}`);
  for (const [k, j] of [[0, 7], [3, 7], [4, 7], [5, 7], [6, 7], [5, 6], [4, 5], [4, 6], [0, 1], [3, 4]]) {
    const v = res[k].vsRaise[j]!;
    console.log(`  ${res[k].labels[j]} vs ${res[k].labels[k]}: defend ${pct(v.freq[0].map((x) => 1 - x)).toFixed(1)} = ${mix(v)}`);
  }
  const bb = res[5].vsRaise[7]!;
  const show = ['72o', '32o', 'T2o', 'J4o', 'Q2o', 'K2o', '93o', '54s', 'A2o', 'AA', 'AKs', 'QQ', '76s'];
  console.log('  BB vs BTN per hand (freq fold/call/3b/jam; EV vs fold):', show.map((l) => `${l} ${bb.freq.map((f) => f[I(l)].toFixed(2)).join('/')} ${(bb.ev[1][I(l)] - bb.ev[0][I(l)]).toFixed(2)}`).join('; '));
}
