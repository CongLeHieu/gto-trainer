// Run engine of the tournament drill (perf T-B F-3): lazy chunk with the RNG / speed modes (DrillModes.tsx,
// lib/drillRng.ts, lib/drillTimebank.ts). DrillTab keeps the page shell, the config / level / session / history panels
// and the stores; it prefetches this chunk when the Drill view mounts and every start awaits it, so a hand is never shown
// without it (no "modes not loaded yet" fallbacks).
//
// A run: spots are generated and solved in the worker on the Study path, scored by EV loss. ICM spots deal several hands
// (different nodes) from one solve; while the user answers, up to 2 jobs keep a buffer of 3 hands (6 for ICM and
// satellite runs) queued or in flight (DRILL-1 B-22 / B-83, needsPrefetch, bufferHands); the worker solves them in
// order, and a satellite run on 4+ cores solves the second job on a second worker (perf DRILL-1 F-1, dualSolver).
// Every request of a run shares one AbortController, so Huỷ and Chia lại / Áp dụng stop the solve and the pre-solve in the worker (QA B-6 R-2 / F-2).
// The abort is a cooperative cancel (DRILL-2 B-25): the worker and its caches (solved positions, Study solves) are kept.
// Leaving the view aborts nothing: the running requests finish and their result is in the module store on return.
// The level picks the node types of the next spot generated and the hand of the next hand shown (dealing happens when a
// hand is shown, not when its spot is solved). A "Drill lại" run (T-4) solves the rebuilt spots one game at a time (items
// of one game in one request, perf T-A F-3; one game ahead while answering), then the normal drill continues. Huỷ or a
// failed solve keeps the unfinished items, and "Thử lại" resumes them (QA T-A R-2). The answer feedback and range grid
// are the lazy DrillFeedback chunk, loaded when the first spot is shown.
// RNG and speed modes (T-B): Cấp 3–4 set them, Tự chọn has its own toggles. A hand's modes and RNG roll are fixed when it
// is shown. A replay never runs the timebank and always deals the replayed class (RNG: only a new roll, QA T-B T-1).
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import { visibleBottom } from './places';
import { Card } from './Card';
import './drillTable.css';
import { fmtBb } from './display';
import { fmtInt } from '../lib/format';
import { LazySlot } from './ErrorBoundary';
import { logDecision, logSkipped } from './decisionLog';
import { lazyRetry, memoImport } from './lazyRetry';
import { TimerBar } from './decisionClock';
import { clock, clockPause, clockShow, clockStop, modesAt, ModesRow } from './DrillModes';
import { appendLocal, historyStore, levelStore, progressStore, removeLocal, setLevelState, store } from './DrillTab';
import { mayTakeFocus } from './keys';
import type { Active, Answer, Prepared, Solved, State } from './DrillTab';
import { compute, ComputeOptions, ComputeRequest, computeSecond, pageCores } from '../lib/compute';
import { priceText } from '../lib/pots';
import { onRestored, saveDrillDecision, SessionExpiredError } from '../lib/db';
import {
  DrillAction, drillBountyBb, DrillConfig, drillMode, drillRecord, DrillRecord, DrillSetupError, DrillSpot, drillStageSettings, generateSpot, handsPerSolve,
  isGood, mergeHistoryRows, modeLabel, playWord, pushFoldNote, pushFoldPrice, sameNode, sbFirstIn, satelliteScenario, spotStageLabel, spotTableLabel, kindOf,
  followSettings,
} from '../lib/drill';
import { withSpotUnits } from '../lib/drillUnits';
import { dealAt } from '../lib/drillPremium';
import { dealFiltered, drawAtPos, drawInBand, nodesAtPos } from '../lib/drillFilter';
import { adaptStep, CLEAR_VARIETY, DrillLevel, DrillModes, level1Dealable, levelConfigErrors } from '../lib/drillLevel';
import { balancedNodes, levelSpotConfig, NodeCounts, policyAllows } from '../lib/drillPolicy';
import type { ReplayItem } from '../lib/drillReport';
import { dealRng, drawRoll, RNG_RULE } from '../lib/drillRng';
import { scoreModes } from '../lib/drillTimebank';
import { dealWeighted } from '../lib/trainer';
import { effectiveStack, isDegenerate } from '../lib/study';
import { anteLabel, paidCount, STAGE_LABELS, TournamentSettings } from '../lib/tournament';
import { workerErrorMessage } from '../lib/workerError';
import type { DrillSolution } from '../lib/worker';

export { clockPause, ModesRow };

const Feedback = lazyRetry(() => import('./DrillFeedback').then((m) => ({ default: m.Feedback })));

const satChunk = memoImport(() => import('../lib/drillSatellite'));
// Realistic field tables (B-59, lib/drillField): the default stacks of the levels and of Tự chọn.
const fieldChunk = memoImport(() => import('../lib/drillField'));
// "Bàn của tôi" spots (lib/drillTableSpot + lib/drillTable): loaded only by a table-mode run (perf B-58 F-3).
const tableSpotChunk = memoImport(() => import('../lib/drillTableSpot'));

/**
 * The level the run `a` is dealt at: null (Tự chọn) for "Bàn của tôi" and custom drills (T-9), else the user's level. Only
 * custom drills need it here: every table-mode rule below already tests the config's source.
 */
