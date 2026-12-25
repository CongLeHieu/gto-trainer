// T-8 training plan: main-thread cost of the plan view, of one answered hand while a step runs, and of building the plan.
// Run: node --expose-gc node_modules/vite-node/dist/cli.mjs bench/trainingPlan.bench.ts → bench/results/trainingPlan.json
// History: 5,000 decisions per drill (the DB keeps no more) over 90 days (16 % mistakes + blunders, 8 % replays), read as the account does: the
// newest 1,000 of each drill + the newest 1,000 mistakes / replays of each. Not in npm run bench.
import { gzipSync } from 'node:zlib';
import { closeBar, planStore, startStep, trainRows } from '../src/components/planRun';
import { decisionLog, logDecision } from '../src/components/decisionLog';
import { planBar } from '../src/components/trainerView';
import { rng } from '../src/lib/cards';
import { buildPlan, DailyPlan, stepDone } from '../src/lib/dailyPlan';
import { defaultDrillConfig, DrillGrade, DrillRecord, drillRecord, generateSpot, readRecord } from '../src/lib/drill';
import { pfdIcmOffText, PFD_STACKS } from '../src/lib/drillPreflop';
import { icmPrint, PfdDecision, pfdReplay, readPfdDecision } from '../src/lib/drillPreflopHistory';
import { replaySpot } from '../src/lib/drillReport';
import { HAND_CLASSES } from '../src/lib/hands';
import { breakdown, dayOf, dueCards, joinRows, leakProfile, preflopRow, pushfoldRow, ReviewCard, reviewCards, TrainRow, weekly } from '../src/lib/leaks';
import { preflopGameErrors } from '../src/lib/preflop';
import { preflopIcmGame } from '../src/lib/preflopIcm';
import { preflopGameFromSettings } from '../src/lib/preflopStudy';
import { defaultSettings, sitePreset, TournamentSettings, withEventType, withFieldSize } from '../src/lib/tournament';
import { flush, record, timeMs } from './harness';

const N = 5000, DAYS = 90, NOW = new Date(2026, 11, 25, 12).getTime(), DAY = dayOf(new Date(NOW));
const r = rng(8);
const uuid = (i: number) => `${(i + 1e7).toString(16).padStart(8, '0')}-7c2e-4f1a-9b3d-5e6f7a8b9c0d`;
const at = (i: number) => new Date(NOW - 86400000 - (N - i) * (DAYS * 86400000 / N));
const gradeOf = (): [DrillGrade, number] => { const x = r(); return x < .6 ? ['best', 0] : x < .8 ? ['correct', .02 * r()] : x < .84 ? ['inaccuracy', .05 + .2 * r()] : x < .955 ? ['mistake', .3 + .7 * r()] : ['blunder', 1 + 4 * r()]; };
const settings = sitePreset('gg');
const spots = (s: TournamentSettings) => Array.from({ length: 300 }, (_, k) => generateSpot(s, { ...defaultDrillConfig(s), stage: (['mid', 'bubble', 'itm', 'finalTable'] as const)[k % 4], stacks: 'random', pko: s.eventType === 'pko' }, rng(k + 1)));

