// poker-critic B-5: PKO bounty effect at reachable nodes (covering vs covered BB) + conditioned opener range size.
import { HAND_CLASSES, HAND_BY_LABEL, rangePercent } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold, MultiGame, gameFromSettings } from '../../src/lib/pushfoldMulti';
import { studyReport, vsRange, strategyDiff } from '../../src/lib/study';
import { sitePreset, withStage } from '../../src/lib/tournament';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const s = withStage(sitePreset('gg'), 'mid');
const base = gameFromSettings(s, { mode: 'chipEV', stackSource: 'uniform', uniformBb: 20, pko: true }).game;
console.log('bounty', JSON.stringify(base.bounty));
for (const [name, stacks] of [['BB15 covers BTN12', [20, 20, 20, 20, 20, 12, 10, 15]], ['BB8 covered by BTN12', [20, 20, 20, 20, 20, 12, 10, 8]], ['BTN12 vs 30bb blinds', [20, 20, 20, 20, 20, 12, 30, 30]]] as const) {
  const gb: MultiGame = { ...base, stacks: [...stacks], bounty: { ...base.bounty!, units: Array(8).fill(1) } };
  const g0: MultiGame = { ...gb }; delete g0.bounty;
  const rb = solveMultiPushFold(m, gb, { evs: true }), r0 = solveMultiPushFold(m, g0, { evs: true });
  for (const node of [{ action: 'open', hero: 5, opener: 5 }, { action: 'call', hero: 7, opener: 5 }] as const) {
    const a = studyReport(m, gb, rb, node as any), b = studyReport(m, g0, r0, node as any);
    const d = strategyDiff(a.freq, b.freq);
    console.log(`${name} ${node.action}: with bounty ${d.pctA.toFixed(1)}% without ${d.pctB.toFixed(1)}% reach ${a.reach.toFixed(3)}/${b.reach.toFixed(3)}; K9o diff ${a.diffBb[I('K9o')].toFixed(2)} vs ${b.diffBb[I('K9o')].toFixed(2)}`);
  }
}
// 9-max 10bb chipEV: UTG shove, all fold to BB: conditioned opener range vs raw
const g9: MultiGame = { stacks: Array(9).fill(10), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' };
const r9 = solveMultiPushFold(m, g9, { evs: true });
const rep = studyReport(m, g9, r9, { action: 'call', hero: 8, opener: 0 });
const between = Array.from({ length: 7 }, (_, i) => r9.call[0][1 + i]);
const atNode = r9.push[0].map((p, h) => between.reduce((acc, rg) => acc * (1 - vsRange(m, h, rg)[0]), p));
console.log('9max UTG range raw', rangePercent(r9.push[0]).toFixed(2), '% vs conditioned (renormalised) shape: AA weight', (atNode[I('AA')] / r9.push[0][I('AA')]).toFixed(3), 'A5s', (atNode[I('A5s')] / r9.push[0][I('A5s')]).toFixed(3), '; BB eq AQo node', rep.equity[I('AQo')].toFixed(4), 'raw', vsRange(m, I('AQo'), r9.push[0])[1].toFixed(4));
