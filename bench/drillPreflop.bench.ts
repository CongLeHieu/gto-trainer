// B-45 preflop drill (perf review B-45): what one hand costs, outside the browser.
// Run: node --expose-gc node_modules/vite-node/vite-node.mjs bench/drillPreflop.bench.ts
// Writes bench/results/drillPreflop.json (read by check.mjs like the other result files). DP_ICM=0 skips the ICM session.
//
// drill.preflop.prepare.main.*  = the main-thread part of PreflopDrill's prepare() after the worker answered: the
//   candidate loop (nodeSolution + preflopReport + hardClassesPf per candidate until one is usable) + deal + sizes /
//   prompt / seats / notes. Seeds 1..200 of the default config (all 8 kinds, all 7 stacks) on 9-max; p50 / max, and
//   the number of preflopReport calls of the worst seed. Also the narrowest config (vs 5-bet shove only).
// drill.preflop.clone.*         = structuredClone of the worker's answer (what postMessage copies to the main thread):
//   v8.serialize bytes and clone time, chipEV grid answer 9-max UTG 60bb, and the ICM answer (carries a chipEV copy).
// drill.preflop.session.*       = a 60-hand chipEV session on one preflopService (draws exactly as prepare does):
//   worker time per request (grid file read + decode on the first visit of a sub-game; LRU after), p50 / p90 / max.
// drill.preflop.icmSession.*    = 12 hands (DP_ICM_HANDS=n) of an ICM session (9-max bubble): worker time per request, p50 / max.
import { readFileSync } from 'node:fs';
import { serialize } from 'node:v8';
import { candidateNodes, dealPreflop, defaultPfdConfig, drawNode, drawStack, PfdConfig, pfdNotes, pfdPrompt, pfdSizes, seatStates, usableReport } from '../src/lib/drillPreflop';
import { rng } from '../src/lib/cards';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { preflopIcmGame } from '../src/lib/preflopIcm';
import * as study from '../src/lib/preflopStudy';
import { preflopGameFromSettings } from '../src/lib/preflopStudy';
import { defaultPlayersLeft, defaultSettings, TournamentSettings } from '../src/lib/tournament';
import { flush, record } from './harness';
import { shippedTieMatrix } from '../tests/helpers';

const OUT = new URL('./results/drillPreflop.json', import.meta.url).pathname;
const m = shippedTieMatrix();
const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svcOf = () => preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined });
const q = (xs: number[], p: number) => { const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };

const base: TournamentSettings = { ...defaultSettings(), tableSize: 9 };

type Res = Awaited<ReturnType<ReturnType<typeof svcOf>['get']>>;

/** The main-thread work of prepare() on a worker answer (mirrors PreflopDrill.tsx prepare, minus the await). */
function mainPart(n: number, config: PfdConfig, res: Res, first: ReturnType<typeof drawNode>, stackBb: number, rand: () => number) {
  let reports = 0;
  for (const node of candidateNodes(n, config, first, rand)) {
    const sol = study.nodeSolution(res, node);
    if (sol && sol.actions.length >= 2) reports++;
    const u = usableReport(res, node, res.equities);
    if (!u) continue;
    const z = pfdSizes(res, node);
    dealPreflop(u.r, config.hardShare, rand, u.hard);
    pfdPrompt(n, node, z, stackBb); seatStates(n, node, z); pfdNotes(n, node, u.r.actions);
    return { ok: true, reports };
  }
  return { ok: false, reports };
}

async function mainThread(id: string, config: PfdConfig, seeds: number) {
  const svc = svcOf();
  const n = base.tableSize;
  const times: number[] = [];
  let worstReports = 0, misses = 0;
  // warm-up (JIT)
  for (let s = 1000; s < 1010; s++) {
    const rand = rng(s);
    const stackBb = drawStack(config, rand);
    const first = drawNode(n, config, rand);
    const res = await svc.get(preflopGameFromSettings(base, stackBb), first.opener);
    mainPart(n, config, res, first, stackBb, rand);
  }
  for (let s = 1; s <= seeds; s++) {
    const rand = rng(s);
    const stackBb = drawStack(config, rand);
    const first = drawNode(n, config, rand);
    const res = await svc.get(preflopGameFromSettings(base, stackBb), first.opener);
    const t0 = performance.now();
    const r = mainPart(n, config, res, first, stackBb, rand);
    times.push(performance.now() - t0);
    worstReports = Math.max(worstReports, r.reports);
    if (!r.ok) misses++;
  }
  record({ id: `${id}.p50`, value: q(times, 0.5), unit: 'ms', better: 'lower', note: `${seeds} seeds, 9-max` });
  record({ id: `${id}.max`, value: Math.max(...times), unit: 'ms', better: 'lower', note: `worst seed; up to ${worstReports} preflopReport calls in one prepare; ${misses} draws with no usable node (would redraw = another request)` });
}

