/// <reference lib="webworker" />
// Dedicated worker for the postflop solver prototype: compiles the WASM module once, then solves one flop / turn / river spot
// per request, posting progress (iterations done / max) as it goes. Separate from the interactive worker (worker.ts) so
// a postflop solve never queues equity / ICM / drill requests; cancelling terminates only this worker.
// The last solve stays alive (its strategies live in WASM memory) so the page can load one street at a time:
// a turn tree holds 48 rivers and a flop tree over 2,000, far too many strategies to post at once.
import wasmUrl from './solver.wasm?url';
import { PostflopConfig, PostflopEngine, PostflopSolution, PostflopSolve, runSolve, StreetNodes, streetOf } from './postflop';
import type { StreetSkews } from './skew';
import { SOLVE_LIMITS } from './spot';
import type { WorkerReply } from '../workerClient';
import { lazy } from '../lru';

export type PostflopRequest =
  /**
   * `token` names the solve for later street requests. The client generates it, so it stays unique when the worker is
   * terminated (abort) and a fresh one starts (QA P4-1 R-1: per-worker counters restarted at 1, so an old solution's
   * street request could be answered from a newer solve).
   */
  | { kind: 'solve'; token: number; config: PostflopConfig; maxIterations: number; targetExploitability: number; maxMs: number }
  /** Strategies of the street starting at `root` of the solve `token` (the last one this worker ran). */
  | { kind: 'street'; token: number; root: number }
  /** EV of every action at `node` of the solve `token`, against the opponent's reach there (PostflopSolve.actionEv). */
  | { kind: 'actionEv'; token: number; node: number; reach: Float64Array; skew?: { player: 0 | 1; skew: StreetSkews } };
export type SolveResponse = PostflopSolution & { ms: number; board: number[]; pot: number; stack: number; token: number };
export type PostflopResponse = SolveResponse | StreetNodes | Float64Array;

const getModule = lazy(() => WebAssembly.compileStreaming(fetch(wasmUrl)));
/** One instance, replaced after a wasm trap (QA P4-0 R-3): a trapped instance may hold leaked memory. */
let engine: PostflopEngine | null = null;
const MAX_REUSED_BYTES = 256 * 2 ** 20;
let current: { token: number; solve: PostflopSolve } | null = null;

/** Progress: iterations done of the maximum; the first message (0 done) also carries the tree's strategy entries. */
function handle(req: PostflopRequest, onProgress: (done: number, total: number, entries?: number) => void): Promise<PostflopResponse> | PostflopResponse {
  if (req.kind !== 'solve') {
    if (current?.token !== req.token) throw new Error('Lời giải này không còn trong bộ nhớ: hãy bấm Giải lại');
    return req.kind === 'street' ? current.solve.street(req.root) : current.solve.actionEv(req.node, req.reach, req.skew);
  }
  return (async () => {
    const module = await getModule();
    // memory never shrinks and fragments over solves (QA P4-2 perf): start afresh after a big one
    const eng = engine && engine.memoryBytes() < MAX_REUSED_BYTES ? engine : new PostflopEngine(module);
    const t0 = performance.now();
    // create first: a config the engine refuses (empty range, tree too large…) leaves the previous solve, still on
    // screen, usable (QA P4-1 R-3); create only builds the tree, the solver buffers are allocated by the first run,
    // after the previous solve is freed, so two solves' buffers never coexist (wasm memory never shrinks)
    const solve = eng.create(req.config);
    current?.solve.dispose();
    current = null;
    engine = eng;
    try {
      onProgress(0, req.maxIterations, solve.entries());
      runSolve(solve, { ...req, step: SOLVE_LIMITS[streetOf(req.config.board)].step, onSlice: (done) => onProgress(done, req.maxIterations) });
      const sol = solve.result();
      current = { token: req.token, solve };
      return { ...sol, ms: performance.now() - t0, board: req.config.board, pot: req.config.pot, stack: req.config.stack, token: req.token };
    } catch (err) {
      solve.dispose();
      throw err;
    }
  })();
}

self.onmessage = async (e: MessageEvent<PostflopRequest & { id: number }>) => {
  const { id } = e.data;
  try {
    const result = await handle(e.data, (done, total, entries) =>
      postMessage({ id, progress: entries === undefined ? [done, total] : [done, total, entries] } satisfies WorkerReply<PostflopResponse>));
    postMessage({ id, result } satisfies WorkerReply<PostflopResponse>);
  } catch (err) {
    if (err instanceof WebAssembly.RuntimeError) {
      engine = null;
      current = null;
    }
    postMessage({ id, error: (err as Error).message } satisfies WorkerReply<PostflopResponse>);
  }
};
