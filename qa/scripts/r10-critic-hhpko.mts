// Soi hand "ICM và bounty" from 13bb up solves without bounty.later. What that does to a call of a shove, PKO bubble. npx vite-node qa/scripts/r10-critic-hhpko.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { HAND_BY_LABEL, HAND_CLASSES } from '../../src/lib/hands';
import { bountyPayoff, gameFromSettings, gameUtility } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
const sv = preflopService({ m: shippedTieMatrix(), fetchFile: async (n) => JSON.parse(readFileSync(`public/preflop/${PREFLOP_GRID_ID}/${n}.json`, 'utf8')) });
for (const x of [18, 25]) {
  const stacks = [x, x, x, x, x, x, x, x + 1], s = { ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), 'bubble'), stacks: stacks.slice() } as any;
  const g = gameFromSettings(s, { mode: 'icm', stackSource: 'settings', uniformBb: x, pko: true, fgs: 0 }).game;
  const { bounty, ...rest } = { ...g, ante: { type: 'bb', amount: 1 } } as any, pf = { n: 8, stackBb: x, ante: { type: 'bb', amount: 1 }, openBb: 2.2, stacks: g.stacks } as any;
  const won = bountyPayoff(g, bounty.units[5]) / gameUtility(g).chipValue;
  const run = async (icm: any) => { const r: any = await sv.getIcm(pf, 5, icm, undefined, true), n = r.vsJam[7], f = n.actions.indexOf('fold'), c = n.actions.indexOf('call'); return HAND_CLASSES.map((_, h) => n.ev[c][h] - n.ev[f][h]); };
  const a = await run(rest), b = await run({ ...rest, bounty: { ...bounty, units: bounty.units.map(() => 0) } });
  console.log(`${x}bb, BTN shoves, BB covers; his bounty ${won.toFixed(1)}bb if won. EV call - fold before the bounty:`);
  for (const l of ['55', 'A8o', 'A9s', 'ATo', 'KQo', '77', 'AJo', 'KJs']) { const h = HAND_BY_LABEL.get(l)!.index; console.log(`  ${l}: as Soi hand ${a[h].toFixed(2)}, with later bounties ${b[h].toFixed(2)}`); }
}