const runLevel = (a: Active | null): DrillLevel | null => (a?.drill ? null : levelStore.get().state.level);

/** Spots generated before giving up when no candidate node has a real decision. */
const ATTEMPTS = 4;
/** The same for a leak drill (T-8): about half of the satellite bubble's opens are any-two shoves, and the player cannot change its config. */
const BAND_ATTEMPTS = 12;
const CANCELLED = 'Đã huỷ. Bấm Thử lại để giải tình huống khác.';
const NO_SPOT = 'Không tìm được tình huống có quyết định thật (mọi node đều hiếm hoặc bắt buộc call). Thử đổi stack hoặc loại tình huống.';
const NO_TABLE_SPOT = 'Mọi tình huống của bàn này đều là hiếm / bắt buộc call / không có quyết định (ví dụ shove mọi bài). Thử bật Xoay button hoặc đổi loại tình huống.';
const NO_CUSTOM_SPOT = 'Bài này không có quyết định để luyện: theo lời giải, tình huống gần như không xảy ra (người shove hoặc một người trước bạn luôn vào tiền trước đó), hoặc tiền đã vào pot bắt buộc bạn call mọi bài. Sửa stack hoặc vị trí của bài.';
const NO_ROTATE_SPOT = 'Mấy vị trí button vừa rồi không có tình huống có quyết định thật (hiếm / bắt buộc call / shove mọi bài). Bấm Thử lại để xoay tiếp, hoặc đổi loại tình huống.';
/** Rotating table: button positions solved before giving up when no node has a real decision (perf B-58 F-6). */
const TABLE_ATTEMPTS = 3;

/** Generation of the running drill: results of an older one (config / restart / cancel) are dropped. */
let gen = 0;
/** Aborts every request of the current generation: its spot being solved and the pre-solved next one. */
let ctl: AbortController | null = null;
/**
 * A produce() in flight (hand buffer, DRILL-1 B-22 / B-83): `hands` = the hands it is expected to give (expectedHands
 * until its spot is drawn, then handsPerSolve(mode); a replay group: its size); `lane` 1: solved on the second worker
 * (dualSolver).
 */
interface Job { hands: number; lane: 0 | 1 }
/** Jobs in flight, oldest first (at most MAX_JOBS): the next spots, solved while the user answers. */
let jobs: Job[] = [];
/** Solved hands ready to show, in order (more hands of a solved spot, ICM perf B-6 F-1, and the finished jobs). */
let queue: Solved[] = [];
/** The user is waiting for a hand (start, or Tiếp with an empty queue): the next finished job shows its first hand. */
let waiting = false;
/**
 * Hands given by the run's finished spot solves and their number: the buffer counts a job in flight at the run's mean
 * (perf DRILL-1: field tables keep only the hands in the hero range, QA T-1, so a 3-hand ICM solve often gives 1–2).
 */
let yieldSum = 0, yieldN = 0;
/** Open / call hands given by the run's random spots drawn with both node types on (B-87, balancedNodes). */
let given: NodeCounts = { open: 0, call: 0 };
/** The hands a job is expected to give: `max`, or the run's mean hands per solve when lower (at least 1). */
const expected = (max: number): number => (yieldN ? Math.min(max, Math.max(1, yieldSum / yieldN)) : max);
/** Background jobs failed since the last one that gave hands (QA DRILL-1 R-4: one transient failure is retried). */
let bgFails = 0;
/** A background job failed (twice in a row, or a setup error) while hands were still queued: reported when the queue runs dry (Tiếp). */
let failed: Error | null = null;
/** Hands the buffer keeps ready or in flight, and the most jobs in flight at once. */
export const BUFFER_HANDS = 3;
/**
 * The buffer of an ICM run or a satellite event (perf DRILL-1 F-1): satellite solves are CFR-bound (median ~3 s, 1–3
 * hands each), field tables keep only the hands in the hero range (QA T-1: often 1–2 per solve) and ICM solves vary
 * from 0.5 to several seconds, so at a 1 s cadence a 3-hand buffer let the worker idle while the user answered and then
 * fell behind; 6 keeps a second job queued whenever fewer than 3 hands are ready.
 */
export const DEEP_BUFFER_HANDS = 6;
const MAX_JOBS = 2;

/**
 * Two solving workers for the run (perf DRILL-1 F-1): a satellite event on 4+ cores. The other
 * cores are idle and the CFR solves (median ~3 s, 1–3 hands) on one thread give ~0.6 hands/s,
 * under the ~0.75 a 1 s answer cadence uses; the second job in flight then runs on the second worker. Exported for tests.
 */
export const dualSolver = (s: Pick<TournamentSettings, 'eventType'>, cores: number | undefined): boolean => s.eventType === 'satellite' && (cores ?? 0) >= 4;

/** A job's request on its lane's worker. */
const solve = <T,>(job: Job, req: ComputeRequest, opts: ComputeOptions): Promise<T> => (job.lane ? computeSecond<T>(req, opts) : compute<T>(req, opts));

/**
 * The hand buffer of a run: DEEP_BUFFER_HANDS in a satellite event or an ICM run (a level, or Tự chọn with ICM; not "Bàn
 * của tôi", whose positions repeat from the cache), else BUFFER_HANDS (chipEV: fast 1-hand solves). Pure, exported for
 * tests.
 */
