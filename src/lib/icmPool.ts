// ICM payoff pool (DRILL-1 B-22, perf B-6 F-1 option 3), worker-only: the interactive worker (worker.ts) shares the
// ICM payoff table of a big ICM solve with nested helper workers (icmWorker.ts), pulling lists from one queue. The
// payoff evaluations are independent ICM calls and hold ≈ 90% of an ICM solve's time; CFR stays in the solving worker.
//
// - Size: max(0, min(3, cores − 2)) helpers (2 on a 4-core device), `cores` = the page's navigator.hardwareConcurrency
//   (sent with each request by compute.ts). Terminated after POOL_IDLE_MS idle, like chartPool.ts.
// - Small games (estimated states < POOL_MIN_STATES, ≈ 0.6 s) stay inline: spawning costs more than it saves.
// - A helper that cannot be spawned or crashes: its share is computed inline (same results), and it is dropped.
// - The table holds the same values as the inline evaluation (same code, same budget: icmSortedEquity at icmBudget), so
//   the solve is bit-identical (tests/drill1-speed.test.ts).
// - Aborting a request terminates the interactive worker (compute.ts), and with it its nested helpers.
import { icmPartEquity, IcmPartRequest, IcmPartResponse } from './icm';
import { icmBudget, icmOutcomes, IcmTable, icmWorkStates, MultiGame, poolOrder, stackKey, subgameFrom } from './pushfoldMulti';
import { createWorkerClient, WorkerClient } from './workerClient';

/** Below this estimated ICM work (DP states) the payoffs are computed inline. */
export const POOL_MIN_STATES = 2e7;
/** Lists each helper has in flight (2: the next one waits in its inbox while it evaluates one). */
const PER_HELPER = 2;
/** Lets queued events (helper replies) run: a MessageChannel round trip (setTimeout(0) is clamped to 4 ms when nested). */
const yieldToEvents = () => new Promise<void>((resolve) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
  ch.port2.postMessage(null);
});
/** An idle pool is terminated after this long. */
const POOL_IDLE_MS = 30_000;

/** Helper workers for a device with `cores` logical cores: 0..3, two cores left for the page and the solving worker. */
export const icmPoolSize = (cores: number | undefined): number => Math.max(0, Math.min(3, (cores || 2) - 2));

/** A helper and its start-up ping (resolved once its module runs; rejected when it cannot start). */
type Helper = { c: WorkerClient<IcmPartRequest, IcmPartResponse>; ready: Promise<unknown> };
let helpers: Helper[] = [];
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let active = 0;

function stopPool() {
  clearTimeout(idleTimer);
  helpers.forEach((h) => h.c.terminate());
  helpers = [];
}

function getHelpers(cores: number | undefined): Helper[] {
  clearTimeout(idleTimer);
  const want = typeof Worker === 'undefined' ? 0 : icmPoolSize(cores);
  while (helpers.length < want) {
    const c = createWorkerClient<IcmPartRequest, IcmPartResponse>(() => new Worker(new URL('./icmWorker.ts', import.meta.url), { type: 'module' }));
    helpers.push({ c, ready: c.request({ payouts: [1], lists: [] }).catch(() => {}) });
  }
  return helpers.slice(0, want);
}

/**
 * The ICM payoff table of `g` computed by the pool (only the outcomes of a sub-game solve from `fromSeat`), or null when it does not apply (chipEV, a small game, no helper on
 * this device): the solve then evaluates inline. Pass the result as solveMultiPushFold's `icm` option.
 */
export async function icmPoolTable(g: MultiGame, cores: number | undefined, fromSeat?: number): Promise<IcmTable | null> {
  if (g.mode !== 'icm' || icmPoolSize(cores) === 0) return null;
  // A sub-game solve (fromSeat) needs only its own outcomes; the budget stays the full game's (same values).
  const lists = icmOutcomes(g, subgameFrom(g.stacks.length, fromSeat));
  const budget = icmBudget(g);
  if (icmWorkStates(g, lists, budget) < POOL_MIN_STATES) return null;
  const hs = getHelpers(cores);
  if (!hs.length) return null;
  active++;
  try {
    // A nested worker starts (and gets its messages) only while this worker's event loop is free: wait for the helpers
    // to run before the work starts (measured: without it the helpers started only after this worker's own share).
    await Promise.all(hs.map((h) => h.ready));
    // Pull schedule (list scheduling, DRILL-1): one shared queue in poolOrder; each helper keeps PER_HELPER lists in
    // flight (the next one is already queued in its inbox when it finishes one) and this worker evaluates one list at a
    // time, yielding in between so that helper replies refill them. Balances whatever the real cost of each list is
    // (the state estimate is off by up to 3× for merged evaluations).
    const queue = poolOrder(g, lists, budget);
    const base = { payouts: g.payouts!, field: g.field, budget };
    const table = new Map<string, number[]>();
    let approx = false;
    let next = 0;
    const put = (ls: number[][], r: IcmPartResponse) => {
      approx ||= r.approx;
      ls.forEach((f, j) => table.set(stackKey(f), r.eqs[j]));
    };
    const helperLoop = async (h: Helper) => {
      while (next < queue.length && helpers.includes(h)) {
        const ls = [queue[next++]];
        let r: IcmPartResponse;
        try {
          r = await h.c.request({ ...base, lists: ls });
        } catch {
          // Spawn failure or crash: drop the helper, evaluate its list inline (same values).
          h.c.terminate();
          helpers = helpers.filter((x) => x !== h);
          r = icmPartEquity({ ...base, lists: ls });
        }
        put(ls, r);
      }
    };
    const ownLoop = async () => {
      while (next < queue.length) {
        await yieldToEvents();
        if (next >= queue.length) break;
        const ls = [queue[next++]];
        put(ls, icmPartEquity({ ...base, lists: ls }));
      }
    };
    await Promise.all([...hs.flatMap((h) => Array.from({ length: PER_HELPER }, () => helperLoop(h))), ownLoop()]);
    return { table, approx };
  } finally {
    if (--active === 0 && helpers.length) idleTimer = setTimeout(stopPool, POOL_IDLE_MS);
  }
}
