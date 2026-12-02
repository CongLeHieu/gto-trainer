// poker-critic B-3: effect of the solver's field merging on bubble ICM ranges.
import { loadEquityMatrix } from '../../src/lib/pushfold';
import data from '../../src/lib/equity-matrix.json';
import { rangePercent } from '../../src/lib/hands';
import { realisticField } from '../../src/lib/icm';
import { solveMultiPushFold, gameFromSettings, icmStates, SOLVER_STATE_BUDGET } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withStage } from '../../src/lib/tournament';
const m = loadEquityMatrix(data as any);
const st = withStage(withEventType(sitePreset('stars'), 'freezeout'), 'bubble');
const rf = realisticField(st.playersLeft - 9, st.avgStackBb);
console.log('realisticField', JSON.stringify(rf.map((g) => ({ c: g.count, s: +g.stack.toFixed(1) }))));
const sg = gameFromSettings(st, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false });
console.log('solver field', JSON.stringify(sg.game.field), 'budget', SOLVER_STATE_BUDGET);
const two = [{ count: 30, stack: 5 }, { count: 112, stack: 34.4 }];
console.log('2-group states', icmStates(9, two, st.payouts.length));
const out = (t: string, f: any) => { const r = solveMultiPushFold(m, { ...sg.game, field: f }); console.log(t, 'push', r.push.map((p) => rangePercent(p).toFixed(1)).join('/'), '| BB call vs SB', rangePercent(r.call[7][8]).toFixed(1), '| BB vs BTN', rangePercent(r.call[6][8]).toFixed(1)); };
out('1 group (app)', sg.game.field);
out("2 groups incl. 30 x 5bb", two);
out("realistic 3 groups (unmerged)", [{ count: 43, stack: 10.2 }, { count: 63, stack: 23.5 }, { count: 36, stack: 57.1 }]);
