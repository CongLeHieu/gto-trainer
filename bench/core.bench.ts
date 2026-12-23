// Core maths benchmarks (Node, single thread, fixed seeds).
// Run: node --expose-gc node_modules/.bin/vite-node bench/core.bench.ts   (or `npm run bench`)
// Output: bench/results/core.json (consumed by bench/check.mjs).
import { rng } from '../src/lib/cards';
import { evaluate } from '../src/lib/evaluator';
import { calcEquity, Player } from '../src/lib/equity';
import { parseRange } from '../src/lib/hands';
import { loadEquityMatrix, solvePushFold, DEFAULT_ITERATIONS, EquityMatrixData } from '../src/lib/pushfold';
import {
  generatePayouts, PAYOUT_CURVES, validateSettings, serializeSettings, deserializeSettings, withFieldSize, sitePreset,
  parsePayoutTable, withEventType, withStage, withTableSize,
} from '../src/lib/tournament';
import { icm, icmEquity, icmPartEquity, bubbleFactorMatrix, icmReport, realisticField } from '../src/lib/icm';
import { gameFromSettings, icmBudget, icmOutcomes, listScheduleMakespan, poolOrder, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import matrixData from '../src/lib/equity-matrix.json';
import { buildNashChart, CHART_GRID } from '../src/lib/nashChart';
import { studyGames, studyReport, STUDY_SOLVE } from '../src/lib/study';
import { dealHand, defaultDrillConfig, DrillConfig, DrillGrade, drillRecord, drillStageSettings, generateSpot, GRADES, pickDrillNodes, scoreDecision } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { levelSpotConfig } from '../src/lib/drillPolicy';
import { replaySpot, sessionReport } from '../src/lib/drillReport';
import { tablePlan } from '../src/lib/drillTable';
import { generateDrillSpot } from '../src/lib/drillSatellite';
import { dealRng, drawRoll } from '../src/lib/drillRng';
import { scoreModes } from '../src/lib/drillTimebank';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { cpus, loadavg } from 'node:os';
import { evaluatePreflopProfile, PreflopGame, solvePreflopOpener } from '../src/lib/preflop';
import { decodeOpener, remapOpenerResult } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopEquities, preflopReport } from '../src/lib/preflopStudy';
import { flush, record, retainedMB, timeMs } from './harness';
import { median } from './common.mjs';
import { shippedTieMatrix } from '../tests/helpers';

const OUT = new URL('./results/core.json', import.meta.url).pathname;
/** Equity + tie matrix as the app's workers use it, built once (the solver's per-matrix tables are then shared). */
const tieMatrix = shippedTieMatrix();
/** BENCH_ONLY=drill2: only the drill payoff cases (DRILL-2 Part E); BENCH_ONLY=preflop: only the preflop solver / grid cases. */
const ONLY = process.env.BENCH_ONLY;

// --- Host speed control (perf T-B F-1): a fixed integer loop that uses no project code, no budget. A drop of the CPU
// throughput floors together with a slower control is the host (shared vCPU), not the code. ~150 ms on the QA container.
if (!ONLY) {
  let sink = 0;
  const control = () => {
    let x = 1;
    const a = new Int32Array(4096);
    for (let i = 0; i < 20_000_000; i++) { x = (x * 1103515245 + 12345) | 0; a[i & 4095] ^= x; }
    sink ^= a[7];
  };
  const ms = timeMs(control, 5, 1);
  record({ id: 'host.cpu.control', value: ms, unit: 'ms', better: 'lower', note: `20M LCG steps, no project code; informational (checksum ${sink & 1})` });
}

// --- Host noise controls (B-58 perf F-8 / P3-1b perf F-6): the integer loop above measures ALU throughput only and
// read normal under multi-agent contention that slowed unchanged code by up to 2×. So record the 1-minute load average
// (vs the core count) and a second, allocation-heavy control: build a ~1 MB object graph, JSON round-trip it, and
// stream a 64 MB Float64Array (allocation + GC + memory bandwidth). No project code, no budget.
if (!ONLY) {
  const [l1] = loadavg();
  record({ id: 'host.loadavg.core', value: l1, unit: 'load', better: 'lower', note: `1-min load average at core-bench start, ${cpus().length} CPUs; informational` });
  let sink = 0;
  const control = () => {
    const nodes = [];
    for (let i = 0; i < 12_000; i++) nodes.push({ id: i, name: `n${i}`, w: [i * 0.5, i * 0.25, i & 7], tag: { k: i % 13 } });
    const back = JSON.parse(JSON.stringify(nodes)) as typeof nodes;
    const f = new Float64Array(8 * 1024 * 1024);
    for (let i = 0; i < f.length; i++) f[i] = i * 0.5;
    let s = 0;
    for (let i = 0; i < f.length; i += 7) s += f[i];
    sink ^= (back.length + (s & 1)) & 1;
  };
  const ms = timeMs(control, 5, 1);
  record({ id: 'host.alloc.control', value: ms, unit: 'ms', better: 'lower', note: `~1 MB JSON round trip + 64 MB Float64Array stream, no project code; informational (checksum ${sink})` });
}

// --- Evaluator: 7-card hands/s on 200k pre-dealt random hands (seed 1) -----------------------
if (!ONLY) {
  const rand = rng(1);
  const N = 200_000;
  const hands = new Int32Array(N * 7);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let h = 0; h < N; h++) {
    for (let k = 0; k < 7; k++) {
      const j = k + ((rand() * (52 - k)) | 0);
      const t = deck[k];
      deck[k] = deck[j];
      deck[j] = t;
      hands[h * 7 + k] = deck[k];
    }
  }
  let sink = 0;
  const ms = timeMs(() => {
    for (let h = 0; h < N; h++) sink ^= evaluate(hands.subarray(h * 7, h * 7 + 7), 7);
  }, 7, 2);
  record({ id: 'evaluator.7card', value: (N / ms) * 1000, unit: 'ops/s', better: 'higher', note: `checksum ${sink & 0xff}` });
}

