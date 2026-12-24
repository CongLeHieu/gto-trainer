import type { WorkerRequest } from './worker';
import { idleTimer } from './serial';
import { createWorkerClient, RequestOptions } from './workerClient';

type Distributive<T> = T extends unknown ? Omit<T, 'id'> : never;
type Req = Distributive<WorkerRequest>;
/** A worker request without its id. */
export type ComputeRequest = Req;

/** `onStart` (computeLatest only): the call was sent to the worker (it no longer waits behind the channel's running call). */
export type ComputeOptions = RequestOptions & { onStart?: () => void };

// The interactive worker (equity, ICM, solvers). Nash charts have their own worker pool (chartPool.ts).
const spawnWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const client = createWorkerClient<Req>(spawnWorker);
/** The page's logical cores (sizes the worker's ICM payoff pool, icmPool.ts; DrillRun's second solver). */
export const pageCores = (): number | undefined => (typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency);
/** The page's navigator.deviceMemory (GB; undefined where unsupported): caps the ICM helper pool (icmPool.ts, QA DRILL-1 R-5). */
const pageMemory = (): number | undefined => (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number }).deviceMemory);

/**
 * Kinds cancelled cooperatively (DRILL-2 B-25): the worker stops them at a cancel point and keeps its caches. The others
 * (short or synchronous; preflop: P3-1a F-4) terminate the worker on abort.
 */
const COOP = new Set<Req['kind']>(['study', 'drill', 'pushfoldMulti', 'run']);
const withCoop = (req: Req, opts: ComputeOptions): ComputeOptions => (COOP.has(req.kind) ? { ...opts, coop: true } : opts);

/**
 * Run heavy poker math off the main thread. Aborting `signal` rejects the promise with the signal's reason at once and
 * stops the request in the worker: `study` / `drill` / `pushfoldMulti` cooperatively (the worker and its caches are kept,
 * unless it does not answer within CANCEL_GRACE_MS), the other kinds by restarting the worker (the other pending
 * requests are sent again).
 */
export function compute<T>(req: Req, opts: ComputeOptions = {}): Promise<T> {
  return client.request<T>({ ...req, cores: pageCores(), mem: pageMemory() }, withCoop(req, opts));
}

let second: ReturnType<typeof createWorkerClient<Req>> | null = null;
/** The second worker is terminated after this long without a request (the next request starts it again). */
export const SECOND_IDLE_MS = 60_000;
const secondIdle = idleTimer(SECOND_IDLE_MS, () => { second?.terminate(); second = null; });
/**
 * compute() on a second interactive worker, started on first use (perf DRILL-1 F-1): a satellite drill solves its next
 * spot there while the first worker solves the current one (its solves are CFR-bound and too small for the ICM pool,
 * so one solving thread could not keep up with a 1 s answer cadence). Nothing else uses it; its caches are its own. It
 * is released after SECOND_IDLE_MS without a request (DRILL-2).
 */
export function computeSecond<T>(req: Req, opts: ComputeOptions = {}): Promise<T> {
  second ??= createWorkerClient<Req>(spawnWorker);
  secondIdle.start();
  const p = second.request<T>({ ...req, cores: 0 }, withCoop(req, opts)); // no ICM helper pool next to the first worker's
  p.then(secondIdle.end, secondIdle.end);
  return p;
}

export type ComputeOutcome<T> = { result: T; error?: undefined } | { result?: undefined; error: string };

interface Channel { busy: boolean; latest: number; next: (() => void) | null }
const channels = new Map<string, Channel>();
let lastToken = 0;

/**
 * Cancels a computeLatest call: drops its result, or removes it if it is still waiting. With `ifWaiting`, only a call
 * still waiting behind the channel's running one is cancelled (one already sent to the worker goes on, its result is
 * still delivered). Returns whether the call was cancelled.
 */
export type CancelLatest = (opts?: { ifWaiting?: boolean }) => boolean;

/**
 * Latest-only requests on a channel (e.g. live recomputation while the user types): at most one request is in flight
 * per channel; a call made while one is running waits and replaces any request still waiting; `onDone` is only called
 * for the channel's latest call, results of superseded calls are dropped. Returns its cancel function (CancelLatest).
 * Aborting `signal` cancels the call AND stops it in the worker if it is running. `onProgress` is only called while
 * this call is the channel's latest; `onStart` when it is sent to the worker (immediately when the channel is idle).
 */
export function computeLatest<T>(
  channel: string, req: Req, onDone: (r: ComputeOutcome<T>) => void, { onProgress, signal, onStart }: ComputeOptions = {},
): CancelLatest {
  const ch = channels.get(channel) ?? { busy: false, latest: 0, next: null };
  channels.set(channel, ch);
  const token = ++lastToken;
  ch.latest = token;
  let started = false;
  const cancel: CancelLatest = ({ ifWaiting = false } = {}) => {
    if (ifWaiting && started) return false;
    if (ch.latest === token) ch.latest = 0;
    if (ch.next === run) ch.next = null;
    return true;
  };
  const run = () => {
    ch.busy = true;
    started = true;
    if (ch.latest === token) onStart?.();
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
  signal?.addEventListener('abort', () => cancel(), { once: true });
  if (signal?.aborted) cancel();
  else if (ch.busy) ch.next = run;
  else run();
  return cancel;
}
