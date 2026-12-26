// Poker audit of B-48 (stack per seat, bounties): npx vite-node qa/scripts/b48-critic.ts
import { shippedTieMatrix } from '../../tests/helpers';
import { pctOf } from '../../tests/helpers-b48';
import { solvePreflopOpener, tableDepth, type PreflopGame } from '../../src/lib/preflop';
import { preflopService } from '../../src/lib/preflopService';
import { preflopGameFromSettings } from '../../src/lib/preflopStudy';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { defaultSettings, type TournamentSettings } from '../../src/lib/tournament';
import { classOf, HAND_CLASSES } from '../../src/lib/hands';
void classOf;
const m = shippedTieMatrix(), t0 = Date.now();
const g = (stacks: number[], more: Partial<PreflopGame> = {}): PreflopGame => ({ n: stacks.length, stackBb: tableDepth(stacks), stacks, ante: { type: 'bb', amount: 1 }, openBb: 2, ...more });
const row = (x: any) => (x ? x.actions.map((a: string, i: number) => `${a}${x.sizes[i] || ''} ${pctOf(x, i).toFixed(1)}`).join(' | ') : 'null');
const hand = (x: any, l: string) => { if (!x) return ''; const h = HAND_CLASSES.findIndex((c) => c.label === l); return `${l}: ` + x.actions.map((a: string, i: number) => `${a} f${x.freq[i][h].toFixed(2)} ev${(x.ev[i][h] - x.ev[0][h]).toFixed(2)}`).join(', '); };

// 1. Terminal accounting: a payoff that records every final stack vector.
{
  const stacks = [30, 5, 40, 12, 2, 20], total = 109; let bad = 0, n = 0; const seen = new Set<string>();
  const payoff = { linear: false, bounty: () => 3, util: (st: readonly number[], w = -1, l = -1) => {
    n++; if (Math.abs(st.reduce((a, b) => a + b, 0) - total) > 1e-6 || Math.min(...st) < -1e-9) bad++;
    if (l >= 0 && (st[l] > 1e-9 || w < 0 || st[w] <= 1e-9)) bad++;
    if (l >= 0) seen.add(`${st.map((x) => +x.toFixed(1))} w${w} l${l}`);
    return Float64Array.from(st); } };
  for (const k of [0, 2, 3]) solvePreflopOpener(m, g(stacks), k, { payoff, foldValue: stacks, target: 0, maxIterations: 1 } as any);
  console.log(`1. terminals: ${n} vectors, ${bad} bad; bust samples:\n ` + [...seen].filter((_, i) => i % 9 === 0).slice(0, 14).join('\n '));
}
// 2. Short stacks behind / blinds.
const show = (name: string, stacks: number[], k: number, f?: (r: any) => void) => {
  const t = Date.now(), r: any = solvePreflopOpener(m, g(stacks), k);
  console.log(`\n${name} [${stacks}] opener ${k}: open ${row(r.open)} (conv ${r.converged}, ${Date.now() - t}ms)`); f?.(r);
};
const bb = (r: any) => console.log('  BB vs raise:', row(r.vsRaise[5]), '\n  k vs BB jam:', row(r.vsResponderJam[5]));
const sb = (r: any) => { console.log('  SB vs raise:', row(r.vsRaise[4]), '\n  BB after SB jam:', row(r.calls.coldJam[4][5]), '\n  k after SB jam + BB call:', row(r.calls.vsColdCall[4][5]), '\n  k vs SB jam:', row(r.vsResponderJam[4]));
  for (const l of ['AKo', 'QJs', '87s', '55', 'K7o', '72o']) console.log('   BB', hand(r.calls.coldJam[4][5], l)); for (const l of ['AQs', 'KQo', '87s', '66']) console.log('   k', hand(r.calls.vsColdCall[4][5], l)); };
show('even 30', [30, 30, 30, 30, 30, 30], 3, (r) => { bb(r); sb(r); });
show('BB 6', [30, 30, 30, 30, 30, 6], 3, bb);
show('BB 10', [30, 30, 30, 30, 30, 10], 3, bb);
show('SB 2', [30, 30, 30, 30, 2, 30], 3, sb);
show('SB 6', [30, 30, 30, 30, 6, 30], 3, sb);
show('BTN 8 opener', [30, 30, 30, 8, 30, 30], 3, bb);
show('BTN 14 opener', [30, 30, 30, 14, 30, 30], 3, bb);
show('BB 6 after open + SB call', [40, 40, 40, 40, 40, 6], 3, (r) => { console.log('  BB:', row(r.calls.vsCall[4][5]), '\n  k:', row(r.calls.vsSqueezeJam[4][5]), '\n  SB if k folds:', row(r.calls.callVsSqueezeJam[4][5]), '\n  SB if k calls:', row(r.calls.callVsJamCalled[4][5])); for (const l of ['KQo', '87s', '66', 'A5s', 'K9o']) console.log('   k', hand(r.calls.vsSqueezeJam[4][5], l)); });
show('3 players', [25, 15, 35], 0);
// 3. ICM and PKO through the app's own path.
const svc = preflopService({ m, fetchFile: () => Promise.reject(new Error('no grid')) });
const S = (stacks: number[], more: Partial<TournamentSettings> = {}): TournamentSettings => ({ ...defaultSettings(), tableSize: 9, stacks, buttonSeat: stacks.length - 2, stage: 'mid', fieldSize: 1000, playersLeft: 300, avgStackBb: 30, ...more });
const ft = (stacks: number[], more = {}) => S(stacks, { stage: 'finalTable', playersLeft: stacks.length, avgStackBb: stacks.reduce((a, b) => a + b) / stacks.length, ...more });
const pko = { eventType: 'pko' as const, bounty: { share: 0.5, progressive: 0.5 } };
const both = async (name: string, st: TournamentSettings, k: number, model = { icm: true, bounty: false }) => {
  const game = preflopGameFromSettings(st, 0, true), ig = preflopIcmGame(st, 0, true, model), n = game.n, t = Date.now();
  if (!('game' in ig)) return console.log(name, ig.reason);
  const r: any = await svc.getIcm(game, k, ig.game), c = r.icm.chipEv;
  console.log(`\n${name} [${game.stacks}] opener ${k} (${Date.now() - t}ms)`);
  for (const [nm, x] of [['chip ', c], ['model', r]] as any) console.log(`  ${nm} open ${row(x.open)}\n    BB vs raise ${row(x.vsRaise[n - 1])}\n    BB vs jam ${row(x.vsJam[n - 1])}\n    k vs BB jam ${row(x.vsResponderJam[n - 1])}`);
};
await both('FT leader BTN', ft([20, 25, 18, 70, 22, 25]), 3);
await both('FT mid BTN vs leader BB', ft([20, 6, 18, 25, 22, 70]), 3);
await both('PKO BTN covers', S([30, 30, 30, 50, 12, 15], pko), 3, { icm: false, bounty: true });
await both('PKO BTN covered', S([30, 30, 30, 15, 50, 50], pko), 3, { icm: false, bounty: true });
await both('PKO FT ICM+bounty', ft([20, 25, 18, 70, 22, 25], pko), 3, { icm: true, bounty: true });
console.log('\ntotal s', (Date.now() - t0) / 1000);