// --- Equity Monte Carlo (samples/s, seed 7) ---------------------------------------------------
if (!ONLY) {
  const S = 50_000;
  const twoWay: Player[] = [{ cards: [48, 45] }, { range: parseRange('22+, A2s+, K9s+, ATo+, KJo+') }];
  let ms = timeMs(() => calcEquity(twoWay, [], [], S, 7), 9, 2);
  record({ id: 'equity.2way.hand-vs-range', value: (S / ms) * 1000, unit: 'ops/s', better: 'higher', note: `${S} samples, ${ms.toFixed(1)} ms` });

  const wide = '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K9o+';
  const sixWay: Player[] = [wide, '22+, A2s+, K9s+, ATo+', '55+, ATs+, KQs, AJo+', wide, '22+, A2s+, K9s+, ATo+', '22+, A2s+, K2s+, Q8s+, A2o+, K9o+']
    .map((t) => ({ range: parseRange(t) }));
  const S6 = 20_000;
  ms = timeMs(() => calcEquity(sixWay, [], [], S6, 7), 9, 2);
  record({ id: 'equity.6way.ranges', value: (S6 / ms) * 1000, unit: 'ops/s', better: 'higher', note: `${S6} samples, ${ms.toFixed(1)} ms` });
}

// --- Push/fold: matrix load + solve per stack -------------------------------------------------
if (!ONLY) {
  const data = matrixData as EquityMatrixData;
  record({ id: 'pushfold.matrix.load', value: timeMs(() => loadEquityMatrix(data), 5, 1), unit: 'ms', better: 'lower', note: '169x169 + blocking weights' });
  record({ id: 'pushfold.matrix.retained', value: retainedMB(() => loadEquityMatrix(data)), unit: 'MB', better: 'lower', note: 'needs --expose-gc' });
  const m = loadEquityMatrix(data);
  for (const stack of [5, 10, 20, 40]) {
    record({ id: `pushfold.solve.${stack}bb`, value: timeMs(() => solvePushFold(m, stack, DEFAULT_ITERATIONS), 3, 1), unit: 'ms', better: 'lower', note: `${DEFAULT_ITERATIONS} FP iterations` });
  }
}

// --- B-1 tournament settings: payout generation, validate, (de)serialize, paste parse --------
if (!ONLY) {
  for (const n of [10, 100, 1000, 10_000, 100_000]) {
    const places = generatePayouts(n, PAYOUT_CURVES.top20).length;
    record({ id: `payouts.generate.top20.N${n}`, value: timeMs(() => generatePayouts(n, PAYOUT_CURVES.top20), 9, 2), unit: 'ms', better: 'lower', note: `${places} places` });
  }
  for (const n of [10_000, 100_000]) {
    // Worst preset (top20 = most places) at a field size the user can type (MAX_FIELD_SIZE = 100k).
    const s = withFieldSize({ ...sitePreset('gg'), payoutPreset: 'top20' }, n);
    const json = JSON.stringify(serializeSettings(s));
    record({ id: `settings.json.size.N${n}`, value: json.length / 1024, unit: 'KB', better: 'lower', note: `${s.payouts.length} places` });
    record({ id: `settings.validate.N${n}`, value: timeMs(() => validateSettings(s), 9, 2), unit: 'ms', better: 'lower' });
    record({ id: `settings.serialize.N${n}`, value: timeMs(() => JSON.stringify(serializeSettings(s)), 9, 2), unit: 'ms', better: 'lower' });
    record({ id: `settings.deserialize.N${n}`, value: timeMs(() => deserializeSettings(json), 9, 2), unit: 'ms', better: 'lower', note: 'JSON.parse + validate (startup readLocal)' });
    // One keystroke in the custom field-size input = withFieldSize + validateSettings on the drawer render.
    record({ id: `settings.keystroke.N${n}`, value: timeMs(() => validateSettings(withFieldSize(s, n - 1)), 9, 2), unit: 'ms', better: 'lower' });
  }
  const pasted = Array.from({ length: 10_000 }, (_, i) => `${i + 1}. $${(1_000_000 / (i + 5) ** 1.2).toFixed(2)}`).join('\n');
  record({ id: 'payouts.parsePaste.10k-lines', value: timeMs(() => parsePayoutTable(pasted), 9, 2), unit: 'ms', better: 'lower', note: `${(pasted.length / 1024).toFixed(0)} KB text, per keystroke` });
}

