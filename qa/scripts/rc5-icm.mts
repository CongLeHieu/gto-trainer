// Round 5: chipEV against ICM with stacks per seat. npx vite-node qa/scripts/rc5-icm.mts <stacks UTG..BB> <opener> [players left]
import { besideShort, preflopReport, preflopGameFromSettings } from '../../src/lib/preflopStudy';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopService } from '../../src/lib/preflopService';
import { HAND_CLASSES } from '../../src/lib/hands';
import { defaultSettings } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), st = process.argv[2].split(',').map(Number), k = +process.argv[3], left = +(process.argv[4] ?? st.length), n = st.length, ix = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
// Seat 1 = UTG: the button is seat n-2 (3 players: seat 1).
const s: any = { ...defaultSettings(), tableSize: n <= 6 ? 6 : 9, ante: { type: 'bb', amount: 1 }, eventType: 'freezeout', speed: 'regular', fieldSize: 1000, payoutPreset: 'top15', stage: 'finalTable', startingStackBb: 100, heroSeat: 1, buttonSeat: n - 2, site: 'gg', open: { openBb: 2, sb: 'limpRaise' }, playersLeft: left, avgStackBb: 30, stacks: st };
const game = preflopGameFromSettings(s, 30, true), ig: any = preflopIcmGame(s, 30, true); if (ig.reason) { console.log(ig.reason); process.exit(); }
const svc = preflopService({ m, fetchFile: async () => { throw new Error('no grid'); }, warn: () => undefined });
const show = (tag: string, r: any) => { const line = (kind: string, hero: number) => { const node: any = { kind, hero, opener: k }, q: any = preflopReport(r, node, r.equities), a = q.actions.indexOf('allin');
  console.log(`  ${tag} ${kind === 'rfi' ? 'first in' : `${q.labels[hero]} vs open`}: ${q.summary.map((x: any) => `${x.action} ${x.pct.toFixed(1)}`).join(' ')} | ${['AA', 'KK', 'AKs', 'KJs', '55', '72o'].map((l) => `${l} ${q.actions.map((x: string, i: number) => `${x[0]}${q.evVsFold[i][ix(l)].toFixed(2)}`).slice(1).join('/')}`).join(' ')} | jam ${a < 0 ? '' : HAND_CLASSES.filter((_, h) => q.freq[a][h] > 0.3).map((c) => c.label).slice(0, 25).join(' ')}`); };
  line('rfi', k); for (let j = k + 1; j < n; j++) if (r.vsRaise[j]) line('vsRaise', j); };
console.log(`[${game.stacks}] opener ${k}, ${left} left`); const t = Date.now();
const r: any = await svc.getIcm(game, k, ig.game); show('chipEV', r.icm.chipEv); show('ICM', r); console.log(`  ${Date.now() - t} ms`);