export const bufferHands = (s: Pick<TournamentSettings, 'eventType'>, c: DrillConfig, level: DrillLevel | null): number =>
  s.eventType === 'satellite' || (c.source !== 'table' && expectedHands(c, level) > 1) ? DEEP_BUFFER_HANDS : BUFFER_HANDS;

/**
 * Whether to start another job: fewer than MAX_JOBS in flight and the queued hands plus the hands expected from the
 * jobs in flight (`inflight`: each job's expected hands) below `buffer`. A job that gives fewer than 3 hands (a
 * satellite spot, B-83) therefore starts the next solve at once. Pure, exported for tests.
 */
export function needsPrefetch(queued: number, inflight: readonly number[], buffer = BUFFER_HANDS): boolean {
  return inflight.length < MAX_JOBS && queued + inflight.reduce((a, b) => a + b, 0) < buffer;
}

/**
 * The hands a new job is expected to give before its spot is drawn: handsPerSolve of the mode the run will use (a
 * level, not "Bàn của tôi": ICM). QA DRILL-1 R-1: counting 1 started a second job at once. Exported for tests.
 */
export const expectedHands = (config: DrillConfig, level: DrillLevel | null): number =>
  handsPerSolve(level !== null && config.source !== 'table' ? 'icm' : drillMode(config));
/**
 * "Drill lại" run (T-4): the rebuilt spots grouped by game (one solve each, perf T-A F-3), the next group to solve, the
 * items not answered or skipped yet (`left`), the run size, answers and Best / Correct ones, items skipped (no real
 * decision under the current settings). Its spots come first from produce (one group ahead, like the normal
 * pre-solve). It ends when its last item is answered or skipped; a new run, Chia lại or Áp dụng stop it (the partial
 * result is shown); Huỷ and a failed solve keep it, and "Thử lại" resumes its `left` items (QA T-A R-2).
 */
interface ReplayRun { groups: ReplayItem[][]; at: number; left: Set<ReplayItem>; good: number; n: number; skipped: number }
let rp: ReplayRun | null = null;

const abortError = () => new DOMException(CANCELLED, 'AbortError');
/** Solve progress of `job`, shown while the user waits and it is the oldest job in flight. */
const progressOf = (g: number, job: Job) => (d: number, t: number) => {
  if (g === gen && jobs[0] === job && store.get().loading) progressStore.set({ progress: [d, t] });
};
/** `job` will give about `hands` hands (its mode is known): the buffer may start another job. */
const expectHands = (job: Job, hands: number) => {
  job.hands = hands;
  prefetch();
};

/** Ends the replay run `run` if it is the current one: its result in the session panel (stopped: only after progress). */
function endReplay(run: ReplayRun, stopped: boolean) {
  if (rp !== run) return;
  rp = null;
  if (!stopped || run.n + run.skipped > 0) store.set({ replayDone: { good: run.good, n: run.n, skipped: run.skipped, left: run.left.size } });
}

/** An item of the run is answered (`good`: Best / Correct) or skipped (`good` undefined); the last one ends the run. */
function settle(run: ReplayRun, item: ReplayItem, good?: boolean) {
  if (!run.left.delete(item)) return;
  if (good === undefined) run.skipped++;
  else {
    run.n++;
    if (good) run.good++;
  }
  if (!run.left.size) endReplay(run, false);
}


/** A solved spot: the worker's report with the spot's unit inputs (drillUnits.ts), attached once here. */
const solved = (spot: DrillSpot, r: DrillSolution[number], replay?: ReplayItem): Solved => ({ spot, r: withSpotUnits(r, spot), ...(replay ? { replay } : {}) });

/**
 * Generates spots until one has a real decision, solved in the worker. The stage, stacks, model and node types come
 * from the level when the spot is generated (levelSpotConfig; Tự chọn: the config); the hands are dealt when shown
 * (show), and queued / pre-solved spots that no longer fit the level after a level change are dropped when shown
 * (policyAllows, B-32). At Cấp 1 a node needs clear hands of both answers (level1Dealable), CLEAR_VARIETY
 * classes of each in the first half of the attempts.
 */
