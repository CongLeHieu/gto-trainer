// Freq and loss of single hands: rc-mini-loss.mts <bb> <kind> <hands,comma>
import { preflopOf } from '../../tests/playHelpers';
import { preflopReport } from '../../src/lib/preflopStudy';
import { fairPreflop } from '../../src/lib/play/fairGrade';
import { scorePreflop } from '../../src/lib/drillPreflop';
import { huSpot, playGame } from '../../src/lib/play/spots';
import { HAND_CLASSES } from '../../src/lib/hands';
const [bb, kind, hands] = process.argv.slice(2);
const res = await preflopOf(playGame(huSpot(+bb)), 0);
const r = preflopReport(res, { kind, hero: kind === 'rfi' ? 0 : 1, opener: 0 } as never);
console.log(r.actions.join()); for (const h of hands.split(',')) { const c = HAND_CLASSES.findIndex((x) => x.label === h); console.log(bb, kind, h, r.actions.map((a, i) => { const s = scorePreflop(r, c, i), f = fairPreflop(r, c, i); return `${a} ${(100 * r.freq[i][c]).toFixed(0)}% ev${(s.ev[i]-Math.max(...s.ev)).toFixed(2)} loss${s.losses[i].toFixed(2)}>${f.grade}`; }).join(' | ')); }
