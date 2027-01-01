// Where a bounty is open but not counted: how clear must a chip fold be, so that the solver with bounties folds it too? npx vite-node qa/scripts/uneven-foldband.mts <chipEV|icm> [tables] [seed] [stage]
import { rng } from '../../src/lib/cards';
import { usableReport } from '../../src/lib/drillPreflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage, type Stage } from '../../src/lib/tournament';
import { bountyOpen, drawUneven, pickUneven, unevenConfig, unevenUnits } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [model = 'chipEV', tables = '5', seed = '1', stage = 'mid'] = process.argv.slice(2);
const s = withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage as Stage), icm = model === 'icm';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
for (let i = +seed; i < +seed + +tables; i++) {
  const r = rng(i), t = drawUneven(s, r), game = preflopGameFromSettings(t, 0, true), all = unevenUnits(t, unevenConfig('chipEV').kinds, icm), u = pickUneven(all, r);
  if (!u) continue;
  const g = preflopIcmGame(t, 0, true, { icm, bounty: true }), ig = preflopIcmGame(t, 0, true);
  if ('reason' in g || 'reason' in ig) continue;
  const a = icm ? await svc.getIcm(game, u.node.opener, ig.game, undefined, true) : await svc.get(game, u.node.opener), b = await svc.getIcm(game, u.node.opener, g.game, undefined, true);
  for (const v of all.filter((x) => x.node.opener === u.node.opener && ['rfi', 'vsRaise'].includes(x.node.kind))) {
    const x = usableReport(a, v.node, a.equities)?.r, y = usableReport(b, v.node, b.equities)?.r, covers = (p: number) => game.stacks![v.node.hero] >= game.stacks![p];
    if (!x || !y || !bountyOpen(x, covers)) continue;
    const f = x.actions.indexOf('fold'), fy = y.actions.indexOf('fold');
    HAND_CLASSES.forEach((c, h) => {
      if (x.best[h] !== f) return;
      const loss = -Math.max(...x.evVsFold.filter((_, k) => k !== f).map((e) => e[h]));
      console.log([v.node.kind, loss.toFixed(3), y.best[h] === fy ? 1 : 0, c.combos.length].join(','));
    });
  }
}