// --- B-2 ICM: exact DP, table + field, Monte Carlo, bubble-factor matrix ----------------------
if (!ONLY) {
  const ft = generatePayouts(1000, PAYOUT_CURVES.top15); // 150 paid
  const stacks = [40, 35, 30, 25, 20, 18, 15, 12, 5];
  for (const n of [3, 6, 9]) {
    record({ id: `icm.malmuthHarville.N${n}`, value: timeMs(() => icmEquity(stacks.slice(0, n), ft), 9, 2), unit: 'ms', better: 'lower', note: 'exact subset DP' });
  }
  const p20k = generatePayouts(100_000, PAYOUT_CURVES.top20);
  record({ id: 'icm.finalTable.N9.payouts20000', value: timeMs(() => icmEquity(stacks, p20k), 9, 2), unit: 'ms', better: 'lower', note: `${p20k.length} places, slice(0, 9)` });
  record({ id: 'icm.exact.N16', value: timeMs(() => icmEquity(Array.from({ length: 16 }, (_, i) => 5 + i), ft), 5, 1), unit: 'ms', better: 'lower', note: '2^16 states' });
  const big = Array.from({ length: 1000 }, (_, i) => 1 + (i % 60));
  const mc = icm(big, ft);
  record({ id: 'icm.largeField.approx.N1000', value: timeMs(() => icm(big, ft), 5, 1), unit: 'ms', better: 'lower', note: `Monte Carlo ${mc.samples} samples, max std err ${(mc.stdErr * 100).toFixed(4)}% of pool` });
  record({ id: 'icm.tableField.N9.left1000', value: timeMs(() => icm(stacks, ft, { count: 991, stack: 25 }), 5, 1), unit: 'ms', better: 'lower', note: 'exact, 2^9 x 150 states' });
  const p10k = generatePayouts(10_000, PAYOUT_CURVES.top15);
  record({ id: 'icm.tableField.N9.left5000', value: timeMs(() => icm(stacks, p10k, { count: 4991, stack: 25 }), 5, 1), unit: 'ms', better: 'lower', note: `exact, 2^9 x ${p10k.length} states` });
  const p100k = generatePayouts(100_000, PAYOUT_CURVES.top15);
  const r100k = icm(stacks, p100k, { count: 49_991, stack: 25 });
  record({ id: 'icm.tableField.N9.left50000', value: timeMs(() => icm(stacks, p100k, { count: 49_991, stack: 25 }), 3, 1), unit: 'ms', better: 'lower', note: `${r100k.method}, ${p100k.length} paid` });
  record({ id: 'icm.bfMatrix.N9', value: timeMs(() => bubbleFactorMatrix(stacks, ft.slice(0, 9)), 9, 2), unit: 'ms', better: 'lower', note: 'final table, 73 evaluations' });
  // Worst cases the ICM tab sends to the worker (equity + matrix): 1000-field bubble (exact) and 10k-field bubble (merged matrix).
  record({ id: 'icm.report.N9.bubble151', value: timeMs(() => icmReport({ stacks, payouts: ft, others: { count: 142, stack: 25 } }), 3, 1), unit: 'ms', better: 'lower', note: '1000 entries, 150 paid' });
  record({ id: 'icm.report.N9.bubble1501', value: timeMs(() => icmReport({ stacks, payouts: p10k, others: { count: 1492, stack: 25 } }), 3, 1), unit: 'ms', better: 'lower', note: '10k entries, 1500 paid' });
  // Former UI worst case (B-2 scale review F-1): 10 seats, 256 paid, 91 exact evaluations (~0.8-1 s). Since the B-2 fix
  // the matrix has a work budget (1 + t(t-1)) x states x t <= 6e7, so it is merged keeping 8 seats explicit.
  const p256 = generatePayouts(2000, PAYOUT_CURVES.top15).slice(0, 256);
  const s10 = Array.from({ length: 10 }, (_, i) => 10 + 7 * i);
  record({ id: 'icm.report.N10.matrixBoundary256', value: timeMs(() => icmReport({ stacks: s10, payouts: p256, others: { count: 255, stack: 40 } }), 3, 1), unit: 'ms', better: 'lower', note: '10 seats, 266 left, 256 paid: matrix under the work budget' });
  // ICM tab default since B-2 fix: "phân bố thực tế" field (3 stack groups), uneven table.
  const t8 = [8, 45, 22, 14, 60, 30, 11, 26];
  const p101 = generatePayouts(1000, PAYOUT_CURVES.top10).slice(0, 101);
  record({ id: 'icm.report.N8.realistic.bubble101', value: timeMs(() => icmReport({ stacks: t8, payouts: p101, others: realisticField(93, 30) }), 3, 1), unit: 'ms', better: 'lower', note: '1000 entries top10, 101 left, 3 field groups' });
  const p1501 = p10k.slice(0, 1501);
  record({ id: 'icm.report.N8.realistic.bubble1501', value: timeMs(() => icmReport({ stacks: t8, payouts: p1501, others: realisticField(1493, 30) }), 3, 1), unit: 'ms', better: 'lower', note: '10k entries, 1501 left, 3 field groups (over budget: merged to 1 group, labelled)' });
  record({ id: 'icm.report.N9.left50000', value: timeMs(() => icmReport({ stacks, payouts: p100k, others: { count: 49_991, stack: 25 } }), 3, 1), unit: 'ms', better: 'lower', note: '100k entries, 15000 paid' });
}

// --- B-3 multiway push/fold (9-handed, BB ante, uniform 10bb): chipEV and ICM (bubble) solves -----------------
if (!ONLY) {
  const m = tieMatrix;
  const spot = (fieldSize: number, mode: 'chipEV' | 'icm', pko: boolean, stage: 'bubble' | 'itm' = 'bubble', stacks?: number[]) => {
    const s = withTableSize(withStage(withFieldSize(sitePreset(pko ? 'gg' : 'stars'), fieldSize), stage), 9);
    // Perf B-58 F-1: since B-61 uniform stacks turn PKO off and missing bounties default to the stage mean, so the PKO
    // cases give per-seat stacks (uniform 10bb) and explicit 1× bounties: the same games as measured before B-61.
    const seats = stacks ?? (pko ? new Array<number>(9).fill(10) : undefined);
    const ss = seats ? { ...s, stacks: seats, ...(pko ? { bounties: new Array<number>(9).fill(1) } : {}) } : s;
    return gameFromSettings(ss, { mode, stackSource: seats ? 'settings' : 'uniform', uniformBb: 10, pko }).game;
  };
  // QA B-3 F-2: worst case of the ICM payoffs — 9 distinct stacks (no shared evaluations), 100k field, 15-20k paid.
  const perSeat = [6, 14, 9, 22, 11, 8, 17, 12, 10];
  const cases: [string, ReturnType<typeof spot>][] = [
    ['multiway.solve.9max.chipEV', spot(1000, 'chipEV', false)],
    ['multiway.solve.9max.chipEV.pko', spot(1000, 'chipEV', true)],
    ['multiway.solve.9max.icm.bubble151', spot(1000, 'icm', false)],
    ['multiway.solve.9max.icm.pko.bubble1501', spot(10_000, 'icm', true)],
    ['multiway.solve.9max.icm.pko.perSeat.left100k', spot(100_000, 'icm', true, 'itm', perSeat)],
  ];
  for (const [id, g] of cases) {
    const r = solveMultiPushFold(m, g);
    record({
      id, value: timeMs(() => solveMultiPushFold(m, g), 3, 1), unit: 'ms', better: 'lower',
      note: `${r.iterations.reduce((a, b) => a + b, 0)} CFR+ iterations, exploitability ${r.exploitability.toFixed(4)}bb${r.converged ? '' : ' (cap)'}`,
    });
  }
}

