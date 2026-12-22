// Promise bridge to the postflop worker (postflopWorker.ts). The worker is created on first use and kept for the page.
import { createWorkerClient, RequestOptions, WorkerClient } from '../workerClient';
import type { RiverRequest, RiverResponse } from './postflopWorker';

let client: WorkerClient<RiverRequest, RiverResponse> | null = null;

export function solveRiverInWorker(req: RiverRequest, opts?: RequestOptions): Promise<RiverResponse> {
  client ??= createWorkerClient<RiverRequest, RiverResponse>(() => new Worker(new URL('./postflopWorker.ts', import.meta.url), { type: 'module' }));
  return client.request(req, opts);
}
