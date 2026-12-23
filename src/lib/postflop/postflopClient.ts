// Promise bridge to the postflop worker (postflopWorker.ts). The worker is created on first use and kept for the page.
import { createWorkerClient, RequestOptions, WorkerClient } from '../workerClient';
import type { PostflopRequest, PostflopResponse, SolveResponse } from './postflopWorker';
import type { StreetStrategies } from './postflop';

let client: WorkerClient<PostflopRequest, PostflopResponse> | null = null;

function getClient(): WorkerClient<PostflopRequest, PostflopResponse> {
  return (client ??= createWorkerClient<PostflopRequest, PostflopResponse>(() => new Worker(new URL('./postflopWorker.ts', import.meta.url), { type: 'module' })));
}

export function solvePostflopInWorker(req: Omit<Extract<PostflopRequest, { kind: 'solve' }>, 'kind'>, opts?: RequestOptions): Promise<SolveResponse> {
  return getClient().request<SolveResponse>({ kind: 'solve', ...req }, opts);
}

/** Strategies of one street of the worker's last solve (`token` from its SolveResponse). */
export function loadStreetInWorker(token: number, root: number): Promise<StreetStrategies> {
  return getClient().request<StreetStrategies>({ kind: 'street', token, root });
}
