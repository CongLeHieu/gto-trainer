// B-129 poker audit, oracle: on chips a bounty worth 0 must change nothing. Prints how far opener sub-games solved with "bounties of 0" are from plain chipEV:
// a short stack all-in beside two deep callers used to lose chips to them (preflop.ts flop, `mix`). npx vite-node qa/scripts/b129-critic-zero.mts
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, summaryText, type PreflopNode } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
const AA = HAND_CLASSES.findIndex((c) => c.label === 'AA');
for (const [stacks, k, nodes] of [
  [[25, 25, 25, 25, 50, 25, 12, 25], 4, [['vsRaise', 6], ['vsRaise', 5]]], [[30, 30, 30, 30, 12, 30, 30, 30], 4, [['rfi', 4], ['vsJam', 5], ['vsJam', 7]]], [[8, 30, 30, 60, 25, 30, 30, 30], 0, [['rfi', 0], ['vsJam', 3]]], [[30, 30, 30, 30, 30, 40, 60, 15], 5, [['vsRaise', 6]]],
] as [number[], number, [string, number][]][]) {
  const s = unevenSettings({ ...withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), playersLeft: 500, tableSize: 8 } as never, stacks, stacks.map(() => 1)), game = preflopGameFromSettings(s, 0, true), g = preflopIcmGame(s, 0, true, { icm: false, bounty: true });
  if ('reason' in g) throw new Error(g.reason);
  const a = await svc.get(game, k), b = await svc.getIcm(game, k, { ...g.game, bounty: { ...g.game.bounty!, units: stacks.map(() => 0) } }, undefined, true);
  for (const [kind, hero] of nodes) for (const [name, r] of [['plain', a], ['zero ', b]] as const) {
    const rep = preflopReport(r, { kind, hero, opener: k } as PreflopNode, r.equities);
    console.log(stacks.join('/'), kind, `hero ${hero} (${stacks[hero]}bb)`, name, summaryText(rep).replace(/ · hỗn.*| · không có.*/, ''), '| AA', rep.actions.map((x, i) => `${x} ${rep.evVsFold[i][AA].toFixed(2)}`).join(' '));
  }
}