function pushfold(s: TournamentSettings, n = N): DrillRecord[] {
  const pool = spots(s);
  return Array.from({ length: n }, (_, i) => {
    const sp = pool[Math.floor(r() * pool.length)], [grade, lossBb] = gradeOf();
    const node = sp.candidates[Math.floor(r() * sp.candidates.length)];
    const score = { action: r() < .5 ? 'fold' as const : 'play' as const, best: 'play' as const, evPlay: 0, evFold: 0, freqChosen: 0, lossBb, stakeBb: 2.123456, lossShare: lossBb / 1e4, grade };
    return drillRecord(sp, node, Math.floor(r() * 169), score, uuid(Math.floor(i / 25)), at(i), r() < .08 ? { hard: true, replay: true, ms: 3000 + i } : { hard: r() < .5, level: 2, ms: 3000 + i });
  });
}
function preflop(model: 'chipEV' | 'icm', n = N): PfdDecision[] {
  const s = defaultSettings(), acts = ['fold', 'call', 'raise', 'allin'] as const;
  return Array.from({ length: n }, (_, i) => {
    const [grade, loss] = gradeOf(), opener = Math.floor(r() * 6), hero = opener + 1 + Math.floor(r() * (7 - opener));
    return {
      session_id: uuid(Math.floor(i / 25)), node: 'vsRaise', stack_bb: PFD_STACKS[Math.floor(r() * PFD_STACKS.length)], model, hand: HAND_CLASSES[Math.floor(r() * 169)].label,
      action: acts[Math.floor(r() * 4)], best: acts[Math.floor(r() * 4)], grade, ev_loss_bb: Math.round(loss * 1e6) / 1e6, stake_bb: 2.123456,
      spot: { n: 8, hero, opener, ante: s.ante, openBb: s.open.openBb, title: 'BB đối mặt open của BTN', act: 'All-in 30bb', bestAct: 'Raise 7.5bb', hard: true, ms: 3000 + i, ...(r() < .08 ? { replay: true as const } : { level: 2 as const }), ...(model === 'icm' ? { icm: icmPrint(s) } : {}) },
      created_at: at(i).toISOString(),
    };
  });
}
const bad = (x: { grade: string; spot: { replay?: true } }) => x.grade === 'mistake' || x.grade === 'blunder' || x.spot.replay === true;
/** The two queries of one table, as fresh objects (JSON), newest first. */
function queries<T extends DrillRecord | PfdDecision>(xs: T[]): [string, string] {
  const rows = xs.map((x, i) => ({ id: 100000 + i, ...x })).reverse();
  return [JSON.stringify(rows.slice(0, 1000)), JSON.stringify(rows.filter(bad).slice(0, 1000))];
}
const ok = <T>(xs: (T | null)[]) => xs.filter((x): x is T => x !== null);
const pf = pushfold(settings), pre = preflop('chipEV');
const [pfA, pfB] = queries(pf), [prA, prB] = queries(pre);

// Payload of one load of the plan view.
const texts = [pfA, pfB, prA, prB], kb = (s: string) => Buffer.byteLength(s) / 1024;
texts.forEach((t, i) => console.log(['pf.recent', 'pf.review', 'pre.recent', 'pre.review'][i], JSON.parse(t).length, 'rows', kb(t).toFixed(0), 'KB', (gzipSync(t).length / 1024).toFixed(0), 'KB gz'));
record({ id: 'plan.payload.raw', value: texts.reduce((a, t) => a + kb(t), 0), unit: 'KB', better: 'lower' });
record({ id: 'plan.payload.gzip', value: texts.reduce((a, t) => a + gzipSync(t).length / 1024, 0), unit: 'KB', better: 'lower' });

const parse = () => {
  const [a, b, c, d] = texts.map((t) => JSON.parse(t) as unknown[]);
  return { recent: [...ok(ok(a.map(readRecord)).map(pushfoldRow)), ...ok(c.map(readPfdDecision)).map(preflopRow)], review: [...ok(ok(b.map(readRecord)).map(pushfoldRow)), ...ok(d.map(readPfdDecision)).map(preflopRow)], from: {} };
};
const ms = (id: string, f: () => unknown, runs = 25, note?: string) => record({ id, value: timeMs(f, runs, 10), unit: 'ms', better: 'lower', note });
const one = (id: string, f: () => unknown) => { const t = performance.now(); f(); record({ id, value: performance.now() - t, unit: 'ms', better: 'lower', note: 'first call, cold JIT' }); };
one('plan.parse.cold', parse);
ms('plan.parse', parse);
const loaded = parse();
planStore.set({ uid: 'u', loaded, err: '', plan: null });
one('plan.trainRows.cold', trainRows);
ms('plan.trainRows', trainRows);
const { recent, history } = trainRows();
console.log('recent', recent.length, 'history', history.length);
ms('plan.joinRows', () => joinRows(recent, loaded.review));
one('plan.leakProfile.cold', () => leakProfile(recent));
ms('plan.leakProfile', () => leakProfile(recent));
one('plan.reviewCards.cold', () => reviewCards(history));
ms('plan.reviewCards', () => reviewCards(history));
const cards = reviewCards(history).cards, due = dueCards(cards, DAY);
console.log('cards', cards.length, 'due', due.length);
ms('plan.weekly', () => weekly(recent));
ms('plan.breakdown.both', () => { breakdown(recent, 'pushfold'); breakdown(recent, 'preflop'); });
const step = { type: 'free', src: 'preflop', hands: 15 } as const;
ms('plan.stepDone', () => stepDone(step, history, DAY));