// --- B-4 Nash chart: generation (39 chipEV solves, 1..20bb, at CHART_TARGET), sequential in one thread. Every standard
// setup is shipped since the B-4 fix; on demand (other ante amounts, same cost per table size) the browser splits the
// stacks over chartPoolSize() workers (3 on 4 cores), see app.nashChart.onDemand.*.
if (!ONLY) {
  const m = tieMatrix;
  const cases: [string, Parameters<typeof buildNashChart>[1]][] = [
    ['nashChart.build.6max.none', { n: 6, ante: { type: 'none', amount: 0 } }],
    ['nashChart.build.7max.bb', { n: 7, ante: { type: 'bb', amount: 1 } }],
    ['nashChart.build.9max.bb', { n: 9, ante: { type: 'bb', amount: 1 } }],
  ];
  for (const [id, setup] of cases) {
    // One run each (a chart is 39 solves, ~17-50 s): the median of a single sample, no warm-up beyond the matrix tables.
    record({ id, value: timeMs(() => buildNashChart(m, setup), 1, 0), unit: 'ms', better: 'lower', note: `${CHART_GRID.length} grid stacks` });
  }
}

// --- B-5 Study view: the worker's 'study' request without its cache — solve every game of the spot with action EVs, then
// the node report (equity vs ranges, bubble factors). chipEV ↔ ICM comparison = two solves. 9-max bubble, 1000 entries.
if (!ONLY) {
  const m = tieMatrix;
  // B-61: PKO needs per-seat stacks (uniform turns it off), so the same 9 × 10bb table is given as per-seat stacks.
  // Explicit 1× bounties (perf B-58 F-1): missing bounties now default to the stage mean, not the game measured before.
  const s = { ...withTableSize(withStage(withFieldSize(sitePreset('gg'), 1000), 'bubble'), 9), stacks: new Array<number>(9).fill(10), bounties: new Array<number>(9).fill(1) };
  const choice = { mode: 'icm' as const, stackSource: 'settings' as const, uniformBb: 10, pko: true, action: 'call' as const, heroFromBb: 0, openerFromBb: 2 };
  const cases: [string, Parameters<typeof studyGames>[2]][] = [['study.solve.9max.icm.pko.bubble', 'none'], ['study.compare.9max.chipEV-icm.pko.bubble', 'icm']];
  for (const [id, compare] of cases) {
    const sp = studyGames(s, choice, compare);
    const run = () => sp.games.map((g) => studyReport(m, g.game, solveMultiPushFold(m, g.game, STUDY_SOLVE), sp.node));
    record({ id, value: timeMs(run, 3, 1), unit: 'ms', better: 'lower', note: `${sp.games.length} solve(s) + node report, BB vs BTN` });
  }
  const g = studyGames(s, choice, 'none');
  const res = solveMultiPushFold(m, g.games[0].game, STUDY_SOLVE);
  record({ id: 'study.report.9max.icm.cached', value: timeMs(() => studyReport(m, g.games[0].game, res, g.node), 5, 1), unit: 'ms', better: 'lower', note: 'node report from a cached solve (switching hero / node)' });
  // B-5 perf review: worst node for the report = UTG open (8 confrontation bubble factors; since the B-5 fix read from one
  // bubbleFactorMatrix cached per solve, F-1).
  const utg = { action: 'open' as const, hero: 0, opener: 0 };
  record({ id: 'study.report.9max.icm.cached.utgOpen', value: timeMs(() => studyReport(m, g.games[0].game, res, utg), 5, 1), unit: 'ms', better: 'lower', note: 'node report from a cached solve, UTG open: 8 bubble factors' });
}

