/// <reference lib="webworker" />
import { calcEquity, Player } from './equity';
import { buildEquityMatrix, solvePushFold, EquityMatrix } from './pushfold';

let matrix: EquityMatrix | null = null;

export type WorkerRequest =
  | { id: number; kind: 'equity'; players: Player[]; board: number[]; dead: number[]; samples: number }
  | { id: number; kind: 'pushfold'; stack: number; iterations: number };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.kind === 'equity') {
      const result = calcEquity(msg.players, msg.board, msg.dead, msg.samples);
      postMessage({ id: msg.id, result });
    } else {
      if (!matrix) {
        matrix = buildEquityMatrix(400, (p) => postMessage({ id: msg.id, progress: p }));
      }
      postMessage({ id: msg.id, result: solvePushFold(matrix, msg.stack, msg.iterations) });
    }
  } catch (err) {
    postMessage({ id: msg.id, error: (err as Error).message });
  }
};
