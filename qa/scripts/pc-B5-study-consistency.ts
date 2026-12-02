// poker-critic B-5: (1) frequency vs EV-difference consistency of study reports (mixed hands with clearly non-zero
// diffs, pure hands with the wrong sign); (2) PKO call node with NaN equity (unreachable node).
import { HAND_CLASSES, HAND_BY_LABEL, rangePercent } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold, MultiGame } from '../../src/lib/pushfoldMulti';
import { studyGames, studyReport, StudyChoice } from '../../src/lib/study';
import { sitePreset, withStage } from '../../src/lib/tournament';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const L = (h: number) => HAND_CLASSES[h].label;
const audit = (name: string, g: MultiGame, nodes: any[], target?: number) => {
  const res = solveMultiPushFold(m, g, { evs: true, ...(target ? { target, maxIterations: 20000 } : {}) });
  for (const node of nodes) {
    const r = studyReport(m, g, res, node);
    let worstMix = 0, wm = -1, wrong = 0, worstWrong = 0, ww = -1;
    for (let h = 0; h < 169; h++) {
      const f = r.freq[h], d = r.diffBb[h];
      if (!Number.isFinite(d)) continue;
      if (f > 0.05 && f < 0.95 && Math.abs(d) > worstMix) { worstMix = Math.abs(d); wm = h; }
      if ((f >= 0.995 && d < -0.02) || (f <= 0.005 && d > 0.02)) { wrong++; if (Math.abs(d) > worstWrong) { worstWrong = Math.abs(d); ww = h; } }
    }
    console.log(`${name} ${node.action} hero ${r.labels[node.hero]} vs ${r.labels[node.opener]} reach ${r.reach.toFixed(4)} conv ${r.converged} it ${r.iterations}: worst mixed ${wm >= 0 ? L(wm) : '-'} f=${wm >= 0 ? r.freq[wm].toFixed(2) : ''} diff=${worstMix.toFixed(3)}bb; pure-with-wrong-sign(>0.02bb) ${wrong}${ww >= 0 ? ` worst ${L(ww)} f=${r.freq[ww].toFixed(2)} diff=${r.diffBb[ww].toFixed(3)}` : ''}`);
  }
};
const NO = { type: 'none' as const, amount: 0 }, BBA = { type: 'bb' as const, amount: 1 };
audit('HU10', { stacks: [10, 10], ante: NO, mode: 'chipEV' }, [{ action: 'open', hero: 0, opener: 0 }, { action: 'call', hero: 1, opener: 0 }]);
const n9: MultiGame = { stacks: Array(9).fill(10), ante: BBA, mode: 'chipEV' };
audit('9max10', n9, [{ action: 'open', hero: 0, opener: 0 }, { action: 'call', hero: 8, opener: 0 }, { action: 'call', hero: 8, opener: 6 }, { action: 'call', hero: 7, opener: 6 }]);
audit('9max10 tight', n9, [{ action: 'open', hero: 0, opener: 0 }, { action: 'call', hero: 8, opener: 0 }, { action: 'call', hero: 8, opener: 6 }], 0.0002);

// PKO NaN equity: gg mid, seat stacks; BB 8 vs BTN 12 with SB 30 in between
let g: any = withStage(sitePreset('gg'), 'mid');
g = { ...g, stacks: [12, 30, 8, 15, 20, 10, 25, 18], bounties: [1, 2, 1, 1.5, 1, 1, 3, 1], heroSeat: 3, buttonSeat: 1 };
const ch: StudyChoice = { mode: 'chipEV', stackSource: 'settings', uniformBb: 10, pko: true, action: 'call', heroFromBb: 0, openerFromBb: 2 };
const sp = studyGames(g, ch, 'none');
const gm = sp.games[0].game;
const res = solveMultiPushFold(m, gm, { evs: true });
const r = studyReport(m, gm, res, sp.node);
const k = sp.node.opener;
console.log('\nPKO stacks', gm.stacks.join('/'), 'bounty units', gm.bounty!.units.join('/'), 'node', JSON.stringify(sp.node));
console.log('SB call% vs BTN', rangePercent(res.call[k][k + 1]).toFixed(1), 'min SB call freq', Math.min(...res.call[k][k + 1]), 'forced', res.forced[k].join(','));
console.log('BB node reach', r.reach, 'NaN equities', r.equity.filter((e) => !Number.isFinite(e)).length, 'BB call% shown', rangePercent(r.freq).toFixed(1), 'AA EVcall', r.evAction[0], 'EVfold', r.evFold[0]);