// `ready`, as planRun.ts (not exported).
const pfReady = (s: TournamentSettings, c: ReviewCard) => c.row.src === 'pushfold' && replaySpot(s, c.row.rec) !== null;
const preReady = (s: TournamentSettings, c: ReviewCard) => {
  if (c.row.src !== 'preflop') return false;
  const it = pfdReplay(s, c.row.rec), game = preflopGameFromSettings(it.settings, it.stackBb);
  if (preflopGameErrors(game).length) return false;
  if (it.model !== 'icm') return true;
  const ig = preflopIcmGame(it.settings, it.stackBb);
  return !pfdIcmOffText('reason' in ig ? ig.reason : null, game);
};
const readyOn = (s: TournamentSettings) => (c: ReviewCard) => (c.row.src === 'pushfold' ? pfReady(s, c) : preReady(s, c));
function planCase(id: string, s: TournamentSettings, h: readonly TrainRow[], none = false) {
  let calls = 0, yes = 0, p: DailyPlan | null = null;
  const can = readyOn(s), f = (c: ReviewCard) => { calls++; const o = can(c) && !none; if (o) yes++; return o; };
  one(`plan.build.${id}.cold`, () => { p = buildPlan(recent, h, DAY, { card: f }); });
  const c1 = calls, y1 = yes;
  ms(`plan.build.${id}`, () => buildPlan(recent, h, DAY, { card: f }), 7, `${c1} ready() calls, ${y1} true, due ${dueCards(reviewCards(h).cards, DAY).length}`);
  console.log(id, 'ready calls', c1, 'true', y1, 'steps', p!.steps.length);
}
ms('plan.build.noReady', () => buildPlan(recent, history, DAY));
planCase('normal', settings, history);
// Cards that cannot be rebuilt are tried one after the other, until 12 can.
const cardsOf = (src: TournamentSettings) => ok(ok(pushfold(src).filter(bad).slice(-1000).map(readRecord)).map(pushfoldRow));
const plain = cardsOf({ ...settings, eventType: 'freezeout' }), bounty = cardsOf(withEventType(settings, 'pko'));
const icmCards = preflop('icm').filter(bad).slice(-1000).map((x) => preflopRow(readPfdDecision(x)!));
const big = withFieldSize(settings, 50_000);
const cases: [string, TournamentSettings][] = [
  ['pko', withEventType(settings, 'pko')], ['satellite', withEventType(settings, 'satellite')], ['field50k', big],
];
for (const [id, s] of cases) {
  planCase(`pushfold.on.${id}`, s, id === 'pko' ? bounty : plain);
  planCase(`icmPreflop.on.${id}`, s, icmCards);
}
// Upper bound: every due card is rebuilt in full, then refused.
planCase('noneReady', settings, history, true);
planCase('noneReady.field50k', big, history, true);
for (const src of ['pushfold', 'preflop'] as const) { const xs = due.filter((c) => c.row.src === src).slice(0, 200); ms(`plan.ready.${src}.x${xs.length}`, () => xs.map(readyOn(settings)), 7); }

// One answered hand: the decisionLog subscriber of planRun.ts.
const rec = { ...pre[N - 1], session_id: uuid(9e5), created_at: new Date().toISOString() };
/** Never over: a finished step is no longer counted (planRun.ts updateBar), so it would time nothing. */
const endless = { ...step, hands: 1e6 };
const answer = () => logDecision({ src: 'preflop', uid: 'u', rec: { ...rec, spot: { ...rec.spot, ms: decisionLog.get().rows.length } } });
ms('plan.answer.idle', answer, 40, 'plan chunk loaded, no step');
await startStep(settings, endless);
console.log('bar', planBar.get().step);
one('plan.answer.step.first', answer);
ms('plan.answer.step', answer, 40, 'step running');
closeBar();
for (let i = 0; i < 1000; i++) answer();
await startStep(settings, endless);
ms('plan.answer.step.after1000', answer, 40, '1,000+ answers in this page load');
closeBar();
flush(new URL('./results/trainingPlan.json', import.meta.url).pathname);
