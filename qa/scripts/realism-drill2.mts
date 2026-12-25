import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { bustPlaces, dealPlan, defaultRunConfig, finishHand, resolveHand, startRun, handText, playersLeft } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize, withStage, defaultSettings, paidCount, STAGES } from '../../src/lib/tournament';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { parseRange, HAND_CLASSES } from '../../src/lib/hands';
import { parseCards, rng } from '../../src/lib/cards';
import { calcEquity } from '../../src/lib/equity';
import { icmReport } from '../../src/lib/icm';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopGameFromSettings, preflopReport } from '../../src/lib/preflopStudy';
import { usableReport, hardClassesPf, dealable, actionLabels } from '../../src/lib/drillPreflop';
import { parseHandHistories, heroPreflopSpots } from '../../src/lib/handHistory';
import { planSpot } from '../../src/lib/hhAnalysis';
const m = shippedTieMatrix();
// 1 blind all-in with shove + call ahead
{ const g = { stacks: [10, 12, 1.5], ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as any; const C = (s: string) => parseCards(s) as [number, number];
  const all = (v: number) => Array(169).fill(v);
  for (const hero of [2, 0]) { const plan: any = { no: 1, stacks: g.stacks, game: g, heroPos: hero, labels: ['BTN', 'SB', 'BB'], cards: [C('7c6c'), C('AhKd'), C('AsAd')], board: parseCards('Ac 9h 5d 2s Jh'), cls: [0, 0, 0], u: [0, 0, 0] };
    const s = solveMultiPushFold(m, g, {}); console.log('forced BB', s.forced.map((x) => x?.[2]));
    const r: any = resolveHand(plan, { push: [all(1), all(1), all(1)], call: [[all(1), all(1), all(1)], [all(1), all(1), all(1)]], forced: s.forced } as any, 'play'); console.log('hero', plan.labels[hero], r, bustPlaces(plan.stacks, r.final, 3), handText(plan, r, bustPlaces(plan.stacks, r.final, 3))); } }
// 2 blind jumps
for (const [field, size, start, avg, speed, seed] of [[200, 8, 'nearBubble', 15, 'turbo', 2], [200, 6, 'bubble', 10, 'turbo', 3], [200, 8, 'finalTable', 15, 'regular', 6], [100, 8, 'nearBubble', 20, 'regular', 4]] as any[]) {
  const base = withTableSize(withEventType(withFieldSize(sitePreset('gg'), field), 'freezeout'), size); let st = startRun(base, { ...defaultRunConfig(base), start, avgBb: avg, model: 'chipEV', speed }, seed); const o: string[] = [];
  while (!st.finish) { const p = dealPlan(st); const s = solveMultiPushFold(m, p.game, { maxIterations: 200, target: 0.005 }); const r: any = resolveHand(p, s as any, p.u[p.heroPos] < (0.35) ? 'fold' : 'fold'); const b = st.bb, l = playersLeft(st); st = finishHand(st, p, r); if (st.bb !== b && !st.finish) o.push(`#${st.no} left ${l} x${(st.bb / b).toFixed(2)} hero ${(st.seats.find((x) => x?.id === 0)!.chips / b).toFixed(1)}->${(st.seats.find((x) => x?.id === 0)!.chips / st.bb).toFixed(1)}`); }
  console.log('jumps seed', seed, 'hero always folds', o.join(' | ')); }
// 3 stages
const s0 = defaultSettings();
for (const [nm, s] of [['SNG 8-max default', withEventType(s0, 'sng')], ['SNG 9', withFieldSize(withEventType(withTableSize(s0, 9), 'sng'), 9)], ['18 8max', withFieldSize(withEventType(s0, 'freezeout'), 18)], ['45 8max', withFieldSize(withEventType(s0, 'freezeout'), 45)], ['100 8max', withFieldSize(withEventType(s0, 'freezeout'), 100)], ['1000', s0]] as any[]) console.log(nm, 'field', s.fieldSize, 'paid', paidCount(s), STAGES.map((x) => `${x}:${withStage(s, x).playersLeft}`).join(' '));
{ const s = withFieldSize(withEventType(s0, 'freezeout'), 45); const c = { ...defaultDrillConfig(s), stage: 'itm' as const }; const sp = fieldSpot(s, c, drillStageSettings(s, c), rng(1)); console.log('45 ITM drill: left', sp.settings.playersLeft, 'paid', paidCount(sp.settings), sp.stage, sp.game.stacks); }
// 4 cold-call
{ const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url); const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined });
  for (const [bb, k, j] of [[40, 0, 5], [40, 4, 5], [60, 3, 5], [40, 5, 6]]) { const res = await svc.get(preflopGameFromSettings(s0, bb), k); const r = preflopReport(res, { kind: 'vsRaise', hero: j, opener: k }, res.equities); console.log(bb, 'opener', k, 'hero', j, actionLabels(r).join('/'), 'dealt?', !!usableReport(res, { kind: 'vsRaise', hero: j, opener: k }, res.equities));
    for (const h of ['TT', '99', '77', '55', 'AQs', 'AJs', 'KQs', 'QJs', 'JTs', 'AQo']) { const i = HAND_CLASSES.findIndex((x) => x.label === h); console.log('  ', h, r.freq.map((f) => (100 * f[i]).toFixed(0)).join('/'), 'ev', r.evVsFold.map((e) => e[i].toFixed(2)).join('/'), 'dealable', dealable(r, i), hardClassesPf(r).includes(i)); } } }
