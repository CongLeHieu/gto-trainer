/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { solvePushFold, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';
import type { MultiGame, MultiPushFoldResult, TieEquityMatrix } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';
import type { PreflopGame } from './preflop';
import { getMatrix, getTieMatrix } from './matrices';
import { lazy, lru } from './lru';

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

// Lazy chunks (matrices.ts), loaded on the first request that needs them. Aborting a request (compute.ts) terminates
// this worker and starts a fresh one: the chunks and every cache below are then lost (results are the same, the next
// solve is slower). Nash charts are computed by their own worker pool (chartPool.ts), never here (QA B-4 F-1).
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
}

/**
 * The game's solve from the cache when it covers the need — action EVs when needed, the openers from need.fromSeat
 * (a cached sub-game solve never serves a fuller request), and every opening seat within the
 * request's own target (or the same target: a capped solve would only repeat itself) — else a new solve, cached.
 * A tighter solve reused for a looser target is reported against that target (the Push/Fold tab shows its target).
 */
async function multiSolve(m: TieEquityMatrix, game: MultiGame, need: SolveNeed) {
  const { solveMultiPushFold, gameKey } = await import('./pushfoldMulti');
  const key = gameKey(game);
  const hit = multiSolved.get(key);
  if (hit && (hit.res.evs || !need.evs) && hit.res.fromSeat <= (need.fromSeat ?? 0)) {
    if (hit.res.target === need.target) return { ...hit, cached: true };
    if (hit.res.exploitabilityBySeat.every((x) => x <= need.target)) return { res: { ...hit.res, target: need.target, converged: true }, ms: hit.ms, cached: true };
  }
  const t0 = performance.now();
  // Big ICM games: the payoff table is computed in parallel by the ICM helper pool (DRILL-1 B-22; same values, so the
  // same solve). Its module is loaded only for ICM games.
  const icm = game.mode === 'icm' ? await (await import('./icmPool')).icmPoolTable(game, need.cores, need.fromSeat) : null;
  const res = solveMultiPushFold(m, game, { ...need, ...(icm ? { icm } : {}) });
  const entry = { res, ms: performance.now() - t0 };
  if (need.cache !== false) multiSolved.set(key, entry);
  return { ...entry, cached: false };
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.kind === 'equity') {
      postMessage({ id: msg.id, result: calcEquity(msg.players, msg.board, msg.dead, msg.samples) });
    } else if (msg.kind === 'icm') {
      const { icmReport } = await import('./icm'); // own chunk: only loaded by the ICM tab
      postMessage({ id: msg.id, result: icmReport(msg) });
    } else if (msg.kind === 'pushfoldMulti') {
      const [{ DEFAULT_TARGET }, { m, samplesPerPair }] = await Promise.all([import('./pushfoldMulti'), getTieMatrix()]);
      const onProgress = (done: number, total: number) => postMessage({ id: msg.id, progress: [done, total] });
      const { res, ms, cached } = await multiSolve(m, msg.game, { evs: false, target: DEFAULT_TARGET, onProgress, cores: msg.cores });
      const { evs: _evs, ...result } = res; // a Study solve's EVs stay in the worker
      postMessage({ id: msg.id, result: { ...result, samplesPerPair, ms, cached } satisfies MultiPushFoldSolution });
    } else if (msg.kind === 'study') {
      const [{ studyReport, STUDY_SOLVE }, { m }] = await Promise.all([import('./study'), getTieMatrix()]);
      const n = msg.games[0]?.stacks.length ?? 0;
      const total = msg.games.length * n;
      const out: StudySolution = [];
      for (const [i, game] of msg.games.entries()) {
        const onProgress = (done: number) => postMessage({ id: msg.id, progress: [i * n + done, total] });
        const { res, ms, cached } = await multiSolve(m, game, { ...STUDY_SOLVE, onProgress, cores: msg.cores });
        out.push({ ...studyReport(m, game, res, msg.node), ms, cached });
      }
      postMessage({ id: msg.id, result: out });
    } else if (msg.kind === 'drill') {
      // Same solve (cache, options) as the Study view: a drill spot studied later is a cache hit, and vice versa.
      // Random-stack spots skip the cache (msg.cache false): they never repeat and would evict Study / Push/Fold solves.
      // Only the sub-game the drilled nodes need is solved (drillSolvePlan, DRILL-1: exact for those nodes).
      const [{ studyReport, STUDY_SOLVE, pickDrillNodes, drillSolvePlan }, { m }] = await Promise.all([import('./study'), getTieMatrix()]);
      const onProgress = (done: number, total: number) => postMessage({ id: msg.id, progress: [done, total] });
      const plan = drillSolvePlan(msg.nodes, msg.urgent ? 1 : msg.count);
      const { res, ms, cached } = await multiSolve(m, msg.game, { ...STUDY_SOLVE, onProgress, cache: msg.cache, cores: msg.cores, fromSeat: plan.fromSeat });
      const rs = pickDrillNodes(plan.nodes, (node) => studyReport(m, msg.game, res, node), msg.count, msg.skipDegenerate);
      postMessage({ id: msg.id, result: rs.map((r) => ({ ...r, ms, cached })) satisfies DrillSolution });
    } else if (msg.kind === 'preflop') {
      // Shipped grid file or on-demand solve (progress every 10 iterations as [iteration, cap]).
      const svc = await getPreflop();
      postMessage({ id: msg.id, result: await svc.get(msg.game, msg.opener, (it, cap) => postMessage({ id: msg.id, progress: [it, cap] })) });
    } else {
      const key = `${msg.stack}|${msg.iterations}`;
      let result = solved.get(key);
      if (!result) {
        const { m, samplesPerPair } = await getMatrix();
        result = { ...solvePushFold(m, msg.stack, msg.iterations), samplesPerPair };
        solved.set(key, result);
      }
      postMessage({ id: msg.id, result });
    }
  } catch (err) {
    postMessage({ id: msg.id, error: (err as Error).message });
  }
};
