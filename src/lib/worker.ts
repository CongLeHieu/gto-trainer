/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { solvePushFold, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';
import type { MultiGame, MultiPushFoldResult, TieEquityMatrix } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';
import type { PreflopGame, PreflopOpenerResult } from './preflop';
import type { PreflopEquities } from './preflopStudy';
import { getMatrix, getTieMatrix } from './matrices';
import { lru } from './lru';

export type WorkerRequest =
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number }
  | ({ id: number; kind: 'icm' } & IcmRequest)
  | { id: number; kind: 'pushfoldMulti'; game: MultiGame }
  | { id: number; kind: 'study'; games: MultiGame[]; node: StudyNode }
  | { id: number; kind: 'drill'; game: MultiGame; nodes: StudyNode[]; count: number; cache: boolean }
  | { id: number; kind: 'preflop'; game: PreflopGame; opener: number };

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
/**
 * Preflop Study (B-42): one opener sub-game, with its solve (or load) time, whether it came from the worker cache and
 * whether it is the shipped grid's solution (B-43) rather than an on-demand solve.
 */
export type PreflopSolution = PreflopOpenerResult & { ms: number; cached: boolean; shipped: boolean; equities: PreflopEquities };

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
/** Preflop opener sub-games (preflopKey), least recently used first; ≈ 0.3 MB each. */
const preflopSolved = lru<string, { res: PreflopOpenerResult; ms: number; shipped: boolean; equities: PreflopEquities }>(32);

interface SolveNeed {
  evs: boolean; target: number; maxIterations?: number; onProgress: (done: number, total: number) => void;
  /** false: do not store the solve (drill spots with random stacks never repeat; QA B-6 F-3). Default true. */
  cache?: boolean;
}

/**
 * The game's solve from the cache when it covers the need — action EVs when needed, and every opening seat within the
 * request's own target (or the same target: a capped solve would only repeat itself) — else a new solve, cached.
 * A tighter solve reused for a looser target is reported against that target (the Push/Fold tab shows its target).
 */
async function multiSolve(m: TieEquityMatrix, game: MultiGame, need: SolveNeed) {
  const { solveMultiPushFold, gameKey } = await import('./pushfoldMulti');
  const key = gameKey(game);
  const hit = multiSolved.get(key);
  if (hit && (hit.res.evs || !need.evs)) {
    if (hit.res.target === need.target) return { ...hit, cached: true };
    if (hit.res.exploitabilityBySeat.every((x) => x <= need.target)) return { res: { ...hit.res, target: need.target, converged: true }, ms: hit.ms, cached: true };
  }
  const t0 = performance.now();
  const res = solveMultiPushFold(m, game, need);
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
      const { res, ms, cached } = await multiSolve(m, msg.game, { evs: false, target: DEFAULT_TARGET, onProgress });
      const { evs: _evs, ...result } = res; // a Study solve's EVs stay in the worker
      postMessage({ id: msg.id, result: { ...result, samplesPerPair, ms, cached } satisfies MultiPushFoldSolution });
    } else if (msg.kind === 'study') {
      const [{ studyReport, STUDY_SOLVE }, { m }] = await Promise.all([import('./study'), getTieMatrix()]);
      const n = msg.games[0]?.stacks.length ?? 0;
      const total = msg.games.length * n;
      const out: StudySolution = [];
      for (const [i, game] of msg.games.entries()) {
        const onProgress = (done: number) => postMessage({ id: msg.id, progress: [i * n + done, total] });
        const { res, ms, cached } = await multiSolve(m, game, { ...STUDY_SOLVE, onProgress });
        out.push({ ...studyReport(m, game, res, msg.node), ms, cached });
      }
      postMessage({ id: msg.id, result: out });
    } else if (msg.kind === 'drill') {
      // Same solve (cache, options) as the Study view: a drill spot studied later is a cache hit, and vice versa.
      // Random-stack spots skip the cache (msg.cache false): they never repeat and would evict Study / Push/Fold solves.
      const [{ studyReport, STUDY_SOLVE, pickDrillNodes }, { m }] = await Promise.all([import('./study'), getTieMatrix()]);
      const onProgress = (done: number, total: number) => postMessage({ id: msg.id, progress: [done, total] });
      const { res, ms, cached } = await multiSolve(m, msg.game, { ...STUDY_SOLVE, onProgress, cache: msg.cache });
      const rs = pickDrillNodes(msg.nodes, (node) => studyReport(m, msg.game, res, node), msg.count);
      postMessage({ id: msg.id, result: rs.map((r) => ({ ...r, ms, cached })) satisfies DrillSolution });
    } else if (msg.kind === 'preflop') {
      // Own chunk (preflop.ts); lookup order (PREFLOP.md §8): worker cache → shipped grid file (B-43) → solve on demand,
      // with progress every 10 iterations as [iteration, cap].
      // The shipped file is fetched in parallel with the solver chunks and the matrices. A failure (offline, redeploy,
      // stale file) falls back to solving; the next request tries again.
      const t0 = performance.now();
      const shippedP = import('./shippedPreflop').then(async (l) => {
        const s = await l.fetchShippedPreflop(msg.game, msg.opener);
        return s && { s, evaluate: l.evaluateShipped };
      }).catch((e: Error) => { console.warn('shipped preflop grid not used:', e.message); return null; });
      const [{ solvePreflopOpener, preflopKey }, { preflopEquities }, { m }] = await Promise.all([import('./preflop'), import('./preflopStudy'), getTieMatrix()]);
      const key = preflopKey(msg.game, msg.opener);
      let hit = preflopSolved.get(key);
      const cached = !!hit;
      if (!hit) {
        const sh = await shippedP;
        const t = sh ? t0 : performance.now(); // shipped: time to fetch + evaluate; else the solve time
        const res = sh ? sh.evaluate(m, msg.game, msg.opener, sh.s)
          : solvePreflopOpener(m, msg.game, msg.opener, { onProgress: (it, cap) => postMessage({ id: msg.id, progress: [it, cap] }) });
        preflopSolved.set(key, (hit = { res, ms: performance.now() - t, shipped: !!sh, equities: preflopEquities(m, res) }));
      }
      postMessage({ id: msg.id, result: { ...hit.res, ms: hit.ms, cached, shipped: hit.shipped, equities: hit.equities } satisfies PreflopSolution });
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
