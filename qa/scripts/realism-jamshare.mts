// How often the BB folds, calls, raises small or jams against an open or a limp, per table (realism round 3).
import { preflopOf } from '../../tests/playHelpers';
import { PLAY_SPOTS, HU_SPOTS, playGame, bbSeat } from '../../src/lib/play/spots';
import { preflopReport } from '../../src/lib/preflopStudy';
const W = Array.from({ length: 169 }, (_, c) => { const r = Math.floor(c / 13), k = c % 13; return r === k ? 6 : k > r ? 4 : 12; });
for (const s of [...PLAY_SPOTS, ...HU_SPOTS]) { const g = playGame(s), r = await preflopOf(g, s.opener); const b = bbSeat(s);
 for (const kind of ['vsRaise','vsLimp'] as const) { try { const p: any = preflopReport(r, { kind, hero: b, opener: s.opener } as any);
  const combos = (c: number) => { const hi = Math.floor(c / 13), lo = c % 13; return hi === lo ? 6 : 1; };
  console.log(s.id, kind, p.actions.map((a: string, i: number) => `${a} ${(100 * (p.freq[i].reduce((x: number, y: number, c: number) => x + y * W[c], 0) / 1326)).toFixed(1)}`).join(' | ')); } catch (e) { console.log(s.id, kind, String(e).slice(0, 80)); } } }

