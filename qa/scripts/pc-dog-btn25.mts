// poker-critic dogfood 2026-12-10, B-62: BTN RFI 25bb (8-max, BB ante 1bb, open 2bb, chipEV) under realization variants,
// plus the PREFLOP.md §5.4 bands. Uses the prototype copy qa/scripts/pc-dog-preflop.ts (classDelta = per-class δ).
// usage: vite-node qa/scripts/pc-dog-btn25.mts [variant names comma-separated] [full]
import { HAND_CLASSES, HAND_BY_LABEL } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import { solvePreflopOpener, PreflopGame, RealizationModel } from './pc-dog-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const RANKS = '23456789TJQKA';
/** Playability δ per class: suited connectors / one-, two-, three-gappers get +conn·(1 − gap/4); offsuit hands with gap ≥ 3 get −off·min(1, (gap − 2)/5). */
function playability(conn: number, off: number): number[] {
  return HAND_CLASSES.map((h) => {
    if (h.type === 'pair') return 0;
    const hi = RANKS.indexOf(h.label[0]), lo = RANKS.indexOf(h.label[1]);
    const gap = hi - lo - 1;
    if (h.type === 'suited') return conn * Math.max(0, 1 - gap / 4);
    return -off * Math.min(1, Math.max(0, gap - 2) / 5);
  });
}
const VARIANTS: Record<string, Partial<RealizationModel>> = {
  ship: {},
  knobs: { suited: 0.08, offsuit: -0.06 },
  g18: { gamma: 1.8 },
  play: { classDelta: playability(0.10, 0.08) },
  play2: { classDelta: playability(0.15, 0.10) },
  play2g2: { gamma: 2.0, classDelta: playability(0.15, 0.10) },
  play3: { classDelta: playability(0.25, 0.10) },
  nostretch: { gamma: 1 },
};
const names = (process.argv[2] ?? Object.keys(VARIANTS).join(',')).split(',');
const full = process.argv[3] === 'full';
const KEY = ['98s', '87s', '76s', '65s', '54s', 'T7s', 'T9o', 'K2o', 'K3o', 'Q8o', 'Q5s', 'J9o', '22'];
let flats: 'bb' | 'all' = 'bb';
const game = (S: number, rz: Partial<RealizationModel>): PreflopGame => ({ n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: rz, flats });
for (const name of names) {
  flats = name.endsWith('+all') ? 'all' : 'bb';
  const rz = VARIANTS[name.replace('+all', '')];
  const t0 = Date.now();
  const r = solvePreflopOpener(m, game(25, rz), 5);
  const o = r.open;
  const played = (i: number) => 1 - o.freq[0][i];
  const evr = (i: number) => o.ev[1][i] - o.ev[0][i];
  const bb = r.vsRaise[7]!;
  const jamI = bb.actions.length - 1;
  const lines = [`== ${name} ${r.converged ? '' : 'NOT CONVERGED'}`,
    `  BTN RFI 25bb ${pct(o.freq[0].map((x) => 1 - x)).toFixed(1)}% (jam ${pct(o.freq[2]).toFixed(1)}%)`,
    '  ' + KEY.map((l) => `${l} ${(100 * played(I(l))).toFixed(0)}% (${evr(I(l)) >= 0 ? '+' : ''}${evr(I(l)).toFixed(2)})`).join(' '),
    `  SB vs BTN 25bb: jam ${pct(r.vsRaise[6]!.freq[r.vsRaise[6]!.actions.length - 1]).toFixed(1)} (3-bet ${r.vsRaise[6]!.actions.includes('raise') ? pct(r.vsRaise[6]!.freq[r.vsRaise[6]!.actions.indexOf('raise')]).toFixed(1) : '-'}, call ${r.vsRaise[6]!.actions.includes('call') ? pct(r.vsRaise[6]!.freq[1]).toFixed(1) : '-'}); SB jam 65s ${(100 * r.vsRaise[6]!.freq[r.vsRaise[6]!.actions.length - 1][I('65s')]).toFixed(0)}`,
    `  BB vs BTN 25bb: defend ${pct(bb.freq[0].map((x) => 1 - x)).toFixed(1)} call ${pct(bb.freq[1]).toFixed(1)} jam ${pct(bb.freq[jamI]).toFixed(1)}; T7s jam ${(100 * bb.freq[jamI][I('T7s')]).toFixed(0)} 65s jam ${(100 * bb.freq[jamI][I('65s')]).toFixed(0)}; fold 72o/32o/T2o ${['72o', '32o', 'T2o'].map((l) => (100 * bb.freq[0][I(l)]).toFixed(0)).join('/')}`];
  if (full) {
    for (const S of [20, 25, 40, 60]) {
      const ru = solvePreflopOpener(m, game(S, rz), 0);
      const rb = S === 25 ? r : solvePreflopOpener(m, game(S, rz), 5);
      const def = (x: typeof r) => pct(x.vsRaise[7]!.freq[0].map((v) => 1 - v)).toFixed(1);
      let extra = '';
      if (S === 60) {
        const rc = solvePreflopOpener(m, game(60, rz), 4);
        const jam = (x: typeof r, j: number) => { const n = x.vsRaise[j]!; return pct(n.freq[n.actions.length - 1]).toFixed(1); };
        extra = ` | 60bb reshove BB vs BTN ${jam(rb, 7)} BTN vs CO ${jam(rc, 5)} SB vs BTN ${jam(rb, 6)}`;
      }
      lines.push(`  ${S}bb RFI UTG ${pct(ru.open.freq[0].map((x) => 1 - x)).toFixed(1)} BTN ${pct(rb.open.freq[0].map((x) => 1 - x)).toFixed(1)} | BB def vs BTN ${def(rb)} vs UTG ${def(ru)}${extra}`);
    }
  }
  console.log(lines.join('\n') + ` (${Date.now() - t0} ms)`);
}
