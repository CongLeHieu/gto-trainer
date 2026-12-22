/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { solvePushFold, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';
import type { MultiGame, MultiPushFoldResult, TieEquityMatrix } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';
import type { PreflopGame } from './preflop';
import { getMatrix, getTieMatrix } from './matrices';
import { lazy, lru } from './lru';
import { cancellableQueue } from './serial';

/**
 * `cores`: the page's navigator.hardwareConcurrency (compute.ts), the size of the ICM payoff pool (icmPool.ts; the page
 * value, so a test can force it).
 */
export type WorkerRequest = { cores?: number } & (
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number }
  | ({ id: number; kind: 'icm' } & IcmRequest)
  | { id: number; kind: 'pushfoldMulti'; game: MultiGame }
  | { id: number; kind: 'study'; games: MultiGame[]; node: StudyNode }
  /** `urgent`: the user waits for this hand: the sub-game is sized for the first node only (drillSolvePlan). */
  | { id: number; kind: 'drill'; game: MultiGame; nodes: StudyNode[]; count: number; cache: boolean; skipDegenerate?: boolean; urgent?: boolean }
  | { id: number; kind: 'preflop'; game: PreflopGame; opener: number });
/** Cooperative cancel of a queued or running solve request (workerClient.ts RequestOptions.coop). */
type CancelMessage = { kind: 'cancel'; target: number };

/** Push/fold result plus the Monte Carlo sample count of the equity matrix it was solved on. */
export type PushFoldSolution = PushFoldResult & { samplesPerPair: number };
/** `ms`: time of the solve that produced it; `cached`: this answer came from the worker cache (no new solve). */
export type MultiPushFoldSolution = MultiPushFoldResult & { samplesPerPair: number; ms: number; cached?: boolean };
/** Study view (B-5): the node's report per game (same order as the request), with its solve time / cache flag. */
export type StudySolution = (StudyReport & { ms: number; cached: boolean })[];
/**
 * Drill (B-6): the reports of the first `count` candidate nodes with a real decision (study.ts pickDrillNodes), in
 * candidate order; empty if none.
 */
export type DrillSolution = StudySolution;
/** Preflop Study (B-42 / B-43): one opener sub-game, from the shipped grid or solved (preflopService.ts). */
export type { PreflopSolution } from './preflopService';

// Lazy chunks (matrices.ts), loaded on the first request that needs them. A cancelled solve request (study / drill /
// pushfoldMulti, DRILL-2) keeps this worker; aborting any other kind, or a cancel not answered within CANCEL_GRACE_MS
// (compute.ts), terminates it and starts a fresh one: the chunks and every cache below are then lost (results are the
// same, the next solve is slower). Nash charts are computed by their own worker pool (chartPool.ts), never here (QA B-4 F-1).
const solved = new Map<string, PushFoldSolution>(); // key: `${stack}|${iterations}`
/**
 * Multiway solutions by game (gameKey: payouts hashed), least recently used first: Push/Fold tab solves and Study solves
 * (with action EVs, tighter target). One entry serves both tabs when it covers the request (QA B-5 F-5). Study node
 * reports read a per-solve cache of bubble factors / chip values (study.ts).
 */
const multiSolved = lru<string, { res: MultiPushFoldResult; ms: number }>(24);
/**
 * Preflop Study requests (own chunk, preflopService.ts): the LRU of sub-games (canonical key, ≈ 0.3 MB each), the
 * shipped grid files (fetched from /preflop/<contentId>/ and prefetched per family unless Save-Data) and on-demand solves.
 */
const getPreflop = lazy(() => Promise.all([import('./preflopService'), getTieMatrix()]).then(([{ preflopService, preflopGridUrl, fetchGridJson }, { m }]) => preflopService({
  m,
  // With a timeout (QA P3-1b R-2): a stalled load falls back to the on-demand solve instead of holding the channel.
  fetchFile: (name) => fetchGridJson(preflopGridUrl(import.meta.env.BASE_URL, name)),
  saveData: () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true,
  warn: (msg) => console.warn(msg),
})));

interface SolveNeed {
  evs: boolean; target: number; maxIterations?: number; onProgress: (done: number, total: number) => void;
  /** false: do not store the solve (drill spots with random stacks never repeat; QA B-6 F-3). Default true. */
  cache?: boolean;
  /** The page's logical cores (ICM payoff pool size). */
  cores?: number;
  /** Sub-game solve from this opener (drill requests, drillSolvePlan); default 0 = full solve. */
  fromSeat?: number;
  /** Cancel point: throws CancelledError once the request is cancelled (between ICM lists, before and after CFR). */
  check?: () => void;
}

/**
 * The game's solve from the cache when it covers the need — action EVs when needed, the openers from need.fromSeat
 * (a cached sub-game solve never serves a fuller request), and every opening seat within the
 * request's own target (or the same target: a capped solve would only repeat itself) — else a new solve, cached.
 * A tighter solve reused for a looser target is reported against that target (the Push/Fold tab shows its target).
 */
