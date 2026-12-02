// poker-critic B-5: ICM study checks: independent EV(call) / EV(fold) at a call node, bubble factor vs the solver's
// break-even equity, bb-equivalent conversion, chipEV vs ICM ranges.
import { HAND_CLASSES, HAND_BY_LABEL, rangePercent } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold, MultiGame } from '../../src/lib/pushfoldMulti';
import { studyReport, borderline, strategyDiff, formatDiff, formatEv } from '../../src/lib/study';
import { icm } from '../../src/lib/icm';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const L = (h: number) => HAND_CLASSES[h].label;
const N = 169;

// SNG bubble: 4 left, 3 paid 50/30/20. Table BTN 12, SB 8, BB 20; field 1 player with 15bb (BB ante 1).
const payouts = [0.5, 0.3, 0.2];
const field = [{ count: 1, stack: 15 }];
const base: MultiGame = { stacks: [12, 8, 20], ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts, field };
const U = (st: number[]) => {
  // busted players take the lowest remaining place (4th = 0 here); icm of the survivors
  const alive = st.map((s, i) => [s, i]).filter(([s]) => s > 1e-9);
  const pay = payouts.slice(0, alive.length + 1); // survivors + field share places
  const e = icm(alive.map(([s]) => s), pay, field).equity;
  const out = st.map(() => 0);
  alive.forEach(([, i], k) => (out[i] = e[k]));
  return out;
};
const res = solveMultiPushFold(m, base, { evs: true });
const rep = studyReport(m, base, res, { action: 'call', hero: 2, opener: 0 });
const win = U([0, 7.5, 32.5])[2], lose = U([25.5, 7.5, 7])[2], tie = U([12.75, 7.5, 19.75])[2], fold = U([14.5, 7.5, 18])[2];
console.log('BB $EV: fold', fold.toFixed(5), 'win', win.toFixed(5), 'lose', lose.toFixed(5), 'tie', tie.toFixed(5));
// independent EV(call) of BB with x vs the node range (SB folded, conditioned per h)
const sbCall = res.call[0][1];
const w = m.w, eq = m.eq, tm = m.tie!;
const rowW = (h: number) => { let r = 0; for (let x = 0; x < N; x++) r += w[h * N + x]; return r; };
const pSbCalls = (h: number) => { let a = 0; for (let x = 0; x < N; x++) a += w[h * N + x] * sbCall[x]; return a / rowW(h); };
const atNode = res.push[0].map((p, h) => p * (1 - pSbCalls(h)));
for (const l of ['AA', 'AJo', 'A8o', 'KQo', '88', '55', 'KTs']) {
  const x = I(l);
  let t = 0, ev = 0;
  for (let h = 0; h < N; h++) {
    const wt = atNode[h] * w[h * N + x]; if (!wt) continue;
    const ex = 1 - eq[h * N + x]; const ti = Math.min(tm[h * N + x], 2 * Math.min(ex, 1 - ex));
    const pw = ex - ti / 2, pl = 1 - pw - ti;
    t += wt; ev += wt * (pw * win + ti * tie + pl * lose);
  }
  console.log(l, 'EVcall', rep.evAction[x].toFixed(5), 'indep', (ev / t).toFixed(5), 'EVfold', rep.evFold[x].toFixed(5), 'diffBb', rep.diffBb[x].toFixed(3), 'freq', rep.freq[x].toFixed(2), 'eq', rep.equity[x].toFixed(3));
}
// break-even equity of the call: chipEV vs ICM (ignoring ties)
const beIcm = (fold - lose) / (win - lose);
const beChip = (18 - 7) / (32.5 - 7);
console.log('break-even equity BB call: chipEV', beChip.toFixed(3), 'ICM', beIcm.toFixed(3));
console.log('shown BF/RP:', JSON.stringify(rep.bf), 'chipValue', rep.chipValue.toExponential(3));
const bf = rep.bf[0].bf;
// what equity the UI's RP implies with dead money: RP-adjusted pot odds: BF*risk / (BF*risk + gain)
const risk = 18 - 7, gain = 32.5 - 18;
console.log('BF-implied break-even with dead money', (bf * risk / (bf * risk + gain)).toFixed(3), ' displayed "50% + RP"', (0.5 + rep.bf[0].rp).toFixed(3));
// hero's own marginal chip value vs table average
const u0 = U([12, 8, 20]); const d = 0.5;
for (let i = 0; i < 3; i++) { const st = [12, 8, 20]; st[i] += d; const st2 = [12, 8, 20]; st2[i] -= d; console.log('seat', i, 'marginal $/bb', ((U(st)[i] - U(st2)[i]) / (2 * d)).toExponential(3), 'avg chipValue', rep.chipValue.toExponential(3), '$EV/stack', (u0[i] / [12, 8, 20][i]).toExponential(3)); }

// chipEV vs ICM same table
const cg: MultiGame = { ...base, mode: 'chipEV' }; delete (cg as any).payouts; delete (cg as any).field;
const cres = solveMultiPushFold(m, cg, { evs: true });
for (const [nm, node] of [['BTN open', { action: 'open', hero: 0, opener: 0 }], ['SB open', { action: 'open', hero: 1, opener: 1 }], ['SB call vs BTN', { action: 'call', hero: 1, opener: 0 }], ['BB call vs BTN', { action: 'call', hero: 2, opener: 0 }], ['BB call vs SB', { action: 'call', hero: 2, opener: 1 }]] as const) {
  const a = studyReport(m, cg, cres, node as any), b = studyReport(m, base, res, node as any);
  const sd = strategyDiff(a.freq, b.freq);
  console.log(nm, `chipEV ${sd.pctA.toFixed(1)}% ICM ${sd.pctB.toFixed(1)}%`, 'BF', b.bf.map((x) => `${x.vs}:${x.bf.toFixed(2)}/${(x.rp * 100).toFixed(1)}%`).join(' '),
    'borderline ICM', borderline(b, 5).map((h) => `${L(h)} ${b.diffBb[h].toFixed(2)}`).join(' '), '| conv', res.converged, res.exploitabilityBySeat.map((e) => e.toFixed(4)).join(','));
}
console.log('formatDiff sample', formatDiff(rep, rep.diffBb[I('A8o')], 4), '|', formatEv(rep, rep.evFold[I('A8o')], 4));
