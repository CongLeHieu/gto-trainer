// The preflop solver's own bounty model at uneven stacks beside the chip answer + equity × bounty: npx vite-node qa/scripts/uneven-ownbounty.mts <chipEV|icm> [tables] [seed] [stage]
import { rng } from '../../src/lib/cards';
import { usableReport } from '../../src/lib/drillPreflop';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, summaryText, villainOf } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage, type Stage } from '../../src/lib/tournament';
import { drawUneven, pickUneven, unevenConfig, unevenUnits, withBounty } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [model = 'chipEV', tables = '6', seed = '1', stage = 'mid'] = process.argv.slice(2);
const s = withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage as Stage), icm = model === 'icm';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
for (let i = +seed; i < +seed + +tables; i++) {
  const r = rng(i), t = drawUneven(s, r), game = preflopGameFromSettings(t, 0, true), u = pickUneven(unevenUnits(t, unevenConfig('chipEV').kinds, icm), r);
  if (!u) continue;
  const g = preflopIcmGame(t, 0, true, { icm, bounty: true }), ig = preflopIcmGame(t, 0, true);
  if ('reason' in g || 'reason' in ig) continue;
  const a = icm ? await svc.getIcm(game, u.node.opener, ig.game, undefined, true) : await svc.get(game, u.node.opener), t0 = performance.now();
  const b = await svc.getIcm(game, u.node.opener, g.game, undefined, true), ms = performance.now() - t0;
  const x = usableReport(a, u.node, a.equities), y = usableReport(b, u.node, b.equities), cv = a.icm?.chipValue ?? 1;
  console.log(`${i} ${(ms / 1000).toFixed(1)}s [${game.stacks!.join(' ')}] KO bb [${g.game.bounty!.units.map((k) => (bountyPayoff(g.game, k) / cv).toFixed(1)).join(' ')}] ${u.node.kind} ${u.node.opener}->${u.node.hero}`);
  if (!x || !y) { console.log('   unusable', !!x, !!y); continue; }
  const add = withBounty(x.r, (p) => game.stacks![u.node.hero] >= game.stacks![p], bountyPayoff(g.game, g.game.bounty!.units[villainOf(u.node)]) / cv);
  console.log('   chips ', summaryText(x.r), '\n   added ', summaryText(add), '\n   solved', summaryText(y.r));
}
