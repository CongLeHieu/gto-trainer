// Promise bridge to one Web Worker that answers { id, ...request } with { id, result } | { id, error } (and optionally
// { id, progress: [done, total] } meanwhile). Used by the interactive worker (compute.ts) and each chart worker of the
// chart pool (chartPool.ts).

/** Progress of a long request: `done` of `total` steps. */
export type OnProgress = (done: number, total: number) => void;

export interface RequestOptions {
  onProgress?: OnProgress;
  /** Aborting stops the request in the worker (see `WorkerClient.request`); the promise rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface WorkerReply<Res> { id: number; result?: Res; error?: string; progress?: [number, number] }

export const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

export interface WorkerClient<Req, Res> {
  /**
   * Sends a request. Aborting `signal` really stops it (QA B-3 F-2): the worker computes synchronously, so it is
   * terminated (its lazy chunks and caches are lost) and the client's other pending requests are sent again to a fresh
   * worker (same results).
   */
  request<T extends Res = Res>(req: Req, opts?: RequestOptions): Promise<T>;
  /** Stops the worker; pending requests reject with `reason`. The next request starts a fresh worker. */
  terminate(reason?: unknown): void;
}

/**
 * `spawn` must contain the literal `new Worker(new URL('./x.ts', import.meta.url), { type: 'module' })` so that Vite
 * bundles the worker. The worker is started right away (and again on the next request after a terminate / abort).
 */
export function createWorkerClient<Req extends object, Res = unknown>(spawn: () => Worker): WorkerClient<Req, Res> {
  interface Pending { req: Req; resolve: (v: Res) => void; reject: (e: Error) => void; onProgress?: OnProgress }
  const pending = new Map<number, Pending>();
  let nextId = 1;

  /** Fails every pending request instead of leaving the UI waiting forever (load error, crash, OOM…). */
  const failAll = (reason: unknown) => {
    const err = toError(reason);
    const ps = [...pending.values()];
    pending.clear();
    for (const p of ps) p.reject(err);
  };

  let worker: Worker | null = null;
  const stop = () => { worker?.terminate(); worker = null; };
  /** A crashed worker (load error, OOM, unreadable reply): fail what it owed, then drop it so the next request spawns a fresh one (B-11). */
  const crash = (reason: string) => { failAll(reason); stop(); };

  // Every handler ignores events of a worker that has been replaced (terminated after an abort or a crash).
  const start = (): Worker => {
    const w = spawn();
    w.onmessage = (e: MessageEvent<WorkerReply<Res>>) => {
      if (w !== worker) return;
      const { id, result, error, progress } = e.data;
      const p = pending.get(id);
      if (!p) return;
      if (progress) { p.onProgress?.(progress[0], progress[1]); return; }
      pending.delete(id);
      if (error !== undefined) p.reject(new Error(error || 'không rõ nguyên nhân'));
      else p.resolve(result as Res);
    };
    w.onerror = (e) => {
      e.preventDefault();
      if (w === worker) crash(`Worker lỗi: ${e.message || 'không tải/chạy được Web Worker'}`);
    };
    w.onmessageerror = () => { if (w === worker) crash('Worker lỗi: không đọc được dữ liệu trả về'); };
    return w;
  };

  try {
    worker = start();
  } catch { /* reported by the first request (post starts it again) */ }
  const post = (id: number, req: Req) => (worker ??= start()).postMessage({ ...req, id });

  const abort = (id: number, reason: unknown) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    stop();
    p.reject(toError(reason));
    // A fresh worker that cannot be started fails the others instead of leaving them pending forever.
    try {
      for (const [pid, q] of pending) post(pid, q.req);
    } catch (e) {
      failAll(e);
    }
  };

  return {
    request<T extends Res = Res>(req: Req, { onProgress, signal }: RequestOptions = {}): Promise<T> {
      if (signal?.aborted) return Promise.reject(signal.reason);
      const id = nextId++;
      const onAbort = () => abort(id, signal!.reason);
      signal?.addEventListener('abort', onAbort, { once: true });
      return new Promise<T>((resolve, reject) => {
        pending.set(id, { req, resolve: resolve as (v: Res) => void, reject, onProgress });
        try {
          post(id, req);
        } catch (e) { // the worker could not be started
          pending.delete(id);
          reject(toError(e));
        }
      }).finally(() => signal?.removeEventListener('abort', onAbort));
    },
    terminate(reason: unknown = new Error('Worker đã dừng')) {
      stop();
      failAll(reason);
    },
  };
}
