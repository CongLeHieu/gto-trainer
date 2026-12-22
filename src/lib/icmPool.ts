// ICM payoff pool (DRILL-1 B-22, perf B-6 F-1 option 3), worker-only: the interactive worker (worker.ts) shares the
// ICM payoff table of a big ICM solve with nested helper workers (icmWorker.ts), pulling lists from one queue. The
// payoff evaluations are independent ICM calls and hold ≈ 90% of an ICM solve's time; CFR stays in the solving worker.
//
// - Size: max(0, min(3, cores − 2)) helpers (2 on a 4-core device), `cores` = the page's navigator.hardwareConcurrency
//   (sent with each request by compute.ts); at most 1 when the page reports navigator.deviceMemory ≤ 4 GB (QA DRILL-1
//   R-5: each helper keeps its own ICM DP layers, F-7; those stay as they are, the cap bounds their sum). Terminated
//   after POOL_IDLE_MS idle, like chartPool.ts.
// - Each helper gets the solve's ICM base (payouts, field, budget) once per solve, then only lists (DRILL-2 F-6).
// - Small games (estimated states < POOL_MIN_STATES, ≈ 0.6 s) stay inline: spawning costs more than it saves.
// - Big games are always built in the worker's own async loop, with no helpers where there are none (2-core devices,
//   the second worker): the loop checks `isCancelled` before every list, so the table phase can be cancelled on every
//   device (DRILL-2 Part A).
// - A helper that cannot be spawned or crashes: its share is computed inline (same results), and it is dropped.
// - The table holds the same values as the inline evaluation (same code, same budget: icmSortedEquity at icmBudget), so
//   the solve is bit-identical (tests/drill1-speed.test.ts).
// - A cancelled request (serial.ts cancellableQueue) stops before its next list (CancelledError), and the table's other
//   loops stop too: replies still in flight are dropped, no helper is terminated for them (QA DRILL-2 R-1); a request aborted
//   without cooperative cancel terminates the interactive worker (compute.ts), and with it its nested helpers.
import { icmPartEquity, IcmPartResponse } from './icm';
import { icmBudget, icmOutcomes, IcmTable, icmWorkStates, MultiGame, poolOrder, stackKey, subgameFrom } from './pushfoldMulti';
import { CancelledError, idleTimer, yieldToEvents } from './serial';
import type { IcmHelperRequest } from './icmWorker';
import { createWorkerClient, WorkerClient } from './workerClient';

/** Below this estimated ICM work (DP states) the payoffs are computed inline. */
export const POOL_MIN_STATES = 2e7;
/** Lists each helper has in flight (2: the next one waits in its inbox while it evaluates one). */
const PER_HELPER = 2;
/** Without helpers, the own loop yields (to see a cancel) at most this often: a round trip per list would slow it. */
const INLINE_YIELD_MS = 50;
/** An idle pool is terminated after this long. */
const POOL_IDLE_MS = 30_000;

/**
 * Helper workers for a device with `cores` logical cores: 0..3, two cores left for the page and the solving worker; at
 * most 1 with `mem` (navigator.deviceMemory, GB; undefined where unsupported) ≤ 4.
 */
export const icmPoolSize = (cores: number | undefined, mem?: number): number =>
  Math.max(0, Math.min(mem !== undefined && mem <= 4 ? 1 : 3, (cores || 2) - 2));

type Helper = WorkerClient<IcmHelperRequest, IcmPartResponse>;
let helpers: Helper[] = [];
const idle = idleTimer(POOL_IDLE_MS, () => {
  helpers.forEach((h) => h.terminate());
  helpers = [];
});
/** Id of the last table built (the helpers' `solve`). */
let solveId = 0;

function getHelpers(cores: number | undefined, mem: number | undefined): Helper[] {
  const want = typeof Worker === 'undefined' ? 0 : icmPoolSize(cores, mem);
  while (helpers.length < want) {
    helpers.push(createWorkerClient<IcmHelperRequest, IcmPartResponse>(() => new Worker(new URL('./icmWorker.ts', import.meta.url), { type: 'module' })));
  }
  return helpers.slice(0, want);
}

