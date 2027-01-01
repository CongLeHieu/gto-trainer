// The model's preflop choices hand by hand, and the grade each option gets in Đấu bot. args: spot kind [action to list]
import { preflopOf } from '../../tests/playHelpers';
import { preflopReport } from '../../src/lib/preflopStudy';
import { scorePreflop, pfLosses } from '../../src/lib/drillPreflop';
import { PLAY_SPOTS, playGame } from '../../src/lib/play/spots';
import { HAND_BY_LABEL, HAND_CLASSES } from '../../src/lib/hands';
const className = (c: number) => HAND_CLASSES[c].label, classIndex = (h: string) => HAND_CLASSES.indexOf(HAND_BY_LABEL.get(h)!);
const [id, kind, ...hands] = process.argv.slice(2);
const s = PLAY_SPOTS.find((x) => x.id === id)!, res = await preflopOf(playGame(s), s.opener);
const op = ['vs3bet', 'vs3betJam', 'vsIso', 'vsLimpJam'].includes(kind);
const r = preflopReport(res, (kind === 'rfi' ? { kind, hero: s.opener, opener: s.opener } : op ? { kind, hero: s.opener, opener: s.opener, responder: 8 } : { kind, hero: 8, opener: s.opener }) as any);
if (!hands.length) for (const [a, act] of r.actions.entries()) console.log(`${act}: ` + Array.from({ length: 169 }, (_, c) => c).filter((c) => r.freq[a][c] >= 0.2 && (!r.reach || r.reach[c] > 0.01)).map((c) => `${className(c)}${r.freq[a][c] < 0.95 ? ':' + Math.round(100 * r.freq[a][c]) : ''}`).join(' '));
for (const h of hands) { const c = classIndex(h), l = pfLosses(r, c).loss; console.log(h.padEnd(4), r.actions.map((a, i) => `${a} ${(100 * r.freq[i][c]).toFixed(0)}% -${(Math.max(...r.evVsFold.map((e) => e[c])) - r.evVsFold[i][c]).toFixed(2)} [soft ${l[i].toFixed(2)} ${scorePreflop(r, c, i).grade}]`).join(' | ')); }
