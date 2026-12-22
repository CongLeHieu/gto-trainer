import type { WorkerReply } from './workerClient';

/**
 * A FIFO of async tasks: each task starts once the previous one has settled (a rejection stays the caller's). The
 * interactive worker runs its solve requests through one (QA DRILL-1 R-1): the ICM payoff pool yields to the event loop,
 * and without it a pre-solve could interleave with the hand the user waits for. Pure, tested.
 */
export function serialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  };
}

/** Lets queued events run (worker messages): a MessageChannel round trip (setTimeout(0) is clamped to 4 ms when nested). */
export const yieldToEvents = () => new Promise<void>((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
  ch.port2.postMessage(null);
});

/** Thrown at a cancel point of a cooperatively cancelled request (DRILL-2, B-25). */
export class CancelledError extends Error {
  name = 'CancelledError';
  constructor() { super('cancelled'); }
}

/** The worker's reply to a request (workerClient.ts WorkerReply); `cancelled`: stopped at a cancel point. */
export type Reply = Omit<WorkerReply<unknown>, 'progress'>;

/**
 * The interactive worker's solve queue with cooperative cancel (DRILL-2 Part A): `submit` runs requests one at a time,
 * in order (serialQueue); `cancel(target)` (handled outside the queue, so it is seen while a solve waits on the ICM pool)
 * marks a running request, whose `check()` then throws CancelledError (its cancel points). A request still queued is
 * answered `{ id, cancelled: true }` at once and skipped when its turn comes (QA DRILL-2 R-2: the client's grace timer
 * must never wait on another request). The replies are posted by `post`: `{ id, cancelled: true }` for a cancelled
 * request, never an error; `{ id, started: true }` when a request starts running (the client arms its cancel grace
 * timer only then: a worker in another request's synchronous CFR cannot read the cancel); a `post` that throws (unclonable result) becomes an error reply. Ids are tracked only while
 * live, so the sets cannot leak (a cancel of an id never seen or already answered is ignored). Pure, tested.
 */
export function cancellableQueue<M extends { id: number }>(run: (msg: M, check: () => void) => Promise<unknown>, post: (r: Reply) => void) {
  const queue = serialQueue();
  const queued = new Set<number>();
  const cancelled = new Set<number>();
  let running: number | undefined;
  return {
    cancel(target: number) {
      if (queued.delete(target)) post({ id: target, cancelled: true });
      else if (target === running) cancelled.add(target);
    },
    submit(msg: M): Promise<void> {
      const { id } = msg;
      queued.add(id);
      const check = () => { if (cancelled.has(id)) throw new CancelledError(); };
      return queue(async () => {
        await yieldToEvents(); // a cancel posted while the previous request ran is handled first
        if (!queued.delete(id)) return; // cancelled while queued: already answered
        running = id;
        post({ id, started: true }); // the client's cancel grace timer runs only for a started request
        try {
          safePost(post, { id, result: await run(msg, check) });
        } catch (err) {
          safePost(post, err instanceof CancelledError ? { id, cancelled: true } : { id, error: (err as Error).message });
        } finally {
          running = undefined;
          cancelled.delete(id);
        }
      });
    },
  };
}

/** Posts `r`; a post that throws (e.g. DataCloneError) is answered with an error instead (QA DRILL-2 R-3). */
export function safePost(post: (r: Reply) => void, r: Reply) {
  try {
    post(r);
  } catch (e) {
    post({ id: r.id, error: (e as Error).message || 'không gửi được kết quả' });
  }
}

/**
 * Idle release of a pool (chart workers, ICM helpers, the second interactive worker): `start` / `end` bracket each use;
 * once no use is running for `ms`, `onIdle` runs (a new `start` first cancels a pending release). Pure, tested.
 */
export function idleTimer(ms: number, onIdle: () => void) {
  let active = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    start() { active++; clearTimeout(timer); },
    end() { if (--active === 0) timer = setTimeout(onIdle, ms); },
  };
}
