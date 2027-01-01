// The user's hand 45 (2027-01-01): LJ 10bb, Q9o, in the money. What raise, all-in and limp are worth there: npx vite-node qa/scripts/run-q9o.mts
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, summaryText } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { scorePreflop } from '../../src/lib/drillPreflop';
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
const S: [string, number, number[], string[]][] = [['hand 45', 3, [33, 15, 8.5, 10, 51.1, 6.8, 7.7, 9.3, 10.7], ['Q9o', 'J9s', 'K9o', 'QTo', 'A8o', 'Q5o', '72o']], ['hand 46', 2, [15, 8.5, 12.5, 51.1, 6.8, 10.3, 8.8, 8.7, 32], ['J9s', 'Q9o', 'T8s']]];
for (const [name, k, stacks, hands] of S) {
  const t = { ...unevenSettings({ ...withEventType(withFieldSize(sitePreset('live'), 1000), 'freezeout'), playersLeft: 78, tableSize: 9 }, stacks, stacks.map(() => 1)), avgStackBb: 21.2 };
  const game = { ...preflopGameFromSettings(t as never, 0, true), openBb: 2.5 }, g = preflopIcmGame(t as never, 0, true, { icm: true, bounty: false });
  if ('reason' in g) throw new Error(g.reason);
  const r = await svc.getIcm(game, k, g.game, undefined, true), rep = preflopReport(r, { kind: 'rfi', hero: k, opener: k }, r.equities);
  console.log(name, game.openBb, summaryText(rep));
  for (const h of hands) { const c = HAND_BY_LABEL.get(h)!.index; console.log(' ', h, rep.actions.map((a, i) => `${a} ${(100 * rep.freq[i][c]).toFixed(1)}% ${rep.evVsFold[i][c].toFixed(3)}`).join(' | '), 'grade of raise', JSON.stringify(scorePreflop(rep, c, rep.actions.indexOf('raise')))); }
}
