// Exercise "Stack lệch": solve times, how often a table gives a question, and the answers. npx vite-node qa/scripts/uneven-yield.mts <freezeout|pko> <chipEV|icm> [tables] [seed] [stage]
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { dealPreflop, usableReport, actionLabels, pfdPrompt, pfdSizes } from '../../src/lib/drillPreflop';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, summaryText, villainOf } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage, type Stage } from '../../src/lib/tournament';
import { drawUneven, pickUneven, unevenConfig, unevenUnits, withBounty } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [event = 'freezeout', model = 'chipEV', tables = '8', seed = '1', stage = 'mid'] = process.argv.slice(2);
const s = withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), event as 'pko'), stage as Stage), bounty = event === 'pko', icm = model === 'icm';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error("no grid"); } });
for (let i = +seed; i < +seed + +tables; i++) {
  const r = rng(i), t = drawUneven(s, r), game = preflopGameFromSettings(t, 0, true), units = unevenUnits(t, unevenConfig('chipEV').kinds, icm), u = pickUneven(units, r);
  if (!u) { console.log(i, 'no unit', game.stacks!.join(' ')); continue; }
  const t0 = performance.now();
  let res;
  if (icm) { const g = preflopIcmGame(t, 0, true); if ('reason' in g) { console.log(g.reason); continue; } res = await svc.getIcm(game, u.node.opener, g.game, undefined, true); }
  else res = await svc.get(game, u.node.opener);
  const ms = performance.now() - t0, x = usableReport(res, u.node, res.equities), pay = bounty ? preflopIcmGame(t, 0, true, { icm, bounty }) : null, covers = (p: number) => game.stacks![u.node.hero] >= game.stacks![p];
  console.log(`${i} ${(ms / 1000).toFixed(1)}s [${game.stacks!.join(' ')}]${t.bounties ? ` KO[${t.bounties.join(' ')}]` : ''} ${u.node.kind} ${u.node.opener}->${u.node.hero} ${x ? '' : 'UNUSABLE'}`);
  if (!x) continue;
  if (pay && 'game' in pay) x.r = withBounty(x.r, covers, bountyPayoff(pay.game, pay.game.bounty!.units[villainOf(u.node)]) / (res.icm?.chipValue ?? 1));
  const d = dealPreflop(x.r, 0.6, r, x.hard);
  console.log('   ', pfdPrompt(game.n, u.node, pfdSizes(res, u.node), game.stacks![u.node.hero]), HAND_CLASSES[d.cls].label, actionLabels(x.r).map((l, a) => `${l} ${Math.round(100 * x.r.freq[a][d.cls])}% ${x.r.evVsFold[a][d.cls].toFixed(2)}`).join(' | '), '\n    ', summaryText(x.r));
}