// 5 numbers
const pl = (r: string) => parseRange(r) as any;
for (const t of ['22+', 'A2s+', 'KTo+', '55-88', '88-55', 'A5s-A2s', 'AK', 'AKs:0.5', 'JTs-54s', 'T9s+', 'random']) { try { const p: any = parseRange(t); console.log('range', t, JSON.stringify(p).length, Array.isArray(p) || ArrayBuffer.isView(p) ? Array.from(p as any).filter((x: any) => x > 0).length : Object.keys(p)); } catch (e) { console.log('range', t, 'ERR', (e as Error).message); } }
void pl; void calcEquity;
const ic: any = icmReport({ stacks: [50, 30, 20], payouts: [0.5, 0.3, 0.2], others: [] } as any); console.log('icm', JSON.stringify(ic).slice(0, 200), 'ref .3839 .3275 .2886');
const hu = solveMultiPushFold(m, { stacks: [10, 10], ante: { type: 'none', amount: 0 }, mode: 'chipEV' } as any, {}); const pct = (f: ArrayLike<number>) => HAND_CLASSES.reduce((a, h, i) => a + h.combos.length * f[i], 0) / 13.26; console.log('HU 10bb push', pct(hu.push[0]).toFixed(1), 'call', pct(hu.call[0][1]).toFixed(1), 'ref 58 / 37');
// 6 hand history: hero opens, faces a 3-bet; and side pot
const H = (acts: string) => `PokerStars Hand #1: Tournament #2, $10+$1 USD Hold'em No Limit - Level V (100/200) - 2024/01/15 20:30:00 ET
Table '2 1' 6-max Seat #1 is the button
Seat 1: a (8000 in chips)
Seat 2: b (8000 in chips)
Seat 3: c (8000 in chips)
Seat 4: Hero (8000 in chips)
c: posts the ante 200
b: posts small blind 100
c: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Ah Qs]
${acts}`;
const r = parseHandHistories(H('Hero: raises 200 to 400\na: raises 800 to 1200\nb: folds\nc: folds\nHero: folds\nUncalled bet (800) returned to a\na collected 1300 from pot\n*** SUMMARY ***\nTotal pot 1300 | Rake 0'));
console.log(r.errors, r.hands[0]?.warnings); for (const s of heroPreflopSpots(r.hands[0])) console.log(s.position, s.raisesBefore, s.action, JSON.stringify(planSpot(r.hands[0], s)).slice(0, 260));
