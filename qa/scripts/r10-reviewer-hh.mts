// Reviewer R10: bounties in resultWorth when one player covers; push/fold & real-hand records
import { gameFromSettings, gameUtility } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
import { resultWorth } from '../../src/lib/postflop/utility';
for (const stage of ['bubble','finalTable'] as const) {
  const s = { ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage), stacks: [25,25,25,25,25,25,25,25] };
  const { game, errors } = gameFromSettings(s, { mode: 'icm', stackSource: 'settings', uniformBb: 25, pko: true } as never);
  const g = gameUtility(game), n = 8, behind = game.stacks.slice(); behind[n-1] = 40; behind[0] = 15;
  const [o, i] = resultWorth({ pot: 5, stack: 15, behind, seats: [n-1, 0], util: g.util });
  console.log(stage, errors, 'OOP(covers) loses eff', o.ends[0], o.table[0], 'busts IP', o.ends[1], o.table[48], '| IP bust', i.ends[0], i.table[0], 'doubles', i.ends[1], i.table[48], 'chop', o.table[24], i.table[24]);
}