async function prepare(a: Active, g: number, signal: AbortSignal, job: Job): Promise<Solved[]> {
  if (a.config.source === 'table') return prepareTable(a, g, signal, job);
  const attempts = a.config.effBb ? BAND_ATTEMPTS : ATTEMPTS;
  for (let i = 0; i < attempts; i++) {
    if (g !== gen || signal.aborted) throw abortError();
    const level = runLevel(a);
    const base = level === null ? a.config : levelSpotConfig(a.config, level, a.settings);
    const all = nodesAtPos(base);
    const types = balancedNodes(all, given); // B-87: open : call hands ≈ 50 : 50
    const cfg = { ...base, nodes: types };
    // The satellite scenario's generator is its own chunk, loaded only for a satellite event (B-60); field tables too.
    const stage = drillStageSettings(a.settings, cfg);
    let draw = (nodes: typeof types) => generateSpot(a.settings, { ...cfg, nodes });
    if (satelliteScenario(stage, cfg)) {
      const { satelliteSpot } = await satChunk();
      draw = (nodes) => satelliteSpot(a.settings, base, stage, Math.random, nodes);
    } else if (cfg.stacks === 'field') {
      const { fieldSpot } = await fieldChunk();
      draw = (nodes) => fieldSpot(a.settings, { ...cfg, nodes }, stage);
    }
    const spot = drawInBand(cfg.effBb, () => drawAtPos(cfg.heroPos, (anyNode) => draw(anyNode ? all : types)));
    expectHands(job, expected(handsPerSolve(spot.game.mode)));
    // Satellite scenario (B-60) and field tables (DRILL-3 D-3: short-handed PKO final tables have any-two calls):
    // degenerate nodes are skipped. While the user waits (`urgent`), the worker solves only the first candidate's
    // sub-game; the other hands are the nodes it covers.
    const rs = (await solve<DrillSolution>(job, {
      kind: 'drill', game: spot.game, nodes: spot.candidates, count: handsPerSolve(spot.game.mode), urgent: waiting,
      ...(spot.sat !== undefined || cfg.stacks === 'field' ? { skipDegenerate: true } : {}),
    }, { signal, onProgress: progressOf(g, job) })).map((r) => solved(spot, r)).filter((s) => level !== 1 || level1Dealable(s.r, i < attempts / 2 ? CLEAR_VARIETY : 1));
    if (g === gen) {
      yieldSum += rs.length;
      yieldN++;
      if (all.length > 1) for (const s of rs) given[s.r.node.action]++;
    }
    if (rs.length) return rs;
  }
  throw new DrillSetupError(NO_SPOT, true);
}

/**
 * "Bàn của tôi" (B-58): spots of the settings' own table, dealt as Tự chọn whatever the level. The same game repeats
 * (cached in the worker); degenerate nodes are skipped. A fixed table has one attempt (another would re-solve the same
 * game); with rotation, turns without a node are skipped (nextTableSpot, QA B-58 R-1) and at most TABLE_ATTEMPTS turns
 * are solved (cold solves, perf B-58 F-6).
 */
async function prepareTable(a: Active, g: number, signal: AbortSignal, job: Job): Promise<Solved[]> {
  const { config, settings } = a;
  const attempts = config.rotate ? Math.min(TABLE_ATTEMPTS, settings.stacks?.length ?? 1) : 1;
  const { nextTableSpot } = await tableSpotChunk();
  for (let i = 0; i < attempts; i++) {
    if (g !== gen || signal.aborted) throw abortError();
    const { spot, turn } = nextTableSpot(settings, config, a.turn ?? 0);
    if (config.rotate) a.turn = turn + 1;
    expectHands(job, handsPerSolve(spot.game.mode));
    const rs = await solve<DrillSolution>(job, {
      kind: 'drill', game: spot.game, nodes: spot.candidates, count: handsPerSolve(spot.game.mode),
      // A fixed spot the user built (T-9) is dealt even when the solver plays any two (said after the answer, QA P-1).
      ...(a.drill && kindOf(config) === 'spot' ? {} : { skipDegenerate: true }),
    }, { signal, onProgress: progressOf(g, job) });
    if (rs.length) return rs.map((r) => solved(spot, r));
  }
  // Rotation: Thử lại goes on with the next button positions ('resume' keeps the turn).
  throw new DrillSetupError(config.rotate ? NO_ROTATE_SPOT : a.drill ? NO_CUSTOM_SPOT : NO_TABLE_SPOT, config.rotate);
}

/**
 * Deals the hand of a solved spot as it is shown: at the current level and modes (RNG mode: dealRng around the level's
 * dealing), or the replayed class (a new random combo; no timebank; RNG with a new roll when the mistake was played in
 * RNG mode, but never another class, QA T-B T-1). The RNG roll is drawn here. Exported for tests.
 */
export function show(s: Solved): Prepared {
  const replay = s.replay;
  if (replay) {
    const modes: DrillModes = { rng: !!replay.rng, timebank: null };
    const deal = { ...dealWeighted([replay.cls], 1), hard: replay.hard ?? false };
    const pos: [number, number] | undefined = rp ? [rp.n + 1, rp.n + rp.left.size] : undefined;
    return { ...s, deal, level: null, modes, ...(modes.rng ? { roll: drawRoll() } : {}), ...(pos ? { pos } : {}) };
  }
  // Table spots are Tự chọn (B-58 AC 7): their own hard share / modes, never counted for the level.
  const a = store.get().active;
  const level = s.spot.table ? null : runLevel(a);
  const modes = modesAt(level);
  // A custom drill's hand filter (T-9): every hand comes from it, also in RNG mode.
  const hands = a?.config.hands;
  if (hands) return { ...s, level, modes, deal: dealFiltered(s.r, { hands, hardShare: a.config.hardShare }), ...(modes.rng ? { roll: drawRoll() } : {}) };
  const deal = () => dealAt(s.r, level, a?.config.hardShare ?? 0);
  return { ...s, level, modes, ...(modes.rng ? { deal: dealRng(s.r, deal), roll: drawRoll() } : { deal: deal() }) };
}

/**
 * The next solved spot(s): the next game of the replay run while it has items (one `drill` request for all of
 * the game's items; items without a real decision are skipped), else a new spot (prepare).
 */
