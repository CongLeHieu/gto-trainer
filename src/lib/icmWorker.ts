/// <reference lib="webworker" />
// ICM helper worker (DRILL-1 B-22): evaluates a share of a push/fold solve's ICM payoff table for the interactive
// worker's pool (icmPool.ts), which spawns it as a nested worker. Imports only icm.ts.
import { IcmPartRequest, IcmPartResponse, icmPartEquity } from './icm';
import type { WorkerReply } from './workerClient';

/**
 * A pool request (DRILL-2 F-6): the solve's ICM base (payouts, field, budget) comes once per solve (`base`, without
 * lists); the requests of the same `solve` then carry only their lists.
 */
export interface IcmHelperRequest { solve: number; base?: Omit<IcmPartRequest, 'lists'>; lists: number[][] }

let setup: { solve: number; base: Omit<IcmPartRequest, 'lists'> } | null = null;

self.onmessage = (e: MessageEvent<IcmHelperRequest & { id: number }>) => {
  const { id, solve, base, lists } = e.data;
  try {
    if (base) setup = { solve, base };
    if (lists.length && setup?.solve !== solve) throw new Error('ICM helper: thiếu dữ liệu ICM của lời giải');
    const result: IcmPartResponse = lists.length ? icmPartEquity({ ...setup!.base, lists }) : { eqs: [], approx: false };
    postMessage({ id, result } satisfies WorkerReply<IcmPartResponse>);
  } catch (err) {
    postMessage({ id, error: (err as Error).message } satisfies WorkerReply<IcmPartResponse>);
  }
};
