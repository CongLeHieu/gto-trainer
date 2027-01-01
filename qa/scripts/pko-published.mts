// Our preflop model with and without bounties beside GTO Wizard's published PKO / classic numbers (B-129). npx vite-node qa/scripts/pko-published.mts <icm|chipEV> [opener seats, 0 = UTG] [bounty scale]
// Source: blog.gtowizard.com "PKO versus Classic" (preflop RFI, responding to an open): 8-max, 1000 entries, 75 % left, stacks below.
import { preflopIcmGame, laterBountiesOnly } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, summaryText, type PreflopNode } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [model = 'icm', seats = '1,3,5', scale = '1'] = process.argv.slice(2), icm = model === 'icm';
const STACKS = [18.125, 25.125, 16.125, 53.125, 20.125, 37.125, 19.125, 12.125];
const PUB: Record<string, string> = {
  'rfi 1': '18 -> 21.8', 'rfi 3': '24 -> 32.8', 'rfi 5': '24.8 -> 30.1 (min-open)', 'rfi 6': 'shove 41.4 -> 61',
  '1>3': 'jam/raise/call 0/6.9/4 -> 2.6/2.5/14.6', '1>6': '7.8/2.6/9.5 -> 9.3/0/16.6', '1>7': '11.5/0/65.9 -> 10.1/0/71.8',
};
const base = withFieldSize(sitePreset('gg'), 1000), s0 = { ...withEventType(base, 'pko'), playersLeft: 750, tableSize: 8 };
const t = unevenSettings(s0, STACKS, STACKS.map((x) => (x > 30 ? 1.5 : 1)));
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
const game = preflopGameFromSettings(t, 0, true), g = preflopIcmGame(t, 0, true, { icm, bounty: true });
if ('reason' in g) throw new Error(g.reason);
const classic = preflopIcmGame({ ...withEventType(t, 'freezeout'), bounties: undefined } as typeof t, 0, true);
if ('reason' in classic) throw new Error(classic.reason);
const big = { ...g.game, bounty: { ...g.game.bounty!, units: g.game.bounty!.units.map((u) => u * +scale) } };
for (const k of seats.split(',').map(Number)) {
  const t0 = performance.now(), a = icm ? await svc.getIcm(game, k, classic.game, undefined, true) : await svc.get(game, k), t1 = performance.now(), b = await svc.getIcm(game, k, big, undefined, true), t2 = performance.now();
  if (k === +seats[0]) console.log('1x bounty bb', bountyPayoff(g.game, 1) / (b.icm?.chipValue ?? 1), 'chip value', a.icm?.chipValue, b.icm?.chipValue);
  console.log(`== opener ${k}: ${((t1 - t0) / 1000).toFixed(1)}s, with bounties ${((t2 - t1) / 1000).toFixed(1)}s`);
  for (const node of [{ kind: 'rfi', hero: k, opener: k }, ...[...Array(8).keys()].filter((p) => p > k).map((p) => ({ kind: 'vsRaise', hero: p, opener: k }))] as PreflopNode[]) {
    const id = node.kind === 'rfi' ? `rfi ${k}` : `${k}>${node.hero}`;
    console.log(id.padEnd(6), STACKS[node.hero], '\n  chips', summaryText(preflopReport(a, node, a.equities)), '\n  bount', summaryText(preflopReport(b, node, b.equities)), PUB[id] ? `\n  GTOW  ${PUB[id]}` : '');
  }
}