async function produce(a: Active, g: number, signal: AbortSignal, job: Job): Promise<Solved[]> {
  const run = rp;
  while (run && rp === run && run.at < run.groups.length) {
    if (g !== gen || signal.aborted) throw abortError();
    const group = run.groups[run.at++].filter((it) => run.left.has(it));
    if (!group.length) continue;
    expectHands(job, group.length);
    const rs = await solve<DrillSolution>(job, {
      kind: 'drill', game: group[0].spot.game, nodes: group.map((it) => it.spot.candidates[0]), count: group.length, reuse: true,
    }, { signal, onProgress: progressOf(g, job) });
    if (g !== gen) throw abortError();
    const out: Solved[] = [];
    for (const it of group) {
      const r = rs.find((x) => sameNode(x.node, it.spot.candidates[0]));
      if (r) out.push(solved(it.spot, r, it));
      else { settle(run, it); logSkipped(it.card); }
    }
    if (out.length) return out;
  }
  return prepare(a, g, signal, job);
}

/** Stops the run's requests in the worker (the spot being solved and the pre-solves) and drops its queued hands. */
function stopRun() {
  ctl?.abort();
  ctl = null;
  jobs = [];
  queue = [];
  waiting = false;
  failed = null;
  bgFails = 0;
  yieldSum = yieldN = 0;
  given = { open: 0, call: 0 };
}

/** Stops the current generation and starts a new one. */
function newGen(): number {
  stopRun();
  ctl = new AbortController();
  return ++gen;
}

/**
 * Starts a job of the current generation. Its hands go to the queue; when the user is waiting, the first one is shown.
 * A failure is shown at once when the user is waiting, else when the queue runs dry (next).
 */
function spawn() {
  const a = store.get().active;
  if (!a || !ctl) return;
  const g = gen;
  // "Bàn của tôi" stays on one worker: its positions repeat from that worker's cache.
  const lane = a.config.source !== 'table' && dualSolver(a.settings, pageCores()) && jobs.some((j) => j.lane === 0) ? 1 : 0;
  const job: Job = { hands: expected(expectedHands(a.config, runLevel(a))), lane };
  jobs.push(job);
  produce(a, g, ctl.signal, job).then(
    (rs) => {
      if (g !== gen) return;
      jobs = jobs.filter((j) => j !== job);
      // A job that gives hands ends the failure streak: a failure recorded meanwhile no longer stops the buffer.
      bgFails = 0;
      failed = null;
      // Settings changed during a replay (applySettings): its hands count, new ones of the old settings do not.
      queue.push(...(a.settings === store.get().active?.settings ? rs : rs.filter((x) => x.replay)));
      if (waiting && !showNext() && !jobs.length) spawn(); // nothing fits the level any more (level change)
      prefetch();
    },
    (e: Error) => {
      if (g !== gen) return;
      jobs = jobs.filter((j) => j !== job);
      if (waiting && !jobs.length && !queue.length) fail(e);
      // QA DRILL-1 R-4: a transient failure (worker / helper error) is retried once; a setup error or a second
      // failure in a row is reported when the queue runs dry.
      else if (!bgFails++ && !(e instanceof DrillSetupError) && e.name !== 'AbortError') prefetch();
      else failed ??= e;
    },
  );
}

/**
 * Fills the hand buffer (needsPrefetch, bufferHands), unless the user waits for a hand (the worker solves requests in
 * order, so the waited-for job is never slowed by a later one). Hands that no longer fit the level are dropped first
 * (QA DRILL-1 R-3: they would count as buffered, and no hand of the new level would be prepared).
 */
function prefetch() {
  const a = store.get().active;
  if (waiting || failed || !ctl || !a) return;
  queue = fits(queue);
  while (ctl && needsPrefetch(queue.length, jobs.map((j) => j.hands), bufferHands(a.settings, a.config, runLevel(a)))) spawn();
}

// A level change (answer, or the Độ khó select) refills the buffer for the new level at once (QA DRILL-1 R-3).
let lastLevel: DrillLevel | null | undefined;
levelStore.subscribe(() => {
  const level = levelStore.get().state.level;
  if (level !== lastLevel) {
    lastLevel = level;
    prefetch();
  }
});

const errorOf = (e: Error): NonNullable<State['err']> => {
  if (e.name === 'AbortError') return { msg: CANCELLED, retry: true };
  if (e instanceof DrillSetupError) return { msg: e.message, retry: e.retry };
  return { msg: workerErrorMessage(e.message, 'Thử lại'), retry: true };
};

/** The solved spots that still fit the current level (B-32: dropped after a level change). */
const fits = (xs: Solved[]): Solved[] => {
  const level = runLevel(store.get().active);
  return xs.filter((x) => policyAllows(level, x));
};

/** Shows the next queued hand that still fits the level (false: none queued); refills the buffer. */
function showNext(): boolean {
  queue = fits(queue);
  const cur = queue.shift();
  if (!cur) return false;
  waiting = false;
  progressStore.set({ progress: null });
  store.set({ cur: show(cur), answer: null, loading: false, err: null });
  void Feedback.preload(); // the feedback chunk, cached before the first answer
  prefetch();
  return true;
}

/** Shows a failure of the current generation (the user was waiting for a hand). */
function fail(e: Error) {
  waiting = false;
  failed = null;
  progressStore.set({ progress: null });
  const err = errorOf(e);
  // No "Thử lại" (config error): the replay cannot resume, show its result.
  if (rp && !err.retry) endReplay(rp, true);
  store.set({ loading: false, err });
}