// --- B-6 tournament drill: spot generation (settings + config → game + candidate nodes) and a full spot as the worker's
// 'drill' request does it uncached (solve with action EVs at STUDY_SOLVE + first drillable node report + deal). Fixed seeds.
{
  const m = tieMatrix;
  const base = withFieldSize(sitePreset('gg'), 1000);
  const cfg = (patch: Partial<DrillConfig>): DrillConfig => ({ ...defaultDrillConfig(base), ...patch });
  const bubble9 = cfg({ stage: 'bubble', tableSize: 9, pko: true, stacks: 'random', minBb: 5, maxBb: 15 });
  record({ id: 'drill.generate.9max.icm.pko.bubble', value: timeMs(() => generateSpot(base, bubble9, rng(3)), 9, 2), unit: 'ms', better: 'lower', note: 'gameFromSettings + ICM field model + candidates' });
  // B-58: the U-1 "Bàn của tôi" plan (FT 8-max PKO, hero BB) and B-60: a satellite bubble scenario spot (retries included).
  const u1 = { ...withStage(sitePreset('gg'), 'finalTable'), stacks: [45, 12, 28, 8, 60, 19, 33, 15], bounties: [3, 1, 2, 1, 5, 1.5, 2, 1], heroSeat: 4, buttonSeat: 2 };
  const u1cfg = defaultDrillConfig(u1);
  record({ id: 'drill.table.plan', value: timeMs(() => tablePlan(u1, u1cfg), 9, 2), unit: 'ms', better: 'lower', note: 'U-1 plan: game + node rule + skipped seats' });
  const satBase = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
  const satCfg: DrillConfig = { ...defaultDrillConfig(satBase), stage: 'bubble', model: 'icm' };
  let satSeed = 1;
  record({ id: 'drill.satellite.generate', value: timeMs(() => generateDrillSpot(satBase, satCfg, rng(satSeed++)), 9, 2), unit: 'ms', better: 'lower', note: 'satellite scenario spot (100 runners, 10 seats, bubble), retries included' });
  const cases: [string, DrillConfig][] = [
    ['drill.spot.8max.chipEV.early', cfg({ stage: 'early', tableSize: 8, pko: false })],
    ['drill.spot.9max.icm.pko.bubble', bubble9],
  ];
  for (const [id, c] of cases) {
    const run = () => {
      const sp = generateSpot(base, c, rng(3));
      const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
      const [r] = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n));
      return r && dealHand(r, c.hardShare, rng(1));
    };
    record({ id, value: timeMs(run, 3, 1), unit: 'ms', better: 'lower', note: 'generate + solve (STUDY_SOLVE) + node report + deal, uncached' });
  }
  // T-B (T-5): an RNG-mode hand on the main thread = dealRng (mixed classes of the node + the level's dealing) + roll at
  // show time, then rngScore at the answer. 9-max ICM bubble report (hero chip value scaling). Mean of 200 hands.
  {
    const sp = generateSpot(base, bubble9, rng(3));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const [r] = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n));
    const rand = rng(5);
    const hand = () => {
      const d = dealRng(r, () => dealHand(r, 0.9, rand), rand);
      return scoreModes(r, d.cls, 'fold', drawRoll(rand));
    };
    record({ id: 'drill.rng.hand', value: timeMs(() => { for (let i = 0; i < 200; i++) hand(); }, 5, 1) / 200, unit: 'ms', better: 'lower', note: 'dealRng + roll + scoreModes (scoreDecision + rngInfo) per hand (9-max ICM bubble node)' });
  }
  // B-6 perf review: one seed hides the tail (random per-seat stacks → up to the solver's ICM work budget). p90 over 8
  // seeds of the heaviest preset config = what a user waits for on a slow spot (first spot, or next spot if answered fast).
  const ts: number[] = [];
  for (let s = 100; s < 108; s++) {
    const t0 = performance.now();
    const sp = generateSpot(base, bubble9, rng(s));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n));
    ts.push(performance.now() - t0);
  }
  ts.sort((a, b) => a - b);
  record({ id: 'drill.spot.9max.icm.pko.bubble.p90', value: ts[Math.floor(0.9 * ts.length)], unit: 'ms', better: 'lower', note: `slowest of 8 seeds ≈ p90 (min ${ts[0].toFixed(0)}, median ${ts[4].toFixed(0)} ms)` });
  // DRILL-1 B-22: the ICM payoff table of the same 8 seeds (full solves: every opener) as the worker's pool computes it
  // with 2 helpers: 3 threads pulling the lists in poolOrder from one queue. Each list is timed serially; the makespan
  // of that list schedule over 3 workers is the payoff phase with the pool (messaging not included), worst seed.
  let worstPart = 0, worstWhole = 0;
  for (let s = 100; s < 108; s++) {
    const g = generateSpot(base, bubble9, rng(s)).game;
    const req = { payouts: g.payouts!, field: g.field, budget: icmBudget(g) };
    const times = poolOrder(g, icmOutcomes(g)).map((f) => {
      const t0 = performance.now();
      icmPartEquity({ ...req, lists: [f] });
      return performance.now() - t0;
    });
    worstWhole = Math.max(worstWhole, times.reduce((a, b) => a + b, 0));
    worstPart = Math.max(worstPart, listScheduleMakespan(times, 3));
  }
  // DRILL-2 F-2: renamed from drill.payoffs.split3.max (a model of the pull schedule, not a measurement of threads).
  record({ id: 'drill.payoffs.pull3.model.max', value: worstPart, unit: 'ms', better: 'lower', note: `pool schedule over 3 threads (makespan model of serial list times), worst of the 8 p90 seeds (serial worst ${worstWhole.toFixed(0)} ms)` });
  // DRILL-1 B-59: a Cấp 1 realistic-table spot (mid, BTN / SB 10–15bb, field stacks): levelSpotConfig + fieldSpot.
  let fieldSeed = 1;
  const gg = sitePreset('gg');
  record({
    id: 'drill.generate.field.mid', unit: 'ms', better: 'lower', note: 'levelSpotConfig (Cấp 1) + fieldSpot: field draw, game + ICM field model, candidates',
    value: timeMs(() => {
      const rand = rng(fieldSeed++);
      const c = levelSpotConfig(defaultDrillConfig(gg), 1, gg, rand);
      return fieldSpot(gg, c, drillStageSettings(gg, c), rand);
    }, 9, 2),
  });
}

