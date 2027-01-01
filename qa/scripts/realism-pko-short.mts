// Grade of an open all-in from a short stack that everybody behind covers, without and with bounties (1× each): npx vite-node qa/scripts/realism-pko-short.mts <icm|chipEV>
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, type PreflopNode } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { scorePfd } from '../../src/lib/drillPreflopLevel';
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings, unevenClasses } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const model = process.argv[2] ?? 'chipEV', icm = model === 'icm';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
for (const [k, bb, behind] of [[5, 10, 22], [5, 12, 30], [5, 14, 30], [4, 10, 25], [4, 12, 30], [3, 10, 30], [3, 12, 30]] as const) {
  const S = Array.from({ length: 8 }, (_, p) => (p === k ? bb : behind));
  const t = unevenSettings({ ...withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), playersLeft: 500, avgStackBb: 40, tableSize: 8 }, S, S.map(() => 1)), game = preflopGameFromSettings(t, 0, true);
  const g = preflopIcmGame(t, 0, true, { icm, bounty: true }), c = preflopIcmGame({ ...withEventType(t, 'freezeout'), bounties: undefined } as typeof t, 0, true);
  if ('reason' in g || 'reason' in c) throw new Error('game');
  const node = { kind: 'rfi', hero: k, opener: k } as PreflopNode;
  for (const [name, sol] of [['plain', icm ? await svc.getIcm(game, k, c.game, undefined, true) : await svc.get(game, k)], ['bounty', await svc.getIcm(game, k, g.game, undefined, true)]] as const) {
    const r = preflopReport(sol, node, sol.equities), dealt = unevenClasses(r), jam = r.actions.indexOf('allin');
    console.log(`seat ${k} ${bb}bb, all others ${behind}: ${name}`, r.summary.map((x) => `${x.action} ${x.pct.toFixed(1)}`).join(' '));
    console.log('   jam graded:', ['22', '55', '88', 'TT', 'AA', 'A5s', 'A9o', 'ATo', 'AJo', 'AKo', 'KQo', 'KTs'].map((l) => { const h = HAND_BY_LABEL.get(l)!.index, { score } = scorePfd(r, h, jam); return `${l}${dealt.includes(h) ? '' : '(not dealt)'} ${score.grade} ${score.lossBb.toFixed(2)}`; }).join(' | '));
  }
}
