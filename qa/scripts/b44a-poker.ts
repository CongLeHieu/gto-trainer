// poker-critic B-44a: 4-bet / 5-bet frequencies and ranges of the new preflop tree.
import { solvePreflopOpener, preflopSizes, PreflopGame, PreflopNodeSolution } from '../../src/lib/preflop';
import { HAND_CLASSES, rangePercent } from '../../src/lib/hands';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const [n, S, k, jsArg, ante = 'bb', open = '2', extra = ''] = process.argv.slice(2);
const g: PreflopGame = { n: +n, stackBb: +S, ante: ante === 'none' ? { type: 'none', amount: 0 } : ante === 'classic' ? { type: 'classic', amount: 0.125 } : { type: 'bb', amount: 1 }, openBb: +open };
if (extra.includes('nostack')) g.realization = { commitSpr: 0 };
if (extra.includes('no4')) g.fourBet = false;
const r = solvePreflopOpener(m as any, g, +k);
const C = HAND_CLASSES.map((h) => h.combos.length);
const pctOf = (f: ArrayLike<number>, reach?: ArrayLike<number>) => { let a = 0, b = 0; for (let i = 0; i < 169; i++) { const w = C[i] * (reach ? reach[i] : 1); a += w * f[i]; b += w; } return (100 * a / b).toFixed(1); };
const list = (f: ArrayLike<number>, reach: ArrayLike<number>, thr = 0.25) => HAND_CLASSES.filter((h) => reach[h.index] > 0.005 && f[h.index] >= thr).map((h) => `${h.label}${f[h.index] < 0.95 ? ':' + f[h.index].toFixed(2) : ''}`).join(' ');
const show = (name: string, s: PreflopNodeSolution | null, reach: ArrayLike<number>) => {
  if (!s) { console.log(name, 'null'); return; }
  console.log(`  ${name} [${s.actions.join('/')}] sizes ${s.sizes.join('/')} reach ${pctOf(reach)}% of all hands`);
  s.actions.forEach((a, ai) => { if (a !== 'fold') console.log(`    ${a} ${pctOf(s.freq[ai], reach)}%: ${list(s.freq[ai], reach)}`); });
  console.log(`    fold ${pctOf(s.freq[0], reach)}%`);
};
const sz = preflopSizes(g, +k);
console.log(`n${n} ${S}bb ante ${ante} open ${open} opener ${r.labels[+k]} expl ${r.exploitability.toFixed(4)} it ${r.iterations} ${extra}`);
console.log(`  RFI raise ${pctOf(r.open.freq[1])}% allin ${pctOf(r.open.freq[2] ?? new Float64Array(169))}%`);
console.log(`  open allin range: ${list(r.open.freq[2] ?? new Float64Array(169), new Float64Array(169).fill(1), 0.1)}`);
const raise = r.open.freq[1];
for (const j of (jsArg ?? '').split(',').map(Number)) {
  console.log(` responder ${r.labels[j]} 3bet ${sz.threeBet[j]} 4bet ${sz.fourBet[j]}`);
  const vr = r.vsRaise[j]!; show('vsRaise', vr, new Float64Array(169).fill(1));
  const ri = vr.actions.indexOf('raise'); if (ri < 0) continue;
  const r3 = vr.freq[ri];
  show('vs3bet(opener)', r.vs3bet[j], raise);
  const v3 = r.vs3bet[j]!; const fi = v3.actions.indexOf('raise');
  show('vs4betJam(3bettor)', r.vs4bet[j], r3);
  if (r.vs4betRaise[j]) {
    show('vs4betRaise(3bettor)', r.vs4betRaise[j], r3);
    const reach5 = raise.map((x, i) => x * v3.freq[fi][i]);
    show('vs5bet(opener)', r.vs5bet[j], reach5);
  }
}
