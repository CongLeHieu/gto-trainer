// Promise bridge to one Web Worker that answers { id, ...request } with { id, result } | { id, error } (and optionally
// { id, progress: [done, total] } meanwhile). Used by the interactive worker (compute.ts) and each chart worker of the
// chart pool (chartPool.ts).

/** Progress of a long request: `done` of `total` steps; `info`: an optional extra figure some workers send. */
export type OnProgress = (done: number, total: number, info?: number) => void;

export interface RequestOptions {
  onProgress?: OnProgress;
  /** Aborting stops the request in the worker (see `WorkerClient.request`); the promise rejects with the signal's reason. */
  signal?: AbortSignal;
  /**
   * Cooperative cancel (DRILL-2 B-25): an abort posts `{ kind: 'cancel', target: id }` and keeps the worker (and its
   * caches); only when the worker does not answer within CANCEL_GRACE_MS is it terminated as without `coop`.
   */
  coop?: boolean;
}

/** How long a cooperatively cancelled request may take to answer before its worker is terminated. */
export const CANCEL_GRACE_MS = 3000;

/**
 * `cancelled`: the request stopped at a cancel point after a `cancel` message; `started`: a queued request starts running
 * (serial.ts cancellableQueue).
 */
export interface WorkerReply<Res> { id: number; result?: Res; error?: string; progress?: [number, number] | [number, number, number]; cancelled?: true; started?: true }

export const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

export interface WorkerClient<Req, Res> {
  /**
   * Sends a request. Aborting `signal` really stops it (QA B-3 F-2): the worker computes synchronously, so it is
   * terminated (its lazy chunks and caches are lost) and the client's other pending requests are sent again to a fresh
   * worker (same results). With `coop` the worker is asked to stop instead and kept (RequestOptions.coop); the promise
   * rejects at once either way.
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
  /**
   * `cancelled`: cancelled cooperatively (its promise already rejected); its late replies are dropped. `started`: the
   * worker reported that it runs (queue kinds). `grace`: the timer that terminates a worker not answering a cancel; armed
   * only once the request has started (a request still queued behind another one's synchronous CFR cannot be answered,
   * and that other request must not be killed for it; QA DRILL-2 code review).
   */
  interface Pending {
    req: Req; resolve: (v: Res) => void; reject: (e: Error) => void; onProgress?: OnProgress;
    cancelled?: true; started?: true; grace?: ReturnType<typeof setTimeout>;
  }
  const pending = new Map<number, Pending>();
  let nextId = 1;

  /** Removes a request; false if it was cancelled already (no second settle). */
  const take = (id: number): Pending | undefined => {
    const p = pending.get(id);
    pending.delete(id);
    if (p?.cancelled) { clearTimeout(p.grace); return undefined; }
    return p;
  };
  /** Fails every pending request instead of leaving the UI waiting forever (load error, crash, OOM…). */
  const failAll = (reason: unknown) => {
    const err = toError(reason);
    for (const id of [...pending.keys()]) take(id)?.reject(err);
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
      const { id, result, error, progress, cancelled, started } = e.data;
      if (started) { const p = pending.get(id); if (p) { p.started = true; if (p.cancelled) armGrace(id, p); } return; }
      if (progress) { const p = pending.get(id); if (!p?.cancelled) p?.onProgress?.(progress[0], progress[1], progress[2]); return; }
      const p = take(id);
      if (!p) return;
      if (error !== undefined || cancelled) p.reject(new Error(error || 'không rõ nguyên nhân'));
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

  /** Terminates the worker and sends the other pending requests again to a fresh one (cancelled ones are dropped). */
  const restart = () => {
    stop();
    for (const [pid, q] of pending) if (q.cancelled) take(pid);
    // A fresh worker that cannot be started fails the others instead of leaving them pending forever.
    try {
      for (const [pid, q] of pending) post(pid, q.req);
    } catch (e) {
      failAll(e);
    }
  };

  /** Terminates the worker if the started, cancelled request `p` has not answered within CANCEL_GRACE_MS. */
  const armGrace = (id: number, p: Pending) => {
    p.grace ??= setTimeout(() => { if (pending.get(id) === p) restart(); }, CANCEL_GRACE_MS);
  };

  const abort = (id: number, reason: unknown, coop: boolean) => {
    const p = pending.get(id);
    if (!p || p.cancelled) return;
    if (coop && worker) {
      // Kept pending (marked) until the worker answers; terminated if a started request does not answer in time.
      p.cancelled = true;
      if (p.started) armGrace(id, p);
      worker.postMessage({ kind: 'cancel', target: id });
    } else {
      pending.delete(id);
      restart();
    }
    p.reject(toError(reason));
  };

  return {
    request<T extends Res = Res>(req: Req, { onProgress, signal, coop = false }: RequestOptions = {}): Promise<T> {
      if (signal?.aborted) return Promise.reject(signal.reason);
      const id = nextId++;
      const onAbort = () => abort(id, signal!.reason, coop);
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
