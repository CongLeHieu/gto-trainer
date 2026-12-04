import type { WorkerRequest } from './worker';
import { createWorkerClient, RequestOptions } from './workerClient';

type Distributive<T> = T extends unknown ? Omit<T, 'id'> : never;
type Req = Distributive<WorkerRequest>;
/** A worker request without its id. */
export type ComputeRequest = Req;

export type ComputeOptions = RequestOptions;

// The interactive worker (equity, ICM, solvers). Nash charts have their own worker pool (chartPool.ts).
const client = createWorkerClient<Req>(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));

/**
 * Run heavy poker math off the main thread. Aborting `signal` stops the request in the worker (the worker is restarted
 * and the other pending requests are sent again); the promise rejects with the signal's reason.
 */
export function compute<T>(req: Req, opts: ComputeOptions = {}): Promise<T> {
  return client.request<T>(req, opts);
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
 * it is running. `onProgress` is only called while this call is the channel's latest; `onStart` when the call is sent
 * to the worker (it may first wait behind the channel's running call).
 */
export function computeLatest<T>(
  channel: string, req: Req, onDone: (r: ComputeOutcome<T>) => void, { onProgress, signal, onStart }: ComputeOptions & { onStart?: () => void } = {},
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
    onStart?.();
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