// --- T-4 session report: sessionReport over 1,000 decisions (a long session / the DB load cap): totals, 5 breakdowns,
// worst 10 (sort + dedupe). Records from 40 generated spots (mixed stages, open / call, PKO), grades cycling. Fixed seeds.
if (!ONLY) {
  const base = withFieldSize(sitePreset('gg'), 1000);
  const stages = ['early', 'bubble', 'itm', 'finalTable'] as const;
  const spots = Array.from({ length: 40 }, (_, i) => generateSpot(base, { ...defaultDrillConfig(base), stage: stages[i % 4], pko: i % 2 === 0 }, rng(i + 1)));
  const rand = rng(9);
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  const records = Array.from({ length: 1000 }, (_, i) => {
    const sp = spots[i % spots.length];
    const grade: DrillGrade = GRADES[i % GRADES.length];
    const loss = grade === 'best' ? 0 : rand() * 3;
    const score = { action: 'fold' as const, best: 'play' as const, evPlay: 0, evFold: 0, freqChosen: 0, lossBb: loss, stakeBb: loss + rand(), lossShare: sp.game.mode === 'icm' ? loss / 1000 : null, grade };
    // T-B: levels 1–4, RNG / timebank keys on the level 3–4 records, decision time on every record.
    const level = ((i % 4) + 1) as 1 | 2 | 3 | 4;
    const modes = level >= 3 ? { rng: { roll: i % 100, t: 42, mixed: i % 5 === 0, followed: i % 2 === 0 }, ...(level === 4 ? { tb: 8, timeout: i % 7 === 0 } : {}) } : {};
    return drillRecord(sp, sp.candidates[i % sp.candidates.length], i % 169, score, 's', new Date(t0 + i * 20000), { hard: i % 3 === 0, level, ms: 1000 + (i % 50) * 100, ...modes });
  });
  record({ id: 'drill.report.1000', value: timeMs(() => sessionReport(records), 9, 2), unit: 'ms', better: 'lower', note: 'sessionReport: totals, 5 breakdowns, worst 10 of 1,000 records' });
  // T-A perf review: the report's second memo (replaySpot of the worst 10), recomputed with sessionReport on every answer
  // while the current-session report is open. The replay SOLVE per item is drill.spot.* (one uncached solve each).
  const worst = sessionReport(records).worst;
  record({ id: 'drill.replay.rebuild10', value: timeMs(() => worst.map((r) => replaySpot(base, r)), 9, 2), unit: 'ms', better: 'lower', note: `replaySpot of the ${worst.length} worst records (settings + game rebuild)` });
}

// --- B-42 preflop solver (docs/PREFLOP.md §3.3): one opener sub-game as the worker solves it on demand (CFR+, target
// 0.002 bb, cap 2,000), BB ante 1bb, open 2bb, chipEV; the Study node report on the main thread (with the equities the
// worker sends); the peak heap + typed-array growth during the biggest solve (9-max 60bb UTG).
if (!ONLY || ONLY === 'preflop') {
  const m = tieMatrix;
  const g = (n: number, stackBb: number, ante: PreflopGame['ante'] = { type: 'bb', amount: 1 }): PreflopGame => ({ n, stackBb, ante, openBb: 2 });
  const cases: [string, PreflopGame, number][] = [
    ['preflop.solve.8max.25bb.utg', g(8, 25), 0],
    ['preflop.solve.9max.60bb.utg', g(9, 60), 0],
    ['preflop.solve.8max.25bb.btn', g(8, 25), 5],
    ['preflop.solve.hu.40bb', g(2, 40), 0],
    // Perf P3-1a F-1 / F-2: the slowest sub-games of the 567-solve sweep (every table, 15–60bb, 3 ante types, every opener).
    ['preflop.solve.9max.40bb.utg', g(9, 40), 0],
    ['preflop.solve.hu.50bb', g(2, 50), 0],
    // Reviewer P3-1a R-4: the worst iteration count found (1,800 iterations / 6.5 s with simultaneous updates).
    ['preflop.solve.9max.19bb.classic.utg', g(9, 19, { type: 'classic', amount: 0.5 }), 0],
  ];
  for (const [id, game, k] of cases) {
    const r = solvePreflopOpener(m, game, k);
    record({ id, value: timeMs(() => solvePreflopOpener(m, game, k), 3, 1), unit: 'ms', better: 'lower', note: `${r.iterations} iterations, exploitability ${r.exploitability.toFixed(4)} bb` });
  }
  const res = solvePreflopOpener(m, g(8, 25), 0);
  const eqs = preflopEquities(m, res);
  const node = { kind: 'vsRaise' as const, hero: 7, opener: 0 }; // BB vs UTG: the widest facing node
  record({ id: 'preflop.report.node', value: timeMs(() => preflopReport(res, node, eqs), 9, 2), unit: 'ms', better: 'lower', note: 'main thread: node report from a solved sub-game (BB vs UTG open, 8-max 25bb)' });
  record({ id: 'preflop.equities.8max.utg', value: timeMs(() => preflopEquities(m, res), 5, 1), unit: 'ms', better: 'lower', note: 'worker, once per solve: equity vs the opener range for every facing node; informational' });
  const gc = (globalThis as { gc?: () => void }).gc;
  const mem = () => { const u = process.memoryUsage(); return u.heapUsed + u.arrayBuffers; };
  gc?.();
  const base = mem();
  let peak = base;
  solvePreflopOpener(m, g(9, 60), 0, { onProgress: () => { peak = Math.max(peak, mem()); } });
  peak = Math.max(peak, mem());
  record({ id: 'preflop.solve.peakMemory', value: (peak - base) / 2 ** 20, unit: 'MB', better: 'lower', note: 'heap + array buffers growth during the 9-max 60bb UTG solve (sampled every 10 iterations)' });
  // Perf P3-1a F-3: the growth above includes short-lived garbage (GC timing: 8–19.5 MB run to run); the live set after a
  // full GC every 50 iterations is what PREFLOP.md §3.3 "≤ 16 MB (typed arrays)" means. Perf B-44a F-5: measured in a
  // fresh child process (bench/preflop-live.ts): in this process it read 0.000 MB in every run.
  const child = spawnSync(process.execPath, ['--expose-gc', new URL('../node_modules/vite-node/vite-node.mjs', import.meta.url).pathname, new URL('./preflop-live.ts', import.meta.url).pathname], { encoding: 'utf8' });
  const live = /LIVE_MB ([\d.]+)/.exec(child.stdout ?? '');
  if (live) record({ id: 'preflop.solve.liveMemory', value: Number(live[1]), unit: 'MB', better: 'lower', note: 'live heap + array buffers after a full GC every 50 iterations, 9-max 60bb UTG (fresh process: bench/preflop-live.ts)' });
  else console.error(`preflop.solve.liveMemory: child failed: ${child.stderr}`);
}

