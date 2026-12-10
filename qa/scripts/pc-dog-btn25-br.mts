// poker-critic dogfood 2026-12-10, B-62: reported EV(raise) (average continuation) vs EV(raise) with best-response
// continuation, BTN 25bb (prototype copy = shipped solver + brRaise export). usage: [variant json]
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import { solvePreflopOpener } from './pc-dog-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const S = Number(process.argv[2] ?? 25), k = Number(process.argv[3] ?? 5);
const RANKS = '23456789TJQKA';
const playability = (conn: number, off: number) => HAND_CLASSES.map((h) => {
  if (h.type === 'pair') return 0;
  const gap = RANKS.indexOf(h.label[0]) - RANKS.indexOf(h.label[1]) - 1;
  return h.type === 'suited' ? conn * Math.max(0, 1 - gap / 4) : -off * Math.min(1, Math.max(0, gap - 2) / 5);
});
// argv[5]: realization JSON; "play": [conn, off] → classDelta. argv[6]: flats 'bb' | 'all'.
const rzIn = JSON.parse(process.argv[5] ?? '{}');
if (rzIn.play) { rzIn.classDelta = playability(rzIn.play[0], rzIn.play[1]); delete rzIn.play; }
const flats = (process.argv[6] ?? 'bb') as 'bb' | 'all';
const r = solvePreflopOpener(m, { n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: rzIn, flats }, k);
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
console.log(`RFI ${pct(r.open.freq[0].map((x) => 1 - x)).toFixed(1)}%  BB defend ${pct(r.vsRaise[r.n - 1]!.freq[0].map((x) => 1 - x)).toFixed(1)}%  SB jam ${pct(r.vsRaise[r.n - 2]!.freq[r.vsRaise[r.n - 2]!.actions.length - 1]).toFixed(1)}%  BB jam ${pct(r.vsRaise[r.n - 1]!.freq[r.vsRaise[r.n - 1]!.actions.length - 1]).toFixed(1)}%`);
const fold = r.open.ev[0][0];
const rows = HAND_CLASSES.map((h) => ({ l: h.label, f: 1 - r.open.freq[0][h.index], rep: r.open.ev[1][h.index] - fold, br: r.brRaise![h.index] - fold, jam: r.open.ev[2][h.index] - fold }));
const bad = rows.filter((x) => x.br - x.rep > 0.05).sort((a, b) => (b.br - b.rep) - (a.br - a.rep));
console.log(`${S}bb ${r.labels[k]}: ${bad.length} classes whose reported raise EV is understated by > 0.05bb (vs best-response continuation)`);
if (process.argv[7] === 'v') console.log(bad.slice(0, 25).map((x) => `${x.l} played ${(100 * x.f).toFixed(0)}% rep ${x.rep.toFixed(2)} br ${x.br.toFixed(2)}`).join('\n'));
for (const l of (process.argv[4] ?? "98s,87s,76s,65s,54s,T7s,T9o,K2o,K3o,Q8o,Q5s,J9o").split(",")) { const x = rows.find((y) => y.l === l)!; console.log(`  ${l} played ${(100 * x.f).toFixed(0)}% rep ${x.rep.toFixed(2)} br ${x.br.toFixed(2)} jam ${x.jam.toFixed(2)}`); }
const flip = rows.filter((x) => x.rep < 0 && x.br > 0 && x.f < 0.5);
console.log('folded classes whose raise is +EV with best-response continuation (equilibrium violations):', flip.map((x) => `${x.l} ${x.br.toFixed(2)}`).join(' ') || 'none');
console.log('exploitability', r.exploitability.toFixed(4));
