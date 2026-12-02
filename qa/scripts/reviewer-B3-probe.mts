// Reviewer B-3 probe: convergence / timing / edge cases of the multiway push/fold solver.
import { solveMultiPushFold, gameFromSettings, payoffs, MultiGame } from '../../src/lib/pushfoldMulti';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { sitePreset, withStage, withTableSize, withEventType } from '../../src/lib/tournament';
import { rangePercent } from '../../src/lib/hands';
import matrixData from '../../src/lib/equity-matrix.json';
const m = loadEquityMatrix(matrixData as any);
const run = (name: string, g: MultiGame) => {
  const t0 = performance.now();
  try {
    const r = solveMultiPushFold(m, g);
    console.log(name, { ms: Math.round(performance.now() - t0), conv: r.converged, expl: +r.exploitability.toFixed(5), bySeat: r.exploitabilityBySeat.map((x) => +x.toFixed(4)), it: r.iterations, push: r.push.map((p) => +rangePercent(p).toFixed(1)) });
    return r;
  } catch (e) { console.log(name, 'THROW', (e as Error).message); }
};
const stages = ['early', 'bubble', 'itm', 'final'] as const;
for (const site of ['stars', 'gg'] as const) for (const st of stages) {
  let s: any; try { s = withTableSize(withStage(sitePreset(site), st as any), 9); } catch (e) { console.log(site, st, 'stage err'); continue; }
  for (const stacks of [null, [3, 25, 8, 14, 6, 40, 11, 2, 18]]) {
    const ss = stacks ? { ...s, stacks } : s;
    const sg = gameFromSettings(ss, { mode: 'icm', stackSource: stacks ? 'settings' : 'uniform', uniformBb: 10, pko: false });
    if (sg.errors.length) { console.log(site, st, sg.errors); continue; }
    run(`${site}/${st}/icm/${stacks ? 'uneven' : 'u10'} left=${s.playersLeft}`, sg.game);
  }
}
// uneven chipEV
run('chipEV uneven', { stacks: [3, 25, 8, 14, 6, 40, 11, 2, 18], ante: { type: 'bb', amount: 1 }, mode: 'chipEV' });
// PKO ICM
const p = withTableSize(withStage(withEventType(sitePreset('gg'), 'pko'), 'bubble'), 9);
const sgp = gameFromSettings({ ...p, stacks: [3, 25, 8, 14, 6, 40, 11, 2, 18] } as any, { mode: 'icm', stackSource: 'settings', uniformBb: 10, pko: true });
console.log('pko errors', sgp.errors, sgp.game.bounty);
if (!sgp.errors.length) run('pko icm uneven', sgp.game);
// tiny stacks: player live < BB blind
const tiny: MultiGame = { stacks: [0.5, 10, 10, 10], ante: { type: 'none', amount: 0 }, mode: 'chipEV' };
const P = payoffs(tiny);
console.log('tiny steal UTG (0.5bb) gets', P.steal[0][0], '(can at most win 0.5 from each blind => real 0.5+0.5+0.5=1.5)');
