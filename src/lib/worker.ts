/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { loadEquityMatrix, solvePushFold, EquityMatrix, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';
import type { MultiGame, MultiPushFoldResult } from './pushfoldMulti';
import { lazy, lru } from './lru';

export type WorkerRequest =
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number }
  | ({ id: number; kind: 'icm' } & IcmRequest)
  | { id: number; kind: 'pushfoldMulti'; game: MultiGame };

/** Push/fold result plus the Monte Carlo sample count of the equity matrix it was solved on. */
export type PushFoldSolution = PushFoldResult & { samplesPerPair: number };
/** `ms`: time of the solve that produced it; `cached`: this answer came from the worker cache (no new solve). */
export type MultiPushFoldSolution = MultiPushFoldResult & { samplesPerPair: number; ms: number; cached?: boolean };

// Lazy chunks, loaded on the first request that needs them. Aborting a request (compute.ts) terminates this worker and
// starts a fresh one: the chunks and every cache below are then lost (results are the same, the next solve is slower).
// The ~85 KB matrix JSON is only fetched on the first push/fold request.
const getMatrix = lazy(() =>
  import('./equity-matrix.json').then(({ default: d }) => ({ m: loadEquityMatrix(d), samplesPerPair: d.samplesPerPair })));
// Multiway solver: the matrix plus the tie probabilities (a tie splits the pot), own ~20 KB gz chunk. One object, so the
// solver's per-matrix tables are built once.
const getTieMatrix = lazy(() =>
  Promise.all([getMatrix(), import('./equity-ties.json'), import('./pushfoldMulti')])
    .then(([{ m, samplesPerPair }, ties, { withTies }]) => ({ m: withTies(m, ties.default), samplesPerPair })));
const solved = new Map<string, PushFoldSolution>(); // key: `${stack}|${iterations}`
/** Multiway solutions by game (gameKey: payouts hashed), least recently used first. */
const multiSolved = lru<string, MultiPushFoldSolution>(24);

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
      const hit = !!result;
      if (!result) {
        const { m, samplesPerPair } = await getTieMatrix();
        const t0 = performance.now();
        const r = solveMultiPushFold(m, msg.game, {
          onProgress: (done, total) => postMessage({ id: msg.id, progress: [done, total] }),
        });
        result = { ...r, samplesPerPair, ms: performance.now() - t0 };
        multiSolved.set(key, result);
      }
      postMessage({ id: msg.id, result: { ...result, cached: hit } });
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
