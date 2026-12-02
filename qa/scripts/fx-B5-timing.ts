// QA B-5 fixer: Study solve time at the Study target (STUDY_SOLVE) vs the solver default, and mixed-class counts.
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyGames, studyReport, STUDY_SOLVE, evBandCounts, rangeSummary } from '../../src/lib/study';
import { sitePreset, withFieldSize, withStage, withTableSize } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const cases: [string, any, any][] = [
  ['9max icm pko bubble BBvsBTN', withTableSize(withStage(withFieldSize(sitePreset('gg'), 1000), 'bubble'), 9), { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: true, action: 'call', heroFromBb: 0, openerFromBb: 2 }],
  ['9max chipEV 10bb UTG', withTableSize(sitePreset('stars'), 9), { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: 8, openerFromBb: 2 }],
  ['8max gg chipEV 10bb default', sitePreset('gg'), { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: null, openerFromBb: 2 }],
  ['9max chipEV 20bb BB vs BTN', withTableSize(sitePreset('stars'), 9), { mode: 'chipEV', stackSource: 'uniform', uniformBb: 20, pko: false, action: 'call', heroFromBb: 0, openerFromBb: 2 }],
];
for (const [name, s, ch] of cases) {
  const sp = studyGames(s, ch, 'none');
  const g = sp.games[0].game;
  for (const [lab, opts] of [['default', { evs: true }], ['study', STUDY_SOLVE]] as const) {
    const t0 = performance.now();
    const res = solveMultiPushFold(m, g, opts as any);
    const ms = performance.now() - t0;
    const r = studyReport(m, g, res, sp.node);
    const t1 = performance.now();
    studyReport(m, g, res, { action: 'open', hero: 0, opener: 0 });
    const t2 = performance.now();
    studyReport(m, g, res, { action: 'open', hero: 0, opener: 0 });
    const t3 = performance.now();
    console.log(name, lab, `${ms.toFixed(0)} ms`, 'conv', res.converged, 'it', res.iterations.join('/'), 'mixed(freq)', rangeSummary(r).mixed, 'bands', JSON.stringify(evBandCounts(r)), `utg report ${(t2 - t1).toFixed(1)} / cached ${(t3 - t2).toFixed(1)} ms`);
  }
}