// --- B-43 shipped grid (docs/PREFLOP.md §8.4 / §8.7): one opener served from a committed file as the worker does it
// after the fetch — decodeOpener + evaluatePreflopProfile (EVs, best-response fill of unstored rows, second pass,
// exploitability) + remap + preflopEquities. Worst case: ring b = 8 (9-max UTG, 8 responders) at 40bb.
if (!ONLY || ONLY === 'preflop') {
  const m = tieMatrix;
  const f = JSON.parse(readFileSync(new URL(`../public/preflop/${PREFLOP_GRID_ID}/pf-bb1-ring-o2-s40.json`, import.meta.url), 'utf8'));
  const load = () => {
    const d = decodeOpener(f, 0);
    const res = remapOpenerResult(evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, { iterations: d.iterations, target: d.target }), 9);
    return preflopEquities(m, res);
  };
  record({ id: 'preflop.grid.decode.ring.b8', value: timeMs(load, 9, 2), unit: 'ms', better: 'lower', note: 'worker: decode + evaluate (2 passes, BR fill) + remap + equities of 9-max UTG 40bb from its shipped file' });
  // Perf B-44a F-2: with the 4-bet to size (B-44a), 60bb is the worst stack (at 40bb most 4-bets exceed 40% of the
  // stack, so those branches do not exist); same work as above on the 9-max UTG 60bb file.
  const f60 = JSON.parse(readFileSync(new URL(`../public/preflop/${PREFLOP_GRID_ID}/pf-bb1-ring-o2-s60.json`, import.meta.url), 'utf8'));
  const load60 = () => {
    const d = decodeOpener(f60, 0);
    const res = remapOpenerResult(evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, { iterations: d.iterations, target: d.target }), 9);
    return preflopEquities(m, res);
  };
  record({ id: 'preflop.grid.decode.ring.b8.s60', value: timeMs(load60, 9, 2), unit: 'ms', better: 'lower', note: 'worker: decode + evaluate (2 passes, BR fill) + remap + equities of 9-max UTG 60bb from its shipped file' });
}

// --- B-44b preflop ICM request (docs/PREFLOP.md §9.5; perf B-44b): preflopService.getIcm end to end as the worker
// answers it on a cold service (grid files read from public/, decoded; later openers' chipEV profiles; ICM payoff
// table; fold-value chain; ICM CFR+ solve). The cost is the distinct ICM evaluations (~30 per table at 9-max, 25-100 ms
// each with 150 paid places and the merged field) plus the solve. Freezeout settings (PKO is off for uniform stacks).
// preflop.icm.*.nextOpener = the next opener at the same table on the same service (ICM table cached: solve only).
// BENCH_ONLY=preflopIcm runs only these.
if (!ONLY || ONLY === 'preflop' || ONLY === 'preflopIcm') {
  const { preflopService } = await import('../src/lib/preflopService');
  const { preflopIcmGame } = await import('../src/lib/preflopIcm');
  const { defaultSettings, defaultPlayersLeft } = await import('../src/lib/tournament');
  const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const svcOf = () => preflopService({ m: tieMatrix, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined });
  const gcNow = (globalThis as { gc?: () => void }).gc ?? (() => undefined);
  const memNow = () => { const u = process.memoryUsage(); return (u.heapUsed + u.arrayBuffers) / 2 ** 20; };
  const cases: [string, number, string, number, number, boolean][] = [
    // [id, table, stage, stack, opener, also time the next opener]
    ['preflop.icm.9max.nearBubble.60bb.utg', 9, 'nearBubble', 60, 0, true], // worst found (perf B-44b sweep)
    ['preflop.icm.9max.bubble.30bb.utg', 9, 'bubble', 30, 0, false],
    ['preflop.icm.9max.bubble.30bb.btn', 9, 'bubble', 30, 6, false],
    ['preflop.icm.9max.finalTable.30bb.utg', 9, 'finalTable', 30, 0, false],
  ];
  for (const [id, n, stage, stack, k, next] of cases) {
    const s0 = { ...defaultSettings(), tableSize: n, stage, eventType: 'freezeout', bounty: undefined } as ReturnType<typeof defaultSettings>;
    const s = { ...s0, playersLeft: defaultPlayersLeft(s0) };
    const r = preflopIcmGame(s, stack);
    if (!('game' in r)) throw new Error(`${id}: ${r.reason}`);
    const g: PreflopGame = { n, stackBb: stack, ante: s.ante, openBb: s.open.openBb };
    // One cold run per case (each is seconds); best of 2 for the headline worst case.
    const runs = next ? 2 : 1;
    let best = Infinity, peak = 0, res: Awaited<ReturnType<ReturnType<typeof svcOf>['getIcm']>> | null = null, svc = svcOf();
    for (let i = 0; i < runs; i++) {
      svc = svcOf();
      gcNow();
      const m0 = memNow();
      let p = m0;
      const t0 = performance.now();
      res = await svc.getIcm(g, k, r.game, () => { p = Math.max(p, memNow()); });
      best = Math.min(best, performance.now() - t0);
      peak = Math.max(peak, p - m0);
    }
    record({ id, value: best, unit: 'ms', better: 'lower', note: `getIcm cold: ${s.playersLeft} left, ${r.game.payouts!.length} paid, ${res!.iterations} ICM iterations${res!.icm!.approx ? ', merged' : ''}` });
    if (next) {
      const t1 = performance.now();
      await svc.getIcm(g, k + 1, r.game);
      record({ id: `${id}.nextOpener`, value: performance.now() - t1, unit: 'ms', better: 'lower', note: 'opener k + 1 on the same service: ICM evaluations cached, solve only' });
      record({ id: `${id}.peakMemory`, value: peak, unit: 'MB', better: 'lower', note: 'heap + array buffers growth during the cold request (sampled every 10 iterations; GC-dependent, informational)' });
    }
  }
}

