// BTN opens in a PKO beside published numbers (bbz, GTO Wizard; docs/PREFLOP.md §12): npx vite-node qa/scripts/pko-btn.mts
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, summaryText } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const cases: [string, number[], number][] = [['sym25 44.6(chipEV)', [25,25,25,25,25,25,25,25], 750], ['covered 30/35 37.3', [25,25,25,25,25,25,30,35], 750], ['covers 25/20 53.4', [25,25,25,25,25,40,25,20], 750], ['40avg covered 41.9', [40,40,40,40,40,35,50,60],500], ['40avg covers 54.1', [40,40,40,40,40,60,35,30],500]];
for (const [name, S, left] of cases) {
  const t = unevenSettings({ ...withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), playersLeft: left, tableSize: 8 }, S, S.map(() => 1000/left));
  const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
  const game = preflopGameFromSettings(t, 0, true), g: any = preflopIcmGame(t, 0, true, { icm: true, bounty: true });
  const c = await svc.get(game, 5), b = await svc.getIcm(game, 5, g.game, undefined, true), f = (r: any, kind: string, hero: number) => summaryText(preflopReport(r, { kind, hero, opener: 5 } as any, r.equities)).replace(/ · hỗn.*/, '');
  console.log(name, '| chip', f(c, 'rfi', 5), '|', f(b, 'rfi', 5), '| SB', f(b, 'vsRaise', 6), '| BB', f(c, 'vsRaise', 7), '->', f(b, 'vsRaise', 7));
}
