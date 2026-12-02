// poker-critic B-5: independent checks of study.ts / evs on HU and 3-handed chipEV spots.
import { HAND_CLASSES, HAND_BY_LABEL, rangePercent } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold, MultiGame } from '../../src/lib/pushfoldMulti';
import { studyReport, vsRange, borderline, rangeSummary } from '../../src/lib/study';
import { calcEquity } from '../../src/lib/equity';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const L = (h: number) => HAND_CLASSES[h].label;
const NO = { type: 'none' as const, amount: 0 };

// 1) HU 10bb chipEV no ante
const g: MultiGame = { stacks: [10, 10], ante: NO, mode: 'chipEV' };
const res = solveMultiPushFold(m, g, { evs: true });
const r = studyReport(m, g, res, { action: 'open', hero: 0, opener: 0 });
console.log('HU10 push%', rangePercent(res.push[0]).toFixed(1), 'call%', rangePercent(res.call[0][1]).toFixed(1), 'conv', res.converged, 'expl', res.exploitabilityBySeat[0]);
const call = res.call[0][1];
for (const l of ['AA', 'KK', '72o', 'K2o', 'Q5o', 'J6s', '85s', 'T4s']) {
  const h = I(l);
  const [a, e] = vsRange(m, h, call);
  // independent EV(shove), final stack: fold → 9.5; steal → 11; called → 20*eq (ties counted at equity, chipEV exact)
  const evInd = (1 - a) * 11 + a * 20 * e;
  console.log(l, 'freq', r.freq[h].toFixed(2), 'EVpush', r.evAction[h].toFixed(3), 'indep', evInd.toFixed(3), 'EVfold', r.evFold[h], 'diff', r.diffBb[h].toFixed(3), 'pCalled', r.pCalled![h].toFixed(3), 'eq', r.equity[h].toFixed(3));
}
// MC check of equity vs a range (card removal): AA and 72o vs the BB call range
for (const l of ['AA', 'K2o', '72o']) {
  const one = new Array(169).fill(0); one[I(l)] = 1;
  const eq = calcEquity([{ range: one }, { range: call }], [], [], 300000, 7);
  console.log('MC', l, 'vs BB call range (weighted)', eq.equity[0].toFixed(4), 'study', r.equity[I(l)].toFixed(4));
}
console.log('borderline HU10 SB:', borderline(r, 10).map((h) => `${L(h)} ${r.diffBb[h].toFixed(3)} f${r.freq[h].toFixed(2)}`).join(', '));
console.log('summary', JSON.stringify(rangeSummary(r)));
const rc = studyReport(m, g, res, { action: 'call', hero: 1, opener: 0 });
for (const l of ['AA', 'K7o', 'Q9o', 'A2o', '72o']) {
  const h = I(l);
  const [a, e] = vsRange(m, h, res.push[0]);
  console.log('BB', l, 'freq', rc.freq[h].toFixed(2), 'EVcall', rc.evAction[h].toFixed(3), 'indep', (20 * e).toFixed(3), 'EVfold', rc.evFold[h].toFixed(3), 'diff', rc.diffBb[h].toFixed(3), 'eq', rc.equity[h].toFixed(3));
}
console.log('BB borderline', borderline(rc, 8).map((h) => `${L(h)} ${rc.diffBb[h].toFixed(3)} f${rc.freq[h].toFixed(2)}`).join(', '));

// 2) 3-handed 10bb, BB ante 1: BTN shoves, SB folds, BB to call. Opener range conditioned on SB fold.
const g3: MultiGame = { stacks: [10, 10, 10], ante: { type: 'bb', amount: 1 }, mode: 'chipEV' };
const r3 = solveMultiPushFold(m, g3, { evs: true });
const rb = studyReport(m, g3, r3, { action: 'call', hero: 2, opener: 0 });
const sbCall = r3.call[0][1];
console.log('3h BTN push%', rangePercent(r3.push[0]).toFixed(1), 'SB call%', rangePercent(sbCall).toFixed(1), 'BB call%', rangePercent(r3.call[0][2]).toFixed(1));
// unconditioned vs conditioned equity for some BB hands
for (const l of ['AA', 'A9o', 'K9o', 'Q8s', '55', '22']) {
  const h = I(l);
  const unc = vsRange(m, h, r3.push[0])[1];
  console.log('BB', l, 'eq(node)', rb.equity[h].toFixed(4), 'eq(raw push range)', unc.toFixed(4), 'diff', rb.diffBb[h].toFixed(3), 'freq', rb.freq[h].toFixed(2));
}
console.log('villainRange == raw push range?', rb.villainRange.every((v, i) => v === r3.push[0][i]), 'reach', rb.reach.toFixed(4));
// chipEV BB fold: 10 - 1 - 1(ante) = 8
console.log('BB EVfold AA', rb.evFold[I('AA')], ' BTN fold EV', r3.evs!.pushFold[0]);
const ro = studyReport(m, g3, r3, { action: 'open', hero: 0, opener: 0 });
for (const l of ['AA', 'K5o', '96s', '72o']) { const h = I(l); console.log('BTN', l, 'pCalled', ro.pCalled![h].toFixed(3), 'eq', ro.equity[h].toFixed(3), 'diff', ro.diffBb[h].toFixed(3)); }
