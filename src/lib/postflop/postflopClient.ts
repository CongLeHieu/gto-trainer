// Promise bridge to the postflop worker (postflopWorker.ts). The worker is created on first use and kept for the page.
import { createWorkerClient, RequestOptions, WorkerClient } from '../workerClient';
import type { PostflopRequest, PostflopResponse, SolveResponse } from './postflopWorker';
import type { StreetNodes } from './postflop';
import type { StreetSkews } from './skew';

let client: WorkerClient<PostflopRequest, PostflopResponse> | null = null;

function getClient(): WorkerClient<PostflopRequest, PostflopResponse> {
  return (client ??= createWorkerClient<PostflopRequest, PostflopResponse>(() => new Worker(new URL('./postflopWorker.ts', import.meta.url), { type: 'module' })));
}

/** Solve tokens: counted here, not in the worker, so they stay unique across worker restarts (QA P4-1 R-1). */
let nextToken = 1;

/** Solves in the worker; `onProgress(done, max, entries)` (entries only on the first call, before solving starts). */
export function solvePostflopInWorker(req: Omit<Extract<PostflopRequest, { kind: 'solve' }>, 'kind' | 'token'>, opts?: RequestOptions): Promise<SolveResponse> {
  return getClient().request<SolveResponse>({ kind: 'solve', token: nextToken++, ...req }, opts);
}

/** Strategies of one street of the worker's last solve (`token` from its SolveResponse). */
export function loadStreetInWorker(token: number, root: number): Promise<StreetNodes> {
  return getClient().request<StreetNodes>({ kind: 'street', token, root });
}

/** EV of every action at a node of the worker's last solve, [action][hand] (`PostflopSolve.actionEv`). */
export function loadActionEvInWorker(token: number, node: number, reach: Float64Array, skew?: { player: 0 | 1; skew: StreetSkews }): Promise<Float64Array> {
  return getClient().request<Float64Array>({ kind: 'actionEv', token, node, reach, skew });
}
