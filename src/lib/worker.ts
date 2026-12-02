/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { loadEquityMatrix, solvePushFold, EquityMatrix, PushFoldResult } from './pushfold';
import type { IcmRequest } from './icm';

export type WorkerRequest =
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number }
  | ({ id: number; kind: 'icm' } & IcmRequest);

/** Push/fold result plus the Monte Carlo sample count of the equity matrix it was solved on. */
export type PushFoldSolution = PushFoldResult & { samplesPerPair: number };

// The ~85 KB matrix JSON is only fetched on the first push/fold request.
let matrix: Promise<{ m: EquityMatrix; samplesPerPair: number }> | null = null;
const getMatrix = () =>
  (matrix ??= import('./equity-matrix.json').then(
    ({ default: d }) => ({ m: loadEquityMatrix(d), samplesPerPair: d.samplesPerPair }),
    (err) => { matrix = null; throw err; }, // allow a retry after a failed chunk load
  ));
const solved = new Map<string, PushFoldSolution>(); // key: `${stack}|${iterations}`

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.kind === 'equity') {
      postMessage({ id: msg.id, result: calcEquity(msg.players, msg.board, msg.dead, msg.samples) });
    } else if (msg.kind === 'icm') {
      const { icmReport } = await import('./icm'); // own chunk: only loaded by the ICM tab
      postMessage({ id: msg.id, result: icmReport(msg) });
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