/** Waits for the jobs in flight (or starts one) to show the next hand. */
function waitForHand() {
  waiting = true;
  progressStore.set({ progress: null });
  store.set({ loading: true, err: null });
  if (!jobs.length) spawn();
}

/**
 * (Re)starts the drill with this config and settings (stops the previous run's requests). `mode`: 'new' (Bắt đầu,
 * Chia lại, Áp dụng: a replay run in progress stops), 'resume' (Thử lại: the replay run's unfinished items first), or
 * a new "Drill lại" run: its grouped items and the mistakes that did not rebuild (counted as skipped). `drill`: the custom
 * drill to start (T-9); a resumed run and a replay stay in the running one.
 */
export type StartMode = 'new' | 'resume' | { groups: ReplayItem[][]; skipped: number };

export function start(config: DrillConfig, settings: TournamentSettings, mode: StartMode = 'new', drill?: Active['drill']) {
  newGen();
  // 'resume' (Thử lại) continues the table rotation (QA B-58 R-1); any other start begins at the settings' button.
  const prev = store.get().active;
  const of = drill ?? (mode === 'new' ? undefined : prev?.drill);
  const active: Active = { config, settings, turn: mode === 'resume' ? prev?.turn : 0, ...(of ? { drill: of } : {}) };
  if (typeof mode === 'object') {
    store.set({ report: null, replayDone: null });
    if (rp) endReplay(rp, true);
    rp = { groups: mode.groups, at: 0, left: new Set(mode.groups.flat()), good: 0, n: 0, skipped: mode.skipped };
    if (!rp.left.size) endReplay(rp, false); // nothing rebuilt: only the skipped note
  } else if (mode === 'resume' && rp) rp.at = 0;
  else if (rp) endReplay(rp, true);
  store.set({ active, cur: null, answer: null });
  waitForHand();
}

/**
 * The tournament settings changed while a drill runs (B-93): the hand on screen stays, what was prepared is dropped and the next hand is
 * dealt on the new ones; the session goes on. Custom drills keep their own, replayed hands theirs.
 */
export function applySettings(settings: TournamentSettings) {
  const { active, cur, draft } = store.get();
  if (!active || active.drill || active.settings === settings) return;
  const moved = followSettings(active.config, active.settings, settings);
  const config = moved.source === 'table' || !levelConfigErrors(moved, runLevel(active), settings).length ? moved : active.config;
  const next: Active = { ...active, config, settings, turn: 0 };
  if (draft === active.config) store.set({ draft: config });
  if (rp || !ctl) { // the replayed hands first; after "Huỷ" nothing is solved until he goes on
    store.set({ active: next });
    queue = queue.filter((x) => x.replay); // jobs in flight: spawn
    prefetch();
    return;
  }
  const late = waiting;
  newGen();
  store.set({ active: next, before: late ? null : cur });
  if (late) waitForHand(); else prefetch();
}

/**
 * "Drill lại" (aborts the current run's requests like Chia lại; the first game is solved right away), then the running
 * drill continues; without one, the session's custom drill or the draft config and the settings (`fallback`, valid: SessionReport disables the
 * button otherwise, QA T-A R-6).
 */
export function startReplay(groups: ReplayItem[][], skipped: number, fallback: Active) {
  const st = store.get();
  const a = st.active ?? fallback;
  if (!st.draft && !a.drill) store.set({ draft: a.config });
  start(a.config, a.settings, { groups, skipped }, a.drill);
}

/** Leaves the running drill (T-9, "Thoát bài"): no run is active, the session keeps its answers. */
export function quit() {
  gen++;
  stopRun();
  if (rp) endReplay(rp, true);
  progressStore.set({ progress: null });
  store.set({ active: null, cur: null, answer: null, loading: false, err: null });
}

export function next() {
  const st = store.get();
  if (!st.active || st.loading || showNext()) return;
  // Huỷ stopped the run (no AbortController): Tiếp starts a new generation, as Thử lại does (else spawn() does nothing
  // and the drill stays loading).
  if (!ctl) { start(st.active.config, st.active.settings, 'resume'); return; }
  if (!jobs.length && failed) { fail(failed); return; }
  waitForHand();
}

/** Stops every request of the run (Huỷ); a replay run keeps its unfinished items for "Thử lại". */
export function cancel() {
  gen++;
  stopRun();
  progressStore.set({ progress: null });
  const msg = rp ? `Đã huỷ. Bấm Thử lại để tiếp tục Drill lại (còn ${rp.left.size} lỗi).` : CANCELLED;
  store.set({ loading: false, err: { msg, retry: true } });
}

/**
 * Records an answer ('timeout': the timebank ran out, scored as the worse-EV action): session, then the history
 * (Supabase when signed in, else localStorage). An answer given when the hand's timebank is already used up is a timeout
 * too (QA T-B T-2: the clock's ticks fire the timeout up to 100 ms late, more on a busy main thread); the decision time
 * is capped at the timebank, and omitted when the clock is not this hand's (QA T-B R-4).
 */
