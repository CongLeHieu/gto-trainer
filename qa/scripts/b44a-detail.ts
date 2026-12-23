// poker-critic B-44a: full node rows (freq + EV per action) for selected classes.
import { solvePreflopOpener, PreflopGame } from '../../src/lib/preflop';
import { HAND_CLASSES, HAND_BY_LABEL } from '../../src/lib/hands';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const [n, S, k, j, node, hands, ante = 'bb', extra = ''] = process.argv.slice(2);
const g: PreflopGame = { n: +n, stackBb: +S, ante: ante === 'none' ? { type: 'none', amount: 0 } : { type: 'bb', amount: 1 }, openBb: 2 };
if (extra.includes('nostack')) g.realization = { commitSpr: 0 };
const r: any = solvePreflopOpener(m as any, g, +k);
const s = node === 'open' ? r.open : r[node][+j];
console.log(node, s.actions.join('/'), s.sizes.join('/'));
const C = HAND_CLASSES.map((h) => h.combos.length);
if (hands === 'range') {
  // weighted composition of the reach into the node for opener (reach = raise*vs3bet[raise]) or 3bettor
  const own = node === 'vs5bet' ? r.open.freq[1].map((x: number, i: number) => x * r.vs3bet[+j].freq[r.vs3bet[+j].actions.indexOf('raise')][i])
    : node === 'vs4betRaise' || node === 'vs4bet' ? r.vsRaise[+j].freq[r.vsRaise[+j].actions.indexOf('raise')] : r.open.freq[1];
  let tot = 0; for (let i = 0; i < 169; i++) tot += own[i] * C[i];
  console.log('combos reaching', tot.toFixed(2));
  HAND_CLASSES.filter((h) => own[h.index] * C[h.index] > 0.05).forEach((h) => console.log(h.label, 'combos', (own[h.index] * C[h.index]).toFixed(2), s.actions.map((a: string, ai: number) => `${a} ${s.freq[ai][h.index].toFixed(2)} ev ${s.ev[ai][h.index].toFixed(2)}`).join(' | ')));
} else for (const l of hands.split(',')) {
  const h = HAND_BY_LABEL.get(l)!.index;
  console.log(l, s.actions.map((a: string, ai: number) => `${a} ${s.freq[ai][h].toFixed(2)} ev ${s.ev[ai][h].toFixed(2)}`).join(' | '));
}
