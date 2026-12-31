// How often a normal preflop play is graded worse than right in Đấu bot, as a share of dealt hands.
import { preflopOf } from '../../tests/playHelpers';
import { preflopReport } from '../../src/lib/preflopStudy';
import { scorePreflop } from '../../src/lib/drillPreflop';
import { isGood } from '../../src/lib/drill';
import { PLAY_SPOTS, playGame } from '../../src/lib/play/spots';
import { HAND_CLASSES } from '../../src/lib/hands';
const n = (l: string) => (l.length === 2 ? 6 : l[2] === 's' ? 4 : 12);
for (const [id, kind, act] of [['btn40','vsRaise','call'],['co30','vsRaise','call'],['btn20','vsRaise','call'],['sb25','vsRaise','call'],['sb25','rfi','raise'],['sb25','rfi','call'],['btn20','rfi','raise'],['btn40','rfi','raise'],['sb25','vsLimp','raise']]) {
  const s = PLAY_SPOTS.find((x) => x.id === id)!, res = await preflopOf(playGame(s), s.opener);
  const r = preflopReport(res, { kind, hero: kind === 'rfi' ? s.opener : 8, opener: s.opener } as any), a = r.actions.indexOf(act as any), f = r.actions.indexOf('fold');
  let tot = 0; const bad: string[] = [];
  HAND_CLASSES.forEach((h, c) => { if (f >= 0 && r.freq[f][c] > 0.5) return; const g = scorePreflop(r, c, a).grade; if (!isGood(g!)) { tot += n(h.label); bad.push(h.label + (g === 'inaccuracy' ? '' : '!')); } });
  console.log(`${id} ${kind} ${act}: ${(tot / 13.26).toFixed(1)}% of hands (not folds) graded wrong (! = Sai or worse): ${bad.slice(0, 60).join(' ')}`);
}
