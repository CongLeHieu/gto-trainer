/// <reference lib="webworker" />
// Nash chart worker (QA B-4 F-1): solves ONE grid stack of a chart setup per request and returns its EV margins.
// Several of these run in parallel (chartPool.ts), separate from the interactive worker (worker.ts), so equity / ICM /
// solver requests are never queued behind a chart, and cancelling a chart only terminates these workers.
import { getTieMatrix } from './matrices';
import { chartStackSolve, ChartSetup } from './nashChart';

export interface ChartStackRequest { id: number; setup: ChartSetup; stack: number }

self.onmessage = async (e: MessageEvent<ChartStackRequest>) => {
  const { id, setup, stack } = e.data;
  try {
    const { m } = await getTieMatrix();
    postMessage({ id, result: chartStackSolve(m, setup, stack) });
  } catch (err) {
    postMessage({ id, error: (err as Error).message });
  }
};
