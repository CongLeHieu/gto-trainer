// On-demand Nash charts (QA B-4 F-1 / F-2 / F-3): a pool of dedicated chart workers (chartWorker.ts) solves the grid
// stacks of one setup in parallel, each worker taking the next unsolved stack (interleaved: cheap and expensive stacks
// spread evenly). The pool is separate from the interactive worker (compute.ts) and cancelling terminates only its own
// workers. After a chart the pool stays up for POOL_IDLE_MS (the next chart reuses the workers and their tie matrix),
// then it is terminated. The chart is the same as a sequential build (same solves).
import { CHART_GRID, chartFromSolves, ChartSetup, NashChart } from './nashChart';
import type { ChartStackRequest, ChartStackResponse } from './chartWorker';
import { createWorkerClient, RequestOptions, toError, WorkerClient } from './workerClient';

/** Chart workers: 2..4, one core left for the page and the interactive worker. */
export const chartPoolSize = (cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 0): number =>
  Math.max(2, Math.min(4, (cores || 2) - 1));

/** An idle pool is terminated after this long. */
const POOL_IDLE_MS = 30_000;

type ChartClient = WorkerClient<ChartStackRequest, ChartStackResponse>;
let pool: ChartClient[] | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
/** Charts being computed (the idle timer only runs when none is). */
let active = 0;

const stopPool = (reason?: unknown) => {
  clearTimeout(idleTimer);
  pool?.forEach((c) => c.terminate(reason));
  pool = null;
};

const getPool = (): ChartClient[] => {
  clearTimeout(idleTimer);
  return (pool ??= Array.from({ length: chartPoolSize() }, () =>
    createWorkerClient<ChartStackRequest, ChartStackResponse>(() => new Worker(new URL('./chartWorker.ts', import.meta.url), { type: 'module' }))));
};

/**
 * Computes a setup's chart over CHART_GRID in the chart worker pool. `onProgress` after each solved stack; aborting
 * `signal` terminates the chart workers and the promise rejects with the signal's reason.
 */
export async function computeChart(setup: ChartSetup, { onProgress, signal }: RequestOptions = {}): Promise<NashChart> {
  if (signal?.aborted) throw signal.reason;
  const grid = CHART_GRID;
  const solves: ChartStackResponse[] = new Array(grid.length);
  let next = 0;
  let done = 0;
  const feed = async (c: ChartClient) => {
    while (next < grid.length) {
      const g = next++;
      solves[g] = await c.request({ setup, stack: grid[g] }, { signal });
      onProgress?.(++done, grid.length);
    }
  };
  active++;
  try {
    await Promise.all(getPool().map(feed));
  } catch (e) {
    // Abort or a failed solve: stop every worker (the other feeds then reject and end).
    const err = signal?.aborted ? signal.reason : toError(e);
    stopPool(err);
    throw err;
  } finally {
    if (--active === 0 && pool) idleTimer = setTimeout(stopPool, POOL_IDLE_MS);
  }
  return chartFromSolves(setup, grid, solves);
}
