/// <reference lib="webworker" />
// ICM helper worker (DRILL-1 B-22): evaluates a share of a push/fold solve's ICM payoff table for the interactive
// worker's pool (icmPool.ts), which spawns it as a nested worker. Imports only icm.ts.
import { IcmPartRequest, IcmPartResponse, icmPartEquity } from './icm';
import type { WorkerReply } from './workerClient';

self.onmessage = (e: MessageEvent<IcmPartRequest & { id: number }>) => {
  const { id, ...req } = e.data;
  try {
    postMessage({ id, result: icmPartEquity(req) } satisfies WorkerReply<IcmPartResponse>);
  } catch (err) {
    postMessage({ id, error: (err as Error).message } satisfies WorkerReply<IcmPartResponse>);
  }
};
