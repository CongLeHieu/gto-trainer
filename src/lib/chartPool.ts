// On-demand Nash charts (QA B-4 F-1 / F-2 / F-3): a pool of dedicated chart workers (chartWorker.ts) solves the grid
// stacks of one setup in parallel, each worker taking the next unsolved stack (interleaved: cheap and expensive stacks
// spread evenly). The pool is separate from the interactive worker (compute.ts), lives only while a chart is being
// computed, and cancelling terminates only its own workers. The chart is the same as a sequential build (same solves).
import { CHART_GRID, chartFromSolves, ChartSetup, NashChart } from './nashChart';
import type { MultiMargins } from './pushfoldMulti';

/** Chart workers: 2..4, one core left for the page and the interactive worker. */
export const chartPoolSize = (cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 0): number =>
  Math.max(2, Math.min(4, (cores || 2) - 1));

export interface ChartComputeOptions {
  /** After each solved stack: done of total. */
  onProgress?: (done: number, total: number) => void;
  /** Aborting terminates the chart workers; the promise rejects with the signal's reason. */
  signal?: AbortSignal;
}

/** Computes a setup's chart over CHART_GRID in the chart worker pool. */
export function computeChart(setup: ChartSetup, { onProgress, signal }: ChartComputeOptions = {}): Promise<NashChart> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const grid = CHART_GRID;
  const solves: MultiMargins[] = new Array(grid.length);
  const workers: Worker[] = [];
  let next = 0;
  let done = 0;
  return new Promise<NashChart>((resolve, reject) => {
    let over = false;
    const finish = (err?: unknown) => {
      if (over) return;
      over = true;
      workers.forEach((w) => w.terminate());
      signal?.removeEventListener('abort', onAbort);
      if (err !== undefined) reject(err instanceof Error ? err : new Error(String(err)));
      else resolve(chartFromSolves(setup, grid, solves));
    };
    const onAbort = () => finish(signal!.reason ?? new Error('aborted'));
    signal?.addEventListener('abort', onAbort, { once: true });
    const feed = (w: Worker) => {
      if (next < grid.length) {
        const g = next++;
        w.postMessage({ id: g, setup, stack: grid[g] });
      }
    };
    for (let i = 0; i < Math.min(chartPoolSize(), grid.length) && !over; i++) {
      let w: Worker;
      try {
        w = new Worker(new URL('./chartWorker.ts', import.meta.url), { type: 'module' });
      } catch (e) {
        finish(e); // terminates the workers already started
        return;
      }
      w.onmessage = (e: MessageEvent<{ id: number; result?: MultiMargins; error?: string }>) => {
        if (over) return;
        const { id, result, error } = e.data;
        if (error !== undefined || !result) { finish(new Error(error || 'không rõ nguyên nhân')); return; }
        solves[id] = result;
        done++;
        onProgress?.(done, grid.length);
        if (done === grid.length) finish();
        else feed(w);
      };
      w.onerror = (e) => {
        e.preventDefault();
        finish(new Error(`Worker lỗi: ${e.message || 'không tải/chạy được Web Worker'}`));
      };
      w.onmessageerror = () => finish(new Error('Worker lỗi: không đọc được dữ liệu trả về'));
      workers.push(w);
      feed(w);
    }
  });
}
