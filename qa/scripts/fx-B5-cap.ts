// QA B-5 fixer: cost of the Study target on the slowest bench game (9-max bubble chipEV + PKO, 10bb) per iteration cap.
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyGames } from '../../src/lib/study';
import { sitePreset, withFieldSize, withStage, withTableSize } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const s = withTableSize(withStage(withFieldSize(sitePreset('gg'), 1000), 'bubble'), 9);
const sp = studyGames(s, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: true, action: 'call', heroFromBb: 0, openerFromBb: 2 }, 'icm');
for (const g of sp.games.map((x) => x.game)) {
  for (const [target, maxIterations] of [[0.002, 1000], [0.0002, 1000], [0.0002, 3000], [0.0005, 3000]]) {
    const t0 = performance.now();
    const r = solveMultiPushFold(m, g, { evs: true, target, maxIterations });
    console.log(g.mode, target, maxIterations, `${(performance.now() - t0).toFixed(0)} ms`, 'conv', r.converged, 'it', r.iterations.join('/'), 'expl', r.exploitabilityBySeat.map((x) => x.toExponential(1)).join(' '));
  }
}
