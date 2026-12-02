/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { solvePushFold, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';
import type { MultiGame, MultiPushFoldResult, TieEquityMatrix } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';
import { getMatrix, getTieMatrix } from './matrices';
import { lru } from './lru';

export type WorkerRequest =
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number }
  | ({ id: number; kind: 'icm' } & IcmRequest)
  | { id: number; kind: 'pushfoldMulti'; game: MultiGame }
  | { id: number; kind: 'study'; games: MultiGame[]; node: StudyNode }
  | { id: number; kind: 'drill'; game: MultiGame; nodes: StudyNode[] };

/** Push/fold result plus the Monte Carlo sample count of the equity matrix it was solved on. */
export type PushFoldSolution = PushFoldResult & { samplesPerPair: number };
/** `ms`: time of the solve that produced it; `cached`: this answer came from the worker cache (no new solve). */
export type MultiPushFoldSolution = MultiPushFoldResult & { samplesPerPair: number; ms: number; cached?: boolean };
/** Study view (B-5): the node's report per game (same order as the request), with its solve time / cache flag. */
export type StudySolution = (StudyReport & { ms: number; cached: boolean })[];
/** Drill (B-6): the report of the first candidate node with a real decision (drill.ts pickDrillNode), or null if none. */
export type DrillSolution = (StudyReport & { ms: number; cached: boolean }) | null;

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

interface SolveNeed { evs: boolean; target: number; maxIterations?: number; onProgress: (done: number, total: number) => void }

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
  multiSolved.set(key, entry);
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
      const [{ studyReport, STUDY_SOLVE }, { pickDrillNode }, { m }] = await Promise.all([import('./study'), import('./drill'), getTieMatrix()]);
      const onProgress = (done: number, total: number) => postMessage({ id: msg.id, progress: [done, total] });
      const { res, ms, cached } = await multiSolve(m, msg.game, { ...STUDY_SOLVE, onProgress });
      const r = pickDrillNode(msg.nodes, (node) => studyReport(m, msg.game, res, node));
      postMessage({ id: msg.id, result: (r && { ...r, ms, cached }) satisfies DrillSolution });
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
