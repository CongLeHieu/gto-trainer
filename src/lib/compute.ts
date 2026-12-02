import type { WorkerRequest } from './worker';

type Distributive<T> = T extends unknown ? Omit<T, 'id'> : never;
type Req = Distributive<WorkerRequest>;

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

worker.onmessage = (e) => {
  const { id, result, error } = e.data;
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  if (error) p.reject(new Error(error));
  else p.resolve(result);
};

/** Fail every pending request instead of leaving the UI waiting forever (load error, crash, OOM…). */
function failAll(message: string) {
  for (const p of pending.values()) p.reject(new Error(message));
  pending.clear();
}
worker.onerror = (e) => {
  e.preventDefault();
  failAll(`Worker lỗi: ${e.message || 'không tải/chạy được Web Worker'}`);
};
worker.onmessageerror = () => failAll('Worker lỗi: không đọc được dữ liệu trả về');

/** Run heavy poker math off the main thread. */
export function compute<T>(req: Req): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...req, id });
  });
}

export type ComputeOutcome<T> = { result: T; error?: undefined } | { result?: undefined; error: string };

const channels = new Map<string, { busy: boolean; latest: number; next: (() => void) | null }>();
let lastToken = 0;

/**
 * Latest-only requests on a channel (e.g. live recomputation while the user types): at most one request is in flight
 * per channel; a call made while one is running waits and replaces any request still waiting; `onDone` is only called
 * for the channel's latest call, results of superseded calls are dropped. Returns a cancel function (drops the result
 * of this call, or removes it if it is still waiting).
 */
export function computeLatest<T>(channel: string, req: Req, onDone: (r: ComputeOutcome<T>) => void): () => void {
  let ch = channels.get(channel);
  if (!ch) channels.set(channel, (ch = { busy: false, latest: 0, next: null }));
  const c = ch;
  const token = ++lastToken;
  c.latest = token;
  const send = () => {
    c.busy = true;
    compute<T>(req)
      .then((result): ComputeOutcome<T> => ({ result }), (e): ComputeOutcome<T> => ({ error: (e as Error).message }))
      .then((r) => {
        c.busy = false;
        if (c.latest === token) onDone(r);
        const next = c.next;
        c.next = null;
        next?.();
      });
  };
  if (c.busy) c.next = send;
  else send();
  return () => {
    if (c.latest === token) c.latest = 0;
    if (c.next === send) c.next = null;
  };
}