export function answerSpot(action: DrillAction | 'timeout', uid: string | undefined) {
  const s = store.get();
  if (!s.cur || s.answer || s.loading) return;
  const { spot, r, deal, replay, level, modes, roll } = s.cur;
  const timed = clockStop(s.cur);
  const a = timed?.expired ? 'timeout' : action;
  const drill = s.active?.drill?.id;
  const { score, rng } = scoreModes(r, deal.cls, a, roll);
  const extra = { rng, timeout: a === 'timeout', ms: timed?.ms, ...(modes.timebank ? { tb: modes.timebank } : {}), drill };
  const record = drillRecord(spot, r.node, deal.cls, score, s.sessionId, new Date(), replay ? { hard: deal.hard, replay: true, ...extra } : { hard: deal.hard, prem: deal.prem, level, ...extra });
  store.set({ answer: { score, record }, session: [...s.session, record], sessionBuyIns: s.sessionBuyIns + (score.lossShare ?? 0) * spot.pool });
  logDecision({ src: 'pushfold', uid: uid ?? '', rec: record });
  if (replay && rp) settle(rp, replay, isGood(score.grade));
  // Adaptive level (replays and Tự chọn answers are not counted); a change shows its banner until the next answer.
  const lv = levelStore.get();
  const step = adaptStep(lv.state, record);
  if (step.state !== lv.state) setLevelState(step.state, step.change);
  else if (lv.banner) levelStore.set({ banner: null });
  if (!uid) {
    appendLocal(record);
    // The session is still being restored: the decision moves to the account once it is known (B-66c).
    onRestored(async (id) => {
      if (!id || !await saveToAccount(id, record)) return;
      removeLocal(record);
      logDecision({ src: 'pushfold', uid: id, rec: record }); // the account's plan may have loaded before the save
    });
    return;
  }
  void saveToAccount(uid, record).then((ok) => { if (ok) store.set({ saveErr: '' }); });
}

/**
 * Saves a decision to account `uid` and shows it in its history; false (and the reason shown) when it was not saved. Never rejects.
 * A success leaves an earlier error up: hands moved after the restore are saved in a row, one of them may have failed.
 */
async function saveToAccount(uid: string, record: DrillRecord): Promise<boolean> {
  try {
    const saved = await saveDrillDecision(uid, record);
    // Merged by id: a history load that was in flight may already hold this row.
    if (saved && historyStore.get().key === uid) historyStore.set({ rows: mergeHistoryRows(historyStore.get().rows, [{ ...record, ...saved }]) });
    return true;
  } catch (e) {
    store.set({
      // Signed in here but the session is gone (expired): the decision was not saved (QA B-6 R-4).
      saveErr: e instanceof SessionExpiredError
        ? 'Không lưu được kết quả: phiên đăng nhập đã hết hạn. Đăng nhập lại để lưu vào tài khoản.'
        : `Không lưu được kết quả: ${(e as Error).message}`,
    });
    return false;
  }
}

/** The hands / answers SpotView already focused and scrolled for: a remount with the same one (tab switch, QA R-3) does nothing. */
const handled = new WeakSet<object>();
/** Action button label and key hint by play word (playWord) or fold. */
const ACTION_LABEL = { shove: ['Shove', 'S'], call: ['Call', 'C'], fold: ['Fold', 'F'] } as const;