// DRILL-2 F-2: the pull schedule on REAL threads (node worker_threads, like qa/scripts/drill1-perf-pool.mts): the same 8
// seeds, the payoff table built by this thread's own loop plus 2 helper threads (a 4-core device: icmPoolSize 2), each
// helper with 2 lists in flight, the ICM base sent once per helper (F-6). Wall time incl. messaging, worst seed. Plus the
// payoff table of a typical drill sub-game (informational): 8-max bubble, 1,000 runners, field stacks, BTN-designated
// (sub-game from the BTN, fromSeat n − 3), serial.
{
  const { buildSync } = await import('esbuild');
  const { Worker } = await import('node:worker_threads');
  const out = new URL('./results/icm-thread.mjs', import.meta.url).pathname;
  buildSync({
    stdin: {
      contents: `import { parentPort } from 'node:worker_threads'; import { icmPartEquity } from './src/lib/icm.ts';
let base; parentPort.on('message', (m) => { if (m.base) base = m.base; parentPort.postMessage({ id: m.id, r: icmPartEquity({ ...base, lists: m.lists }) }); });`,
      resolveDir: new URL('..', import.meta.url).pathname, loader: 'ts',
    },
    bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error',
  });
  const helper = () => {
    const w = new Worker(out);
    let id = 0;
    const pend = new Map<number, (v: unknown) => void>();
    w.on('message', (msg: { id: number; r: unknown }) => { pend.get(msg.id)!(msg.r); pend.delete(msg.id); });
    return { w, call: (m: object) => new Promise((res) => { pend.set(id, res); w.postMessage({ ...m, id: id++ }); }) };
  };
  const hs = [helper(), helper()];
  const base1k = withFieldSize(sitePreset('gg'), 1000);
  const bubble9 = { ...defaultDrillConfig(base1k), stage: 'bubble' as const, model: 'icm' as const, tableSize: 9, pko: true, stacks: 'random' as const, minBb: 5, maxBb: 15, nodes: ['open', 'call'] as ('open' | 'call')[] };
  let worst = 0;
  const all: number[] = [];
  for (let s = 100; s < 108; s++) {
    const g = generateSpot(base1k, bubble9, rng(s)).game;
    const lists = poolOrder(g, icmOutcomes(g));
    const base = { payouts: g.payouts!, field: g.field, budget: icmBudget(g) };
    const t0 = performance.now();
    let next = 0;
    const sent = new Set<number>();
    const helperLoop = async (h: (typeof hs)[number], k: number) => {
      while (next < lists.length) {
        const first = !sent.has(k);
        sent.add(k);
        await h.call({ lists: [lists[next++]], ...(first ? { base } : {}) });
      }
    };
    const own = async () => {
      while (next < lists.length) {
        await new Promise((r) => setImmediate(r));
        if (next >= lists.length) break;
        icmPartEquity({ ...base, lists: [lists[next++]] });
      }
    };
    await Promise.all([...hs.flatMap((h, k) => [helperLoop(h, k), helperLoop(h, k)]), own()]);
    const dt = performance.now() - t0;
    all.push(dt);
    worst = Math.max(worst, dt);
  }
  hs.forEach((h) => h.w.terminate());
  record({ id: 'drill.payoffs.pull3.threads.max', value: worst, unit: 'ms', better: 'lower', note: `real pull schedule, own loop + 2 worker_threads, worst of the 8 p90 seeds (all: ${all.map((x) => x.toFixed(0)).join(' / ')} ms)` });

  const gg8 = sitePreset('gg');
  const c8: DrillConfig = { ...defaultDrillConfig(gg8), stage: 'bubble', model: 'icm', minBb: 5, maxBb: 20 };
  const sub: number[] = [];
  for (let s = 1; s <= 5; s++) {
    const g = fieldSpot(gg8, c8, drillStageSettings(gg8, c8), rng(s)).game;
    const lists = icmOutcomes(g, g.stacks.length - 3);
    const base = { payouts: g.payouts!, field: g.field, budget: icmBudget(g) };
    const t0 = performance.now();
    icmPartEquity({ ...base, lists });
    sub.push(performance.now() - t0);
  }
  record({ id: 'drill.payoffs.subgame.typical', value: median(sub), unit: 'ms', better: 'lower', note: `payoff table of a BTN sub-game (fromSeat n − 3), 8-max bubble, 1,000 runners, field stacks, serial; median of 5 seeds (${sub.map((x) => x.toFixed(0)).join(' / ')} ms); informational` });
}

flush(OUT);
