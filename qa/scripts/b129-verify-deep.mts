// A deep SB / BTN first in over short blinds in a PKO: how the small raise is graded where the all-in is best: npx vite-node qa/scripts/b129-verify-deep.mts
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, shovesForShort, type PreflopNode } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { scorePfd } from '../../src/lib/drillPreflopLevel';
import { HAND_CLASSES } from '../../src/lib/hands';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings, unevenClasses } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
const B = [27.5, 41.5, 24, 20.5, 20.5];
const T: [string, number, number[], number[]][] = [
  ['SB 30.5 / BB 13 (played)', 6, [...B, 19.5, 30.5, 13], [7.5, 7.5, 9, 6.5, 5.5, 4.5, 7.5, 5.5].map((x) => x / 4.5)],
  ['SB 53 / BB 10.5 (played)', 6, [35, 42, 21, 15.5, 51.5, 21.5, 53, 10.5], [5.5, 10, 4.5, 5.5, 4.5, 6.5, 6.5, 5.5].map((x) => x / 4.5)],
  ['SB 31.5 / BB 16 (played)', 6, [18, 24.5, 51, 66, 27.5, 19.5, 31.5, 16], [4.5, 5.5, 6.5, 9, 7.5, 4.5, 4.5, 4.5].map((x) => x / 4.5)],
  ['BTN 56.5 / 21.5 / 9.5 (played)', 5, [63, 16.5, 19, 21, 12.5, 56.5, 21.5, 9.5], [5.5, 4.5, 4.5, 4.5, 4.5, 7.5, 5.5, 4.5].map((x) => x / 4.5)],
];
for (const [name, k, S, bs] of T) for (const bounty of [false, true]) {
  const t = unevenSettings({ ...withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), playersLeft: 500, avgStackBb: 40, tableSize: 8 }, S, bs), game = preflopGameFromSettings(t, 0, true);
  const g = preflopIcmGame(t, 0, true, { icm: false, bounty: true }); if ('reason' in g) throw new Error(g.reason);
  const sol = bounty ? await svc.getIcm(game, k, g.game, undefined, true) : await svc.get(game, k), r = preflopReport(sol, { kind: 'rfi', hero: k, opener: k } as PreflopNode, sol.equities);
  const raise = r.actions.indexOf('raise'), jam = r.actions.indexOf('allin'), c: Record<string, number> = {}, bad: string[] = []; let n = 0;
  for (const h of unevenClasses(r)) { if (r.best[h] !== jam) continue; const w = HAND_CLASSES[h].combos.length, { score } = scorePfd(r, h, raise); n += w; c[score.grade] = (c[score.grade] ?? 0) + w; if (score.grade === 'mistake' || score.grade === 'blunder') bad.push(`${HAND_CLASSES[h].label} ${score.lossBb.toFixed(2)}`); }
  console.log(name, bounty ? 'bounty' : 'plain', r.summary.map((x) => `${x.action} ${x.pct.toFixed(1)}`).join(' '), '| shove note', shovesForShort(r), '| raise graded where shove is best (% of combos):', Object.entries(c).map(([a, b]) => `${a} ${(100 * b / n).toFixed(0)}`).join(' '), '|', bad.slice(0, 14).join(', '));
}
