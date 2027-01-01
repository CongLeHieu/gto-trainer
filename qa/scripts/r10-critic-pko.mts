// B-128 numbers: risk premium with and without the later bounties, and what a bounty is worth. npx vite-node qa/scripts/r10-critic-pko.mts
import { bountyPayoff, gameFromSettings, gameUtility, bountyBb } from '../../src/lib/pushfoldMulti';
import { confrontationBfs } from '../../src/lib/study';
import { bountyMean, sitePreset, withEventType, withFieldSize, withStage, type TournamentSettings } from '../../src/lib/tournament';
import { poolBuyIns, paidOut } from '../../src/lib/icm';
const stacks = [30, 60, 14, 22, 12, 35, 10, 41];
for (const ev of ['pko', 'ko'] as const) for (const stage of ['mid', 'nearBubble', 'bubble', 'itm', 'finalTable'] as const) {
  const s: TournamentSettings = { ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), ev), stage), stacks: stage === 'ftBubble' ? undefined : stacks.slice() };
  const mk = (pko: boolean) => gameFromSettings(s, { mode: 'icm', stackSource: s.stacks ? 'settings' : 'uniform', uniformBb: 20, pko, fgs: 0 });
  const a = mk(false), b = mk(true); if (b.errors.length) { console.log(ev, stage, b.errors); continue; }
  const node = { action: 'call' as const, opener: 0, hero: 7 }, h = b.game.stacks.length - 1; node.hero = h;
  const [x] = confrontationBfs(a.game, node), [y] = confrontationBfs(b.game, node), bt = b.game.bounty!;
  const g0 = b.game, prizes = poolBuyIns(s.fieldSize, bt.share) * (1 - paidOut(g0.payouts!, s.playersLeft, s.fieldSize).share), heads = bt.share * bountyMean(1000, s.playersLeft, bt.progressive) * s.playersLeft;
  console.log(ev, stage, 'seats', g0.stacks.length, 'left', s.playersLeft, 'avg', s.avgStackBb, 'rp', (100 * x.rp).toFixed(1), '->', (100 * y.rp).toFixed(1), 'cash of villain bounty in bb: ICM', (bountyPayoff(b.game, bt.units[0]) / gameUtility(b.game).chipValue).toFixed(2), 'chips', (bountyBb(s)! * bt.units[0]).toFixed(2), 'units', bt.units[0].toFixed(2), 'prizes', prizes.toFixed(0), 'heads', heads.toFixed(0));
}
import { bubbleFactorMatrix, riskPremiumFromBf } from '../../src/lib/icm';
for (const stage of ['nearBubble', 'bubble', 'finalTable'] as const) { const s: TournamentSettings = { ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage), stacks: stacks.slice() };
  const g = gameFromSettings(s, { mode: 'icm', stackSource: 'settings', uniformBb: 10, pko: true, fgs: 0 }).game, i = g.stacks.indexOf(30), j = g.stacks.indexOf(41);
  const rp = (l: number) => (100 * riskPremiumFromBf(bubbleFactorMatrix(g.stacks, g.payouts!, g.field, l)[i][j])).toFixed(1); console.log('30bb v 41bb', stage, rp(0), '->', rp(g.bounty!.later!)); }
