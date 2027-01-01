// poker-critic, "Stack lệch" PKO: what the bounty adds to a call, app value vs the published one. npx vite-node qa/scripts/poker-uneven-bounty.mts <chipEV|icm> <stage> [tables] [seed]
// Published value of a bb = its prize value (ICM one in ICM) + its share of the bounty money left (GTO Wizard "Bounty Power" / proportional bounty model); only the cash half is won.
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { usableReport } from '../../src/lib/drillPreflop';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, villainOf } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
import { drawUneven, pickUneven, unevenUnits, unevenClasses, withBounty } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [model = 'chipEV', stage = 'mid', tables = '20', seed = '1'] = process.argv.slice(2), icm = model === 'icm';
const s = withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage as 'mid'), svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error(''); } });
const T = { nodes: 0, covered: 0, oneAnswerApp: 0, oneAnswerPub: 0, combos: 0, flipped: 0, flippedOverHalfBb: 0 }, end = performance.now() + 75000;
for (let i = +seed; i < +seed + +tables && performance.now() < end; i++) {
  const r = rng(i), t = drawUneven(s, r), g = preflopGameFromSettings(t, 0, true), u = pickUneven(unevenUnits(t, ['vsJam', 'vs3betJam'], icm), r); if (!u) continue;
  let res; if (icm) { const x = preflopIcmGame(t, 0, true); if ('reason' in x) throw new Error(x.reason); res = await svc.getIcm(g, u.node.opener, x.game, undefined, true); } else res = await svc.get(g, u.node.opener);
  const x = usableReport(res, u.node, res.equities); if (!x) continue;
  T.nodes++; const v = villainOf(u.node), covers = (p: number) => g.stacks![u.node.hero] >= g.stacks![p]; if (!covers(v)) continue;
  T.covered++; const pg = preflopIcmGame(t, 0, true, { icm, bounty: true }); if (!('game' in pg)) continue;
  const units = pg.game.bounty!.units[v], app = bountyPayoff(pg.game, units) / (res.icm?.chipValue ?? 1);
  const { share } = s.bounty!, left = s.playersLeft, F = s.fieldSize, chips = left * t.avgStackBb, bountyLeft = share * Math.sqrt(F * left);
  const perBb = (icm ? res.icm!.chipValue * F * (1 - share) : (F * (1 - share)) / chips) + bountyLeft / chips, pub = (units * share / 2) / perBb;
  const a = withBounty(x.r, covers, app), b = withBounty(x.r, covers, pub), fold = x.r.actions.indexOf('fold'), pct = (q: typeof a) => (100 - q.summary[fold].pct).toFixed(0);
  if (a.summary.some((y) => y.pct > 97)) T.oneAnswerApp++; if (b.summary.some((y) => y.pct > 97)) T.oneAnswerPub++;
  for (const h of unevenClasses(a, false)) { const w = HAND_CLASSES[h].combos.length * (a.reach?.[h] ?? 1); T.combos += w; if ((a.best[h] !== fold) !== (b.best[h] !== fold)) { T.flipped += w; if (Math.max(...b.evVsFold.filter((_, q) => q !== fold).map((e) => e[h])) < -.5) T.flippedOverHalfBb += w; } }
  console.log(i, u.node.kind, `${u.node.opener}->${u.node.hero}`, `villain ${g.stacks![v]}bb hero ${g.stacks![u.node.hero]}bb bounty ${units}x: app ${app.toFixed(1)}bb published ${pub.toFixed(1)}bb | play% chips ${pct(x.r)} app ${pct(a)} published ${pct(b)}`);
}
console.log(model, stage, JSON.stringify(T));
