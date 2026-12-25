// FGS pool (B-68), worker-only: the interactive worker (worker.ts) shares the next hands of an ICM + FGS solve (≈ 120
// push/fold games at a 9-max table, pushfoldMulti futureGames) with nested helper workers (fgsWorker.ts), pulling games
// from one queue. Plain ICM needs no pool: its payoffs take milliseconds (icmField.ts).
//
// - Size: max(0, min(3, cores − 2)) helpers (2 on a 4-core device), `cores` = the page's navigator.hardwareConcurrency
//   (sent with each request by compute.ts); at most 1 when the page reports navigator.deviceMemory ≤ 4 GB. Terminated
//   after POOL_IDLE_MS idle, like chartPool.ts.
// - Each helper gets the solve's payouts and field once per solve, then only games.
// - Below POOL_MIN_WORK (≈ 0.6 s) no helper is used: spawning costs more than it saves.
// - The own loop checks `isCancelled` before every game (and every hand after it, fgs > 1), so the table can be cancelled on every device (DRILL-2 Part A).
// - A helper that cannot be spawned or crashes: its game is computed inline (same results), and it is dropped.
// - The table holds the same values as the solve would compute itself (same code; up to the last digits, as
//   stacks equal to 9 decimals share one ICM evaluation within a solve).
// - A cancelled request (serial.ts cancellableQueue) stops before its next game (CancelledError), and the table's other
//   loops stop too: replies still in flight are dropped, no helper is terminated for them (QA DRILL-2 R-1); a request aborted
//   without cooperative cancel terminates the interactive worker (compute.ts), and with it its nested helpers.
import type { TieEquityMatrix } from './chips';
import type { FgsHelperReply, FgsHelperRequest } from './fgsWorker';
import { futureGames, futureKey, FutureTable, futureValue, futureWork, matrixTables, MultiGame, subgameFrom } from './pushfoldMulti';
import { CancelledError, idleTimer, yieldToEvents } from './serial';
import { createWorkerClient, WorkerClient } from './workerClient';

/** Below this estimated work (futureWork) no helper is used. */
export const POOL_MIN_WORK = 300;
/** Games each helper has in flight (2: the next one waits in its inbox while it evaluates one). */
const PER_HELPER = 2;
/** Without helpers, the own loop yields (to see a cancel) at most this often: a round trip per game would slow it. */
const INLINE_YIELD_MS = 50;
/** An idle pool is terminated after this long. */
const POOL_IDLE_MS = 30_000;

/**
 * Helper workers for a device with `cores` logical cores: 0..3, two cores left for the page and the solving worker; at
 * most 1 with `mem` (navigator.deviceMemory, GB; undefined where unsupported) ≤ 4.
 */
export const fgsPoolSize = (cores: number | undefined, mem?: number): number =>
  Math.max(0, Math.min(mem !== undefined && mem <= 4 ? 1 : 3, (cores || 2) - 2));

type Helper = WorkerClient<FgsHelperRequest, FgsHelperReply>;
let helpers: Helper[] = [];
const idle = idleTimer(POOL_IDLE_MS, () => {
  helpers.forEach((h) => h.terminate());
  helpers = [];
});
/** Id of the last table built (the helpers' `solve`). */
let solveId = 0;

function getHelpers(cores: number | undefined, mem: number | undefined): Helper[] {
  const want = typeof Worker === 'undefined' ? 0 : fgsPoolSize(cores, mem);
  while (helpers.length < want) {
    helpers.push(createWorkerClient<FgsHelperRequest, FgsHelperReply>(() => new Worker(new URL('./fgsWorker.ts', import.meta.url), { type: 'module' })));
  }
  return helpers.slice(0, want);
}

/**
 * The values of every next hand the solve of `g` needs (only those of a sub-game solve from `fromSeat`), computed by this
 * worker's own loop and the helper pool, or null without FGS. Throws CancelledError once `isCancelled()` (checked before
 * every game). `onProgress`: share done, 0..1. Pass the result as solveMultiPushFold's `future` option.
 */