async function multiSolve(m: TieEquityMatrix, game: MultiGame, need: SolveNeed) {
  const { solveMultiPushFold, gameKey, cachedSolveFrom } = await import('./pushfoldMulti');
  const key = gameKey(game);
  const hit = multiSolved.get(key);
  if (hit && (hit.res.evs || !need.evs) && hit.res.fromSeat <= (need.fromSeat ?? 0)) {
    if (hit.res.target === need.target) return { ...hit, cached: true };
    if (hit.res.exploitabilityBySeat.every((x) => x <= need.target)) return { res: { ...hit.res, target: need.target, converged: true }, ms: hit.ms, cached: true };
  }
  const t0 = performance.now();
  const fromSeat = cachedSolveFrom(need.fromSeat, hit?.res.fromSeat, need.cache !== false);
  // Big ICM games: the payoff table is computed in parallel by the ICM helper pool (DRILL-1 B-22; same values, so the
  // same solve). Its module is loaded only for ICM games.
  const check = need.check ?? (() => {});
  const isCancelled = () => { try { check(); return false; } catch { return true; } };
  const icm = game.mode === 'icm' ? await (await import('./icmPool')).icmTable(game, need.cores, fromSeat, isCancelled) : null;
  check();
  const res = solveMultiPushFold(m, game, { ...need, fromSeat, ...(icm ? { icm } : {}) });
  const entry = { res, ms: performance.now() - t0 };
  // Stored even when the request was cancelled meanwhile (CFR cannot be interrupted): the solve is kept for the cache.
  if (need.cache !== false) multiSolved.set(key, entry);
  check();
  return { ...entry, cached: false };
}

// Solve requests run one at a time, in order (QA DRILL-1 R-1: icmTable yields to the event loop, so a drill
// pre-solve would otherwise interleave with the hand the user waits for); the ICM pool parallelises inside each solve.
// A `cancel` message is handled outside the queue, so it is seen while a solve waits on the pool (DRILL-2 Part A).
const solves = cancellableQueue<WorkerRequest>(handle, (r) => postMessage(r));
self.onmessage = (e: MessageEvent<WorkerRequest | CancelMessage>) => {
  const msg = e.data;
  if (msg.kind === 'cancel') solves.cancel(msg.target);
  else if (msg.kind === 'pushfoldMulti' || msg.kind === 'study' || msg.kind === 'drill') void solves.submit(msg);
  else {
    handle(msg).then((result) => postMessage({ id: msg.id, result }), (err) => postMessage({ id: msg.id, error: (err as Error).message }));
  }
};

/** The request's result (posted by the caller); `check`: the solve requests' cancel point (cancellableQueue). */
async function handle(msg: WorkerRequest, check?: () => void): Promise<unknown> {
  const onProgress = (done: number, total: number) => postMessage({ id: msg.id, progress: [done, total] });
  if (msg.kind === 'equity') return calcEquity(msg.players, msg.board, msg.dead, msg.samples);
  if (msg.kind === 'icm') return (await import('./icm')).icmReport(msg); // own chunk: only loaded by the ICM tab
  if (msg.kind === 'pushfoldMulti') {
    const [{ DEFAULT_TARGET }, { m, samplesPerPair }] = await Promise.all([import('./pushfoldMulti'), getTieMatrix()]);
    const { res, ms, cached } = await multiSolve(m, msg.game, { evs: false, target: DEFAULT_TARGET, onProgress, cores: msg.cores, check });
    const { evs: _evs, ...result } = res; // a Study solve's EVs stay in the worker
    return { ...result, samplesPerPair, ms, cached } satisfies MultiPushFoldSolution;
  }
  if (msg.kind === 'study') {
    const [{ studyReports, STUDY_SOLVE }, { m }] = await Promise.all([import('./study'), getTieMatrix()]);
    return await studyReports(m, msg.games, msg.node, (game, p) => multiSolve(m, game, { ...STUDY_SOLVE, onProgress: p, cores: msg.cores, check }), onProgress) satisfies StudySolution;
  }
  if (msg.kind === 'drill') {
    // Same solve (cache, options) as the Study view: a drill spot studied later is a cache hit, and vice versa.
    // Random-stack spots skip the cache (msg.cache false): they never repeat and would evict Study / Push/Fold solves.
    // Only the sub-game the drilled nodes need is solved (drillSolvePlan, DRILL-1: exact for those nodes).
    const [{ drillReports, STUDY_SOLVE }, { m }] = await Promise.all([import('./study'), getTieMatrix()]);
    return await drillReports(m, msg, (fromSeat) => multiSolve(m, msg.game, { ...STUDY_SOLVE, onProgress, cache: msg.cache, cores: msg.cores, fromSeat, check })) satisfies DrillSolution;
  }
  // Shipped grid file or on-demand solve (progress every 10 iterations as [iteration, cap]).
  if (msg.kind === 'preflop') return (await getPreflop()).get(msg.game, msg.opener, onProgress);
  const key = `${msg.stack}|${msg.iterations}`;
  let result = solved.get(key);
  if (!result) {
    const { m, samplesPerPair } = await getMatrix();
    result = { ...solvePushFold(m, msg.stack, msg.iterations), samplesPerPair };
    solved.set(key, result);
  }
  return result;
}
