// ICM payoff pool (DRILL-1 B-22, perf B-6 F-1 option 3), worker-only: the interactive worker (worker.ts) splits the
// ICM payoff table of a big ICM solve over nested helper workers (icmWorker.ts) and computes one share itself. The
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
import { icmBudget, icmOutcomes, IcmTable, icmWorkStates, MultiGame, splitByCost, stackKey } from './pushfoldMulti';
import { createWorkerClient, WorkerClient } from './workerClient';

/** Below this estimated ICM work (DP states) the payoffs are computed inline. */
export const POOL_MIN_STATES = 2e7;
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
 * The ICM payoff table of `g` computed by the pool, or null when it does not apply (chipEV, a small game, no helper on
 * this device): the solve then evaluates inline. Pass the result as solveMultiPushFold's `icm` option.
 */
export async function icmPoolTable(g: MultiGame, cores: number | undefined): Promise<IcmTable | null> {
  if (g.mode !== 'icm' || icmPoolSize(cores) === 0) return null;
  const lists = icmOutcomes(g);
  const budget = icmBudget(g);
  if (icmWorkStates(g, lists, budget) < POOL_MIN_STATES) return null;
  const hs = getHelpers(cores);
  if (!hs.length) return null;
  active++;
  try {
    // A nested worker starts (and gets its messages) only while this worker's event loop is free: wait for the helpers
    // to run, post their shares, then yield once more before the synchronous own share (measured: without it the
    // helpers started only after the own share, no speed-up).
    await Promise.all(hs.map((h) => h.ready));
    const parts = splitByCost(lists, hs.length + 1);
    const base = { payouts: g.payouts!, field: g.field, budget };
    // Posted first, so the helpers work while this worker computes its own share.
    const remote = parts.slice(1).map((ls, i) => (ls.length
      ? hs[i].c.request({ ...base, lists: ls }).catch(() => {
        // Spawn failure or crash: drop the helper, compute its share inline (same values).
        hs[i].c.terminate();
        helpers = helpers.filter((h) => h !== hs[i]);
        return icmPartEquity({ ...base, lists: ls });
      })
      : Promise.resolve<IcmPartResponse>({ eqs: [], approx: false })));
    await new Promise((r) => setTimeout(r, 0));
    const results = [icmPartEquity({ ...base, lists: parts[0] }), ...(await Promise.all(remote))];
    const table = new Map<string, number[]>();
    let approx = false;
    results.forEach((r, i) => {
      approx ||= r.approx;
      parts[i].forEach((f, j) => table.set(stackKey(f), r.eqs[j]));
    });
    return { table, approx };
  } finally {
    if (--active === 0 && helpers.length) idleTimer = setTimeout(stopPool, POOL_IDLE_MS);
  }
}