export async function fgsTable(m: TieEquityMatrix, g: MultiGame, opts: {
  cores?: number; mem?: number; fromSeat?: number; isCancelled?: () => boolean; onProgress?: (share: number) => void;
} = {}): Promise<FutureTable | null> {
  const { isCancelled = () => false, onProgress = () => {} } = opts;
  const work = new Map(futureGames(g, subgameFrom(g.stacks.length, opts.fromSeat)).map((x) => [x, futureWork(x)]));
  if (!work.size) return null;
  // Longest first: the short ones fill the tail.
  const queue = [...work.keys()].sort((a, b) => work.get(b)! - work.get(a)!);
  const total = queue.reduce((a, x) => a + work.get(x)!, 0);
  const hs = total < POOL_MIN_WORK ? [] : getHelpers(opts.cores, opts.mem);
  const pooled = hs.length > 0; // no idle release to arm without helpers (2 cores, capped memory, second worker)
  if (pooled) idle.start();
  // Sticky (QA DRILL-2 R-1): the queue clears a request's cancel flag once its reply is posted, while loops of this
  // table may still await a helper reply; once the table has failed or returned, no loop starts another game.
  let dead = false;
  const stop = () => { if (dead || (dead = isCancelled())) throw new CancelledError(); };
  const solve = ++solveId;
  const mt = matrixTables(m);
  try {
    // Each helper gets the solve's base once, answered once its module runs. A nested worker starts (and gets its
    // messages) only while this worker's event loop is free: wait for those replies before the work starts. A failed
    // setup shows up as a failed game below (inline fallback).
    // Helpers may still be on the games of a cancelled solve (seconds at 5 players, 2 hands): a cancel is seen meanwhile.
    let ready = !hs.length;
    const setup = Promise.all(hs.map((h) => h.request({ solve, base: { payouts: g.payouts, field: g.field } }).catch(() => {})))
      .then(() => { ready = true; });
    while (!ready) {
      await Promise.race([setup, new Promise((resolve) => setTimeout(resolve, INLINE_YIELD_MS))]);
      stop();
    }
    const table: FutureTable = new Map();
    /** Deeper hands solved by the own loop, reused between its games (fgs > 1). */
    const own: FutureTable = new Map();
    let next = 0;
    let done = 0;
    const put = (x: MultiGame, v: Float64Array) => {
      table.set(futureKey(x), v);
      done += work.get(x)!;
      onProgress(done / total);
    };
    const helperLoop = async (h: Helper) => {
      while (next < queue.length && helpers.includes(h)) {
        stop();
        const x = queue[next++];
        const { payouts: _p, field: _f, ...game } = x;
        let v: FgsHelperReply;
        try {
          v = await h.request({ solve, game });
        } catch {
          if (dead) return; // the table is gone: not a helper failure, keep the helper
          // Spawn failure or crash: drop the helper, evaluate its game inline (same values).
          h.terminate();
          helpers = helpers.filter((y) => y !== h);
          v = futureValue(mt, x, own);
        }
        if (dead) return;
        put(x, v!);
      }
    };
    let last = performance.now();
    // With helpers: every game (their replies refill them); alone: every INLINE_YIELD_MS (a cancel is seen).
    const pause = async () => {
      if (hs.length || performance.now() - last >= INLINE_YIELD_MS) {
        await yieldToEvents();
        last = performance.now();
      }
      stop();
    };
    const ownLoop = async () => {
      while (next < queue.length) {
        await pause();
        if (next >= queue.length) break;
        const x = queue[next++];
        // fgs > 1: the hands after x one by one, as x alone can take longer than CANCEL_GRACE_MS on a slow device.
        for (const y of futureGames(x)) {
          await pause();
          futureValue(mt, y, own, true);
        }
        put(x, futureValue(mt, x, own));
      }
    };
    await Promise.all([...hs.flatMap((h) => Array.from({ length: PER_HELPER }, () => helperLoop(h))), ownLoop()]);
    return table;
  } finally {
    dead = true;
    if (pooled) idle.end();
  }
}
