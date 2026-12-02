/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { solvePushFold, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';
import type { MultiGame, MultiPushFoldResult } from './pushfoldMulti';
import type { StudyNode, StudyReport } from './study';
import { getMatrix, getTieMatrix } from './matrices';
import { lru } from './lru';

export type WorkerRequest =
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number }
  | ({ id: number; kind: 'icm' } & IcmRequest)
  | { id: number; kind: 'pushfoldMulti'; game: MultiGame }
  | { id: number; kind: 'study'; games: MultiGame[]; node: StudyNode };

/** Push/fold result plus the Monte Carlo sample count of the equity matrix it was solved on. */
export type PushFoldSolution = PushFoldResult & { samplesPerPair: number };
/** `ms`: time of the solve that produced it; `cached`: this answer came from the worker cache (no new solve). */
export type MultiPushFoldSolution = MultiPushFoldResult & { samplesPerPair: number; ms: number; cached?: boolean };
/** Study view (B-5): the node's report per game (same order as the request), with its solve time / cache flag. */
export type StudySolution = (StudyReport & { ms: number; cached: boolean })[];

// Lazy chunks (matrices.ts), loaded on the first request that needs them. Aborting a request (compute.ts) terminates
// this worker and starts a fresh one: the chunks and every cache below are then lost (results are the same, the next
// solve is slower). Nash charts are computed by their own worker pool (chartPool.ts), never here (QA B-4 F-1).
const solved = new Map<string, PushFoldSolution>(); // key: `${stack}|${iterations}`
/** Multiway solutions by game (gameKey: payouts hashed), least recently used first. */
const multiSolved = lru<string, MultiPushFoldSolution>(24);
/**
 * Study view: solutions with action EVs (every node of the game), by gameKey. Also serves 'pushfoldMulti' requests for
 * the same game (F-5). Node reports read a per-solve cache of bubble factors / chip values (study.ts).
 */
const studySolved = lru<string, { res: MultiPushFoldResult; ms: number }>(8);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.kind === 'equity') {
      postMessage({ id: msg.id, result: calcEquity(msg.players, msg.board, msg.dead, msg.samples) });
    } else if (msg.kind === 'icm') {
      const { icmReport } = await import('./icm'); // own chunk: only loaded by the ICM tab
      postMessage({ id: msg.id, result: icmReport(msg) });
    } else if (msg.kind === 'pushfoldMulti') {
      const { solveMultiPushFold, gameKey } = await import('./pushfoldMulti');
      const key = gameKey(msg.game);
      let result = multiSolved.get(key);
      let hit = !!result;
      const cachedStudy = result ? undefined : studySolved.get(key);
      // Only reuse a Study solve that converged: otherwise the Push/Fold tab would report its tighter target as "CHƯA đạt".
      const study = cachedStudy?.res.converged ? cachedStudy : undefined;
      if (study) {
        // The Study view solved this game already (with EVs, tighter target: a superset; QA B-5 F-5). EVs not posted.
        const { samplesPerPair } = await getTieMatrix();
        const { evs: _evs, ...res } = study.res;
        result = { ...res, samplesPerPair, ms: study.ms };
        multiSolved.set(key, result);
        hit = true;
      } else if (!result) {
        const { m, samplesPerPair } = await getTieMatrix();
        const t0 = performance.now();
        const r = solveMultiPushFold(m, msg.game, {
          onProgress: (done, total) => postMessage({ id: msg.id, progress: [done, total] }),
        });
        result = { ...r, samplesPerPair, ms: performance.now() - t0 };
        multiSolved.set(key, result);
      }
      postMessage({ id: msg.id, result: { ...result, cached: hit } });
    } else if (msg.kind === 'study') {
      const [{ solveMultiPushFold, gameKey }, { studyReport, STUDY_SOLVE }, { m }] = await Promise.all([import('./pushfoldMulti'), import('./study'), getTieMatrix()]);
      const n = msg.games[0]?.stacks.length ?? 0;
      const total = msg.games.length * n;
      const out: StudySolution = [];
      for (const [i, game] of msg.games.entries()) {
        const key = gameKey(game);
        let hit = studySolved.get(key);
        const cached = !!hit;
        if (!hit) {
          const t0 = performance.now();
          const res = solveMultiPushFold(m, game, {
            ...STUDY_SOLVE,
            onProgress: (done) => postMessage({ id: msg.id, progress: [i * n + done, total] }),
          });
          hit = { res, ms: performance.now() - t0 };
          studySolved.set(key, hit);
        }
        out.push({ ...studyReport(m, game, hit.res, msg.node), ms: hit.ms, cached });
      }
      postMessage({ id: msg.id, result: out });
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
