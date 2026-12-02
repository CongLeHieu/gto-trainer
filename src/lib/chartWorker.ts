/// <reference lib="webworker" />
// Nash chart worker (QA B-4 F-1): solves ONE grid stack of a chart setup per request and returns its EV margins.
// Several of these run in parallel (chartPool.ts), separate from the interactive worker (worker.ts), so equity / ICM /
// solver requests are never queued behind a chart, and cancelling a chart only terminates these workers. The tie
// matrix is built once per worker (matrices.ts) and reused while the pool is kept alive.
import { getTieMatrix } from './matrices';
import { chartStackSolve, ChartSetup } from './nashChart';
import type { MultiMargins } from './pushfoldMulti';
import type { WorkerReply } from './workerClient';

export interface ChartStackRequest { setup: ChartSetup; stack: number }
export type ChartStackResponse = MultiMargins;

self.onmessage = async (e: MessageEvent<ChartStackRequest & { id: number }>) => {
  const { id, setup, stack } = e.data;
  try {
    const { m } = await getTieMatrix();
    const result = chartStackSolve(m, setup, stack);
    // Transfer the margin arrays instead of copying them (the empty j ≤ k entries have nothing to transfer).
    const buffers = [...result.push, ...result.call.flat()].filter((a) => a.length).map((a) => a.buffer);
    postMessage({ id, result } satisfies WorkerReply<ChartStackResponse>, buffers);
  } catch (err) {
    postMessage({ id, error: (err as Error).message } satisfies WorkerReply<ChartStackResponse>);
  }
};