/**
 * The ICM payoff table of `g` (only the outcomes of a sub-game solve from `fromSeat`), computed by this worker's own
 * loop and the helper pool (if any), or null when it does not apply (chipEV, a small game): the solve then evaluates
 * inline. Throws CancelledError once `isCancelled()` (checked before every list). Pass the result as
 * solveMultiPushFold's `icm` option.
 */
export async function icmTable(
  g: MultiGame, cores: number | undefined, fromSeat?: number, isCancelled: () => boolean = () => false, mem?: number,
): Promise<IcmTable | null> {
  if (g.mode !== 'icm') return null;
  // A sub-game solve (fromSeat) needs only its own outcomes; the budget stays the full game's (same values).
  const lists = icmOutcomes(g, subgameFrom(g.stacks.length, fromSeat));
  const budget = icmBudget(g);
  if (icmWorkStates(g, lists, budget) < POOL_MIN_STATES) return null;
  const hs = getHelpers(cores, mem);
  const pooled = hs.length > 0; // no idle release to arm without helpers (2 cores, capped memory, second worker)
  if (pooled) idle.start();
  // Sticky (QA DRILL-2 R-1): the queue clears a request's cancel flag once its reply is posted, while loops of this
  // table may still await a helper reply; once the table has failed or returned, no loop starts another list.
  let dead = false;
  const stop = () => { if (dead || (dead = isCancelled())) throw new CancelledError(); };
  const solve = ++solveId;
  const base = { payouts: g.payouts!, field: g.field, budget };
  try {
    // Each helper gets the solve's ICM base once (F-6), answered once its module runs. A nested worker starts (and
    // gets its messages) only while this worker's event loop is free: wait for those replies before the work starts
    // (measured: without it the helpers started only after this worker's own share). A failed setup shows up as a
    // failed list below (inline fallback).
    await Promise.all(hs.map((h) => h.request({ solve, base, lists: [] }).catch(() => {})));
    // Pull schedule (list scheduling, DRILL-1): one shared queue in poolOrder; each helper keeps PER_HELPER lists in
    // flight (the next one is already queued in its inbox when it finishes one) and this worker evaluates one list at a
    // time, yielding in between so that helper replies refill them. Balances whatever the real cost of each list is
    // (the state estimate is off by up to 3× for merged evaluations).
    const queue = poolOrder(g, lists, budget);
    const table = new Map<string, number[]>();
    let approx = false;
    let next = 0;
    const put = (ls: number[][], r: IcmPartResponse) => {
      approx ||= r.approx;
      ls.forEach((f, j) => table.set(stackKey(f), r.eqs[j]));
    };
    const helperLoop = async (h: Helper) => {
      while (next < queue.length && helpers.includes(h)) {
        stop();
        const ls = [queue[next++]];
        let r: IcmPartResponse;
        try {
          r = await h.request({ solve, lists: ls });
        } catch {
          if (dead) return; // the table is gone: not a helper failure, keep the helper
          // Spawn failure or crash: drop the helper, evaluate its list inline (same values).
          h.terminate();
          helpers = helpers.filter((x) => x !== h);
          r = icmPartEquity({ ...base, lists: ls });
        }
        if (dead) return;
        put(ls, r);
      }
    };
    let last = performance.now();
    const ownLoop = async () => {
      while (next < queue.length) {
        // With helpers: every list (their replies refill them); alone: every INLINE_YIELD_MS (a cancel is seen).
        if (hs.length || performance.now() - last >= INLINE_YIELD_MS) {
          await yieldToEvents();
          last = performance.now();
        }
        stop();
        if (next >= queue.length) break;
        const ls = [queue[next++]];
        put(ls, icmPartEquity({ ...base, lists: ls }));
      }
    };
    await Promise.all([...hs.flatMap((h) => Array.from({ length: PER_HELPER }, () => helperLoop(h))), ownLoop()]);
    return { table, approx };
  } finally {
    dead = true;
    if (pooled) idle.end();
  }
}