export const SpotView = memo(function SpotView({ p, answer, act, uid }: { p: Prepared; answer: Answer | null; act: (a: DrillAction) => void; uid: string | undefined }) {
  const { spot, r, deal } = p;
  const { node, labels, stacks } = r;
  const s = spot.settings;
  const n = stacks.length;
  const bounties = spot.game.bounty?.units ?? null;
  const bb1 = drillBountyBb(spot.game, r);
  const word = playWord(node.action);
  const hero = labels[node.hero];
  const eff = effectiveStack(stacks, node);
  const table = spot.table;
  // The clock starts once the hero cards are committed; leaving the view pauses it. Back in view, the clock of the same
  // hand takes this instance's callbacks (QA T-B R-1): a timeout is answered for the user the drill shows now.
  const uidRef = useRef(uid);
  uidRef.current = uid;
  useEffect(() => {
    clockShow(p, () => store.get().cur === p && !store.get().answer, () => answerSpot('timeout', uidRef.current));
    return () => clockPause('view', true);
  }, [p]);
  // Focus and scroll once per hand / answer (UX-1 B-51 / B-53), only when it changes: not when the view mounts again
  // with the same hand (tab switch, QA R-3). Focus never leaves a text field or the settings dialog (mayTakeFocus).
  const spotRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = spotRef.current;
    if (!el || handled.has(p)) return;
    handled.add(p);
    // A new hand: focus leaves the start / "Chia lại" button (Space would re-deal), the body or the previous hand's
    // controls, so Space / S / C / F act on this hand.
    if (mayTakeFocus(document.activeElement)) el.focus({ preventScroll: true });
    // The hand, stage line to action buttons, in view when it starts above the viewport (Tiếp under the feedback, a
    // replay started far below, QA T-4) or, in the one-column layout, ends below it. Desktop does not scroll otherwise.
    const { top, bottom } = el.getBoundingClientRect();
    if (top < 0 || (bottom > visibleBottom() && window.matchMedia('(max-width: 860px)').matches)) el.scrollIntoView({ block: 'nearest' });
  }, [p]);
  useEffect(() => {
    if (!answer || handled.has(answer)) return;
    handled.add(answer);
    // After an answer (click, key or timeout), "Tiếp" takes focus, so Space deals the next hand and never toggles the
    // control that had focus (QA U-5).
    if (mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true });
    // The verdict and "Tiếp" on screen on a phone (UX-3).
    if (window.matchMedia('(max-width: 860px)').matches) (spotRef.current?.querySelector('.dr-feedback .dr-grade') ?? nextRef.current)?.scrollIntoView({ block: 'nearest' });
  }, [answer]);
  const chosen = answer?.score.action;
  const status = (pos: number): string => {
    if (pos === node.hero) return 'bạn';
    if (node.action === 'call' && pos === node.opener) return 'shove';
    return pos < node.hero ? 'fold' : 'chờ';
  };
  const custom = !!store.get().active?.drill;
  const sb = sbFirstIn(stacks, node), note = pushFoldNote(stacks, node);
  return (
    <div className="dr-spot" ref={spotRef} tabIndex={-1} role="group" aria-label="Tình huống">
      {p.replay && p.pos && <p className="dr-replay-banner small"><b>Drill lại lỗi {p.pos[0]}/{p.pos[1]}</b></p>}
      {p.replay?.changed && <p className="warn small">Thiết lập giải đã đổi kể từ lúc chơi (payout, số giải trả, loại giải hoặc bounty) — kết quả có thể khác.</p>}
      <p className="small muted dr-summary">
        {table ? <>{STAGE_LABELS[table.stage]}{!custom && ' · Bàn của tôi'}</> : spotStageLabel(spot)} · {spotTableLabel(n, s)} · {anteLabel(spot.game.ante)} · còn {fmtInt(s.playersLeft)}/{fmtInt(s.fieldSize)} người,
        {' '}{fmtInt(paidCount(s))} giải được trả · {modeLabel(r.mode, table ? table.stage : spot.stage, !!spot.game.bounty)}
        {bounties && bb1 !== null && <> · PKO: 1× bounty ≈ {fmtBb(bb1)}bb</>}
      </p>
      <div className="dr-table" aria-label="Bàn">
        {labels.map((l, pos) => (
          <div key={l} className={`dr-seat dr-${status(pos) === 'bạn' ? 'hero' : status(pos)}`}>
            <b>{l}</b>
            {table && !custom && <span className="dr-seatno">ghế {table.seats[pos]}</span>}
            <span>{fmtBb(stacks[pos])}bb</span>
            {bounties && <span className="dr-bounty">bounty {fmtBb(bounties[pos])}×</span>}
            <span className="dr-act">{status(pos)}</span>
          </div>
        ))}
      </div>
      <p className="dr-prompt">
        {node.action === 'open'
          ? <>{node.hero === 0 ? 'Bạn hành động đầu tiên' : 'Mọi người fold tới bạn'} ở <b>{hero}</b> ({fmtBb(stacks[node.hero])}bb, hiệu dụng {fmtBb(eff)}bb). {sb ? 'Shove hay không?' : 'Shove hay fold?'}</>
          : <><b>{labels[node.opener]}</b> shove {fmtBb(stacks[node.opener])}bb{node.hero > node.opener + 1 ? ', những người giữa fold' : ''}. Bạn ở <b>{hero}</b> với {fmtBb(stacks[node.hero])}bb (hiệu dụng {fmtBb(eff)}bb): call hay fold?</>}
      </p>
      <p className="small dr-price">{priceText(pushFoldPrice(spot.game, node), r.mode === 'icm', node.action === 'call')} <span className="muted">Stack ghi trước khi trả blind và ante.</span></p>
      <div className="hand"><Card c={deal.cards[0]} /><Card c={deal.cards[1]} /></div>
      {p.roll !== undefined && <p className="dr-rng">RNG: <b>{p.roll}</b> <span className="muted small">({RNG_RULE(word)})</span></p>}
      {p.modes.timebank && !answer && <TimerBar clock={clock} />}
      <div className="row dr-actions">
        {/* Answered: the chosen action is pressed and outlined in its grade colour, the best one says "✓ tốt nhất". */}
        {(['play', 'fold'] as const).map((x) => {
          const [name, key] = ACTION_LABEL[x === 'play' ? word : 'fold'];
          const label = x === 'fold' && sb ? 'Không shove' : name;
          return (
            <button
              key={x} disabled={!!answer} onClick={() => act(x)} aria-pressed={answer ? x === chosen : undefined}
              className={(x === 'play' ? `dr-play dr-play-${word}` : 'dr-act-fold') + (x === chosen ? ` dr-chosen dr-g-${answer!.score.grade}` : '')}
            >
              {label} <span className="kbd">({key})</span>
              {answer && x === answer.score.best && <span className="dr-best"> ✓ tốt nhất</span>}
            </button>
          );
        })}
        {answer && <button className="primary" ref={nextRef} onClick={next}>Tiếp <span className="kbd">(Space)</span></button>}
      </div>
      {note && <p className="muted small dr-note">{note}</p>}
      {answer && custom && isDegenerate(r) && (
        <p className="small">Ở tình huống này solver {r.freq[0] > 0.5 ? word : 'fold'} mọi bài: lời giải không phụ thuộc bài của bạn.</p>
      )}
      {answer && <LazySlot fallback={<p className="muted small">Đang tải phần giải thích…</p>}><Feedback p={p} a={answer} /></LazySlot>}
    </div>
  );
});
