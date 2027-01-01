// How often the BB folds against an early open and a call, by the caller's stack (realism-11 R-3): npx vite-node qa/scripts/bb-after-call.mts
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, summaryText } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
const show = (r: any, hero: number, caller: number) => { const x = preflopReport(r, { kind: 'vsCall', hero, opener: 0, responder: hero, caller } as never, r.equities); return summaryText(x).replace(/ · (hỗn|không).*/, ''); };
for (const S of [[20.5, 20, 30, 30, 30, 30, 30, 39], [20.5, 40, 30, 30, 30, 30, 30, 39], [20.5, 12, 30, 30, 30, 30, 30, 39], [40, 40, 40, 40, 40, 40, 40, 40], [20, 20, 20, 20, 20, 20, 20, 20]]) {
  const t = unevenSettings({ ...withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), playersLeft: 500, tableSize: 8 }, S, S.map(() => 1.5)), game = preflopGameFromSettings(t, 0, true), g: any = preflopIcmGame(t, 0, true, { icm: false, bounty: true });
  const a = await svc.get(game, 0), b = await svc.getIcm(game, 0, g.game, undefined, true);
  for (const c of [1, 5]) { try { console.log(S.join('/'), 'caller', c, '| chips', show(a, 7, c), '| bounty', show(b, 7, c)); } catch (e) { console.log(S.join('/'), c, String(e).slice(0, 80)); } }
}
