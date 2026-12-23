/// <reference lib="webworker" />
// Dedicated worker for the postflop solver prototype: compiles the WASM module once, then solves one turn / river spot
// per request, posting progress (iterations done / max) as it goes. Separate from the interactive worker (worker.ts) so
// a postflop solve never queues equity / ICM / drill requests; cancelling terminates only this worker.
// The last solve stays alive (its strategies live in WASM memory) so the page can load one river street at a time:
// a turn tree holds 48 rivers, far too many strategies to post at once.
import wasmUrl from './solver.wasm?url';
import { PostflopConfig, PostflopEngine, PostflopSolution, PostflopSolve, runSolve, StreetStrategies } from './postflop';
import type { WorkerReply } from '../workerClient';
import { lazy } from '../lru';

export type PostflopRequest =
  | { kind: 'solve'; config: PostflopConfig; maxIterations: number; targetExploitability: number; maxMs: number }
  /** Strategies of the street starting at `root` of the solve `token` (the last one this worker ran). */
  | { kind: 'street'; token: number; root: number };
export type SolveResponse = PostflopSolution & { ms: number; board: number[]; pot: number; token: number };
export type PostflopResponse = SolveResponse | StreetStrategies;

const getModule = lazy(() => WebAssembly.compileStreaming(fetch(wasmUrl)));
/** One instance, replaced after a wasm trap (QA P4-0 R-3): a trapped instance may hold leaked memory. */
let engine: PostflopEngine | null = null;
let current: { token: number; solve: PostflopSolve } | null = null;
let nextToken = 1;

function handle(req: PostflopRequest, onProgress: (done: number, total: number) => void): Promise<PostflopResponse> | PostflopResponse {
  if (req.kind === 'street') {
    if (current?.token !== req.token) throw new Error('Lời giải này không còn trong bộ nhớ: hãy bấm Giải lại');
    return current.solve.street(req.root);
  }
  return (async () => {
    const eng = (engine ??= new PostflopEngine(await getModule()));
    // free the previous solve before allocating the next one (wasm memory never shrinks)
    current?.solve.dispose();
    current = null;
    const t0 = performance.now();
    const solve = eng.create(req.config);
    try {
      runSolve(solve, { ...req, step: 25, onProgress: (done) => onProgress(done, req.maxIterations) });
      const sol = solve.result();
      current = { token: nextToken++, solve };
      return { ...sol, ms: performance.now() - t0, board: req.config.board, pot: req.config.pot, token: current.token };
    } catch (err) {
      solve.dispose();
      throw err;
    }
  })();
}

self.onmessage = async (e: MessageEvent<PostflopRequest & { id: number }>) => {
  const { id } = e.data;
  try {
    const result = await handle(e.data, (done, total) => postMessage({ id, progress: [done, total] } satisfies WorkerReply<PostflopResponse>));
    postMessage({ id, result } satisfies WorkerReply<PostflopResponse>);
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) {
      engine = null;
      current = null;
    }
    postMessage({ id, error: (err as Error).message } satisfies WorkerReply<PostflopResponse>);
  }
};
