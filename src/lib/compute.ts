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

/** Message of the error a request rejects with when it is aborted. */
export const ABORTED = 'Đã huỷ';

/**
 * Really stops request `id` (QA B-3 F-2): the worker computes synchronously, so it is terminated and a fresh one is
 * started; the request rejects with ABORTED and every other pending request is sent again to the new worker (its
 * caches are lost, the results are the same).
 */
function abort(id: number) {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  worker.terminate();
  start();
  for (const [pid, q] of pending) worker.postMessage({ ...q.req, id: pid });
  p.reject(new Error(ABORTED));
}

function send<T>(req: Req, onProgress?: OnProgress): { id: number; promise: Promise<T> } {
  const id = nextId++;
  const promise = new Promise<T>((resolve, reject) => {
    pending.set(id, { req, resolve, reject, onProgress });
    worker.postMessage({ ...req, id });
  });
  return { id, promise };
}

/** Run heavy poker math off the main thread. */
export function compute<T>(req: Req, onProgress?: OnProgress): Promise<T> {
  return send<T>(req, onProgress).promise;
}

export type ComputeOutcome<T> = { result: T; error?: undefined } | { result?: undefined; error: string };

/** Cancels a computeLatest call; with `abort`, a request already running in the worker is really stopped. */
export type Cancel = (abort?: boolean) => void;

const channels = new Map<string, { busy: boolean; latest: number; next: (() => void) | null }>();
let lastToken = 0;

/**
 * Latest-only requests on a channel (e.g. live recomputation while the user types): at most one request is in flight
 * per channel; a call made while one is running waits and replaces any request still waiting; `onDone` is only called
 * for the channel's latest call, results of superseded calls are dropped. Returns a cancel function (drops the result
 * of this call, or removes it if it is still waiting; `cancel(true)` also aborts it in the worker). `onProgress` is
 * only called while this call is the channel's latest.
 */
export function computeLatest<T>(channel: string, req: Req, onDone: (r: ComputeOutcome<T>) => void, onProgress?: OnProgress): Cancel {
  let ch = channels.get(channel);
  if (!ch) channels.set(channel, (ch = { busy: false, latest: 0, next: null }));
  const c = ch;
  const token = ++lastToken;
  c.latest = token;
  let running = -1;
  const run = () => {
    c.busy = true;
    const { id, promise } = send<T>(req, onProgress && ((d, t) => { if (c.latest === token) onProgress(d, t); }));
    running = id;
    promise
      .then((result): ComputeOutcome<T> => ({ result }), (e): ComputeOutcome<T> => ({ error: (e as Error).message }))
      .then((r) => {
        running = -1;
        c.busy = false;
        if (c.latest === token) onDone(r);
        const next = c.next;
        c.next = null;
        next?.();
      });
  };
  if (c.busy) c.next = run;
  else run();
  return (abortRunning = false) => {
    if (c.latest === token) c.latest = 0;
    if (c.next === run) c.next = null;
    if (abortRunning && running >= 0) abort(running);
  };
}