await mainThread('drill.preflop.prepare.main', defaultPfdConfig(), 200);
await mainThread('drill.preflop.prepare.main.vs5bet', { ...defaultPfdConfig(), kinds: ['vs5bet'] }, 100);

// --- structured clone of the answer
{
  const svc = svcOf();
  const g = preflopGameFromSettings(base, 60);
  const res = await svc.get(g, 0);
  const cloneMs = (x: unknown) => { for (let i = 0; i < 3; i++) structuredClone(x); const t: number[] = []; for (let i = 0; i < 9; i++) { const t0 = performance.now(); structuredClone(x); t.push(performance.now() - t0); } return q(t, 0.5); };
  record({ id: 'drill.preflop.clone.chipEV.bytes', value: serialize(res).length / 1024, unit: 'KB', better: 'lower', note: '9-max UTG 60bb grid answer, v8 serialize' });
  record({ id: 'drill.preflop.clone.chipEV.ms', value: cloneMs(res), unit: 'ms', better: 'lower', note: 'structuredClone (Node; the browser postMessage deserialize is on the main thread)' });
  if (process.env.DP_ICM !== '0') {
    const s0 = { ...base, stage: 'bubble', eventType: 'freezeout', bounty: undefined } as TournamentSettings;
    const s = { ...s0, playersLeft: defaultPlayersLeft(s0) };
    const ig = preflopIcmGame(s, 30);
    if (!('game' in ig)) throw new Error(ig.reason);
    const gi = preflopGameFromSettings(s, 30);
    const ri = await svc.getIcm(gi, 6, ig.game);
    record({ id: 'drill.preflop.clone.icm.bytes', value: serialize(ri).length / 1024, unit: 'KB', better: 'lower', note: '9-max BTN 30bb bubble ICM answer incl. icm.chipEv (a full chipEV answer)' });
    record({ id: 'drill.preflop.clone.icm.chipEvShare', value: serialize(ri.icm!.chipEv).length / 1024, unit: 'KB', better: 'lower', note: 'of which the icm.chipEv copy (unused by the drill)' });
    record({ id: 'drill.preflop.clone.icm.ms', value: cloneMs(ri), unit: 'ms', better: 'lower', note: 'structuredClone of the ICM answer' });
  }
}

// --- chipEV session: worker time per request
{
  const svc = svcOf();
  const config = defaultPfdConfig();
  const rand = rng(7);
  const t: number[] = [];
  const firstVisit: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const stackBb = drawStack(config, rand);
    const first = drawNode(base.tableSize, config, rand);
    const t0 = performance.now();
    const res = await svc.get(preflopGameFromSettings(base, stackBb), first.opener);
    const ms = performance.now() - t0;
    t.push(ms);
    const key = `${stackBb}|${first.opener}`;
    if (!seen.has(key)) { seen.add(key); firstVisit.push(ms); }
    mainPart(base.tableSize, config, res, first, stackBb, rand);
  }
  record({ id: 'drill.preflop.session.chipEV.p50', value: q(t, 0.5), unit: 'ms', better: 'lower', note: `60 hands 9-max, ${seen.size} distinct sub-games (63 possible; worker LRU 32)` });
  record({ id: 'drill.preflop.session.chipEV.max', value: Math.max(...t), unit: 'ms', better: 'lower', note: `first-visit p50 ${q(firstVisit, 0.5).toFixed(1)} ms (file JSON parse + decode + evaluate + equities)` });
}

// --- ICM session
if (process.env.DP_ICM !== '0') {
  const svc = svcOf();
  const config = { ...defaultPfdConfig(), model: 'icm' as const };
  const s0 = { ...base, stage: 'bubble', eventType: 'freezeout', bounty: undefined } as TournamentSettings;
  const s = { ...s0, playersLeft: defaultPlayersLeft(s0) };
  const rand = rng(11);
  const t: number[] = [];
  const log: string[] = [];
  for (let i = 0; i < (Number(process.env.DP_ICM_HANDS) || 12); i++) {
    const stackBb = drawStack(config, rand);
    const ig = preflopIcmGame(s, stackBb);
    if (!('game' in ig)) throw new Error(ig.reason);
    const first = drawNode(s.tableSize, config, rand);
    const t0 = performance.now();
    const res = await svc.getIcm(preflopGameFromSettings(s, stackBb), first.opener, ig.game);
    const ms = performance.now() - t0;
    t.push(ms);
    log.push(`${stackBb}bb/k${first.opener}:${ms.toFixed(0)}${res.cached ? 'c' : ''}`);
    mainPart(s.tableSize, config, res, first, stackBb, rand);
  }
  console.log('icm session', log.join(' '));
  record({ id: 'drill.preflop.icmSession.p50', value: q(t, 0.5), unit: 'ms', better: 'lower', note: `${t.length} hands, 9-max bubble freezeout, all 7 stacks` });
  record({ id: 'drill.preflop.icmSession.max', value: Math.max(...t), unit: 'ms', better: 'lower', note: log.join(' ') });
}

flush(OUT);
