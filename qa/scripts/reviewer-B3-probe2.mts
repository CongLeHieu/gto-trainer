import { solveMultiPushFold, gameFromSettings, MultiGame } from '../../src/lib/pushfoldMulti';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { sitePreset, withStage, withTableSize } from '../../src/lib/tournament';
import { rangePercent } from '../../src/lib/hands';
import matrixData from '../../src/lib/equity-matrix.json';
const m = loadEquityMatrix(matrixData as any);
for (const st of ['ftBubble', 'finalTable'] as const) {
  const s: any = withTableSize(withStage(sitePreset('stars'), st), 9);
  for (const stacks of [null, [3, 25, 8, 14, 6, 40, 11, 2, 18]]) {
    const sg = gameFromSettings(stacks ? { ...s, stacks } : s, { mode: 'icm', stackSource: stacks ? 'settings' : 'uniform', uniformBb: 10, pko: false });
    if (sg.errors.length) { console.log(st, sg.errors); continue; }
    const t0 = performance.now(); const r = solveMultiPushFold(m, sg.game);
    console.log(st, stacks ? 'uneven' : 'u10', 'left', s.playersLeft, Math.round(performance.now() - t0), 'ms conv', r.converged, 'expl', r.exploitability.toFixed(4), 'iters', r.iterations.join(','));
  }
}
// shover live < BB blind: UTG 0.5bb
const g: MultiGame = { stacks: [0.5, 10, 10, 10], ante: { type: 'none', amount: 0 }, mode: 'chipEV' };
const r = solveMultiPushFold(m, g);
console.log('tiny UTG push%', rangePercent(r.push[0]).toFixed(1), 'BB call% vs UTG', rangePercent(r.call[0][3]).toFixed(1), 'SB call% vs UTG', rangePercent(r.call[0][2]).toFixed(1));
// SB already all-in on its blind (0.5bb): can it "fold" vs UTG?
const g2: MultiGame = { stacks: [10, 10, 0.5, 10], ante: { type: 'none', amount: 0 }, mode: 'icm', payouts: [0.5, 0.3, 0.2] };
const r2 = solveMultiPushFold(m, g2);
console.log('ICM SB all-in-on-blind call% vs UTG', rangePercent(r2.call[0][2]).toFixed(1), 'BB(10bb) all-in blind? n/a; push SB%', rangePercent(r2.push[2]).toFixed(1));
const g3: MultiGame = { stacks: [10, 10, 10, 1], ante: { type: 'none', amount: 0 }, mode: 'icm', payouts: [0.5, 0.3, 0.2] };
const r3 = solveMultiPushFold(m, g3);
console.log('ICM BB with 1bb (all-in on blind) call% vs UTG', rangePercent(r3.call[0][3]).toFixed(1), 'vs SB', rangePercent(r3.call[2][3]).toFixed(1));
