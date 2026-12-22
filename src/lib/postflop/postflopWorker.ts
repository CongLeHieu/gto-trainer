/// <reference lib="webworker" />
// Dedicated worker for the postflop solver prototype: compiles the WASM module once, then solves one river spot per
// request, posting progress (iterations done / max) as it goes. Separate from the interactive worker (worker.ts) so a
// postflop solve never queues equity / ICM / drill requests; cancelling terminates only this worker.
import wasmUrl from './solver.wasm?url';
import { PostflopEngine, RiverConfig, RiverSolution, solveRiver } from './postflop';
import type { WorkerReply } from '../workerClient';
import { lazy } from '../lru';

export interface RiverRequest { config: RiverConfig; maxIterations: number; targetExploitability: number }
export type RiverResponse = RiverSolution & { ms: number; board: number[]; pot: number };

const getEngine = lazy(() => WebAssembly.compileStreaming(fetch(wasmUrl)).then((m) => new PostflopEngine(m)));

self.onmessage = async (e: MessageEvent<RiverRequest & { id: number }>) => {
  const { id, config, maxIterations, targetExploitability } = e.data;
  try {
    const eng = await getEngine();
    const t0 = performance.now();
    const sol = solveRiver(eng, config, {
      maxIterations,
      targetExploitability,
      step: 25,
      onProgress: (done) => postMessage({ id, progress: [done, maxIterations] } satisfies WorkerReply<RiverResponse>),
    });
    const result: RiverResponse = { ...sol, ms: performance.now() - t0, board: config.board, pot: config.pot };
    postMessage({ id, result } satisfies WorkerReply<RiverResponse>);
  } catch (err) {
    postMessage({ id, error: (err as Error).message } satisfies WorkerReply<RiverResponse>);
  }
};
