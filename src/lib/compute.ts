import type { WorkerRequest } from './worker';

type Distributive<T> = T extends unknown ? Omit<T, 'id'> : never;
type Req = Distributive<WorkerRequest>;

/** Progress of a long request: `done` of `total` steps (the worker posts { id, progress: [done, total] }). */
export type OnProgress = (done: number, total: number) => void;

interface Pending { req: Req; resolve: (v: any) => void; reject: (e: Error) => void; onProgress?: OnProgress }

let worker: Worker;
let nextId = 1;
const pending = new Map<number, Pending>();

/** Fail every pending request instead of leaving the UI waiting forever (load error, crash, OOM…). */
function failAll(message: string) {
  for (const p of pending.values()) p.reject(new Error(message));
  pending.clear();
}

function start() {
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const { id, result, error, progress } = e.data;
    const p = pending.get(id);
    if (!p) return;
    if (progress) { p.onProgress?.(progress[0], progress[1]); return; }
    pending.delete(id);
    if (error) p.reject(new Error(error));
    else p.resolve(result);
  };
  worker.onerror = (e) => {
    e.preventDefault();
    failAll(`Worker lỗi: ${e.message || 'không tải/chạy được Web Worker'}`);
  };
  worker.onmessageerror = () => failAll('Worker lỗi: không đọc được dữ liệu trả về');
}
start();

/**
 * Really stops request `id` (QA B-3 F-2): the worker computes synchronously, so it is terminated and a fresh one is
 * started (its lazy chunks and caches are lost, see worker.ts); the request rejects with `reason` and every other pending
 * request is sent again to the new worker (the results are the same).
 */
function abort(id: number, reason: unknown) {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  worker.terminate();
  start();
  for (const [pid, q] of pending) worker.postMessage({ ...q.req, id: pid });
  p.reject(reason instanceof Error ? reason : new Error(String(reason)));
}

export interface ComputeOptions {
  onProgress?: OnProgress;
  /** Aborting stops the request in the worker (see `abort`); the promise rejects with the signal's reason. */
  signal?: AbortSignal;
}

/** Run heavy poker math off the main thread. */
export function compute<T>(req: Req, { onProgress, signal }: ComputeOptions = {}): Promise<T> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  const id = nextId++;
  const onAbort = () => abort(id, signal!.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { req, resolve, reject, onProgress });
    worker.postMessage({ ...req, id });
  }).finally(() => signal?.removeEventListener('abort', onAbort));
}

export type ComputeOutcome<T> = { result: T; error?: undefined } | { result?: undefined; error: string };

interface Channel { busy: boolean; latest: number; next: (() => void) | null }
const channels = new Map<string, Channel>();
let lastToken = 0;

/**
 * Latest-only requests on a channel (e.g. live recomputation while the user types): at most one request is in flight
 * per channel; a call made while one is running waits and replaces any request still waiting; `onDone` is only called
 * for the channel's latest call, results of superseded calls are dropped. Returns a cancel function (drops the result
 * of this call, or removes it if it is still waiting). Aborting `signal` cancels the call AND stops it in the worker if
 * it is running. `onProgress` is only called while this call is the channel's latest.
 */
export function computeLatest<T>(
  channel: string, req: Req, onDone: (r: ComputeOutcome<T>) => void, { onProgress, signal }: ComputeOptions = {},
): () => void {
  const ch = channels.get(channel) ?? { busy: false, latest: 0, next: null };
  channels.set(channel, ch);
  const token = ++lastToken;
  ch.latest = token;
  const cancel = () => {
    if (ch.latest === token) ch.latest = 0;
    if (ch.next === run) ch.next = null;
  };
  const run = () => {
    ch.busy = true;
    compute<T>(req, { onProgress: onProgress && ((d, t) => { if (ch.latest === token) onProgress(d, t); }), signal })
      .then((result): ComputeOutcome<T> => ({ result }), (e): ComputeOutcome<T> => ({ error: (e as Error).message }))
      .then((r) => {
        ch.busy = false;
        if (ch.latest === token) onDone(r);
        const next = ch.next;
        ch.next = null;
        next?.();
      });
  };
  // Cancel first: the abort's rejection then never reaches onDone.
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  else if (ch.busy) ch.next = run;
  else run();
  return cancel;
}
