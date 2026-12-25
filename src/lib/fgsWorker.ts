/// <reference lib="webworker" />
// FGS helper worker (B-68): values a share of the next hands of a push/fold solve for the interactive worker's pool
// (fgsPool.ts), which spawns it as a nested worker. It loads its own copy of the equity matrix.
import { getTieMatrix } from './matrices';
import { futureValue, matrixTables, MultiGame } from './pushfoldMulti';
import type { WorkerReply } from './workerClient';

/** What every future game of one solve has in common (payout tables can be long: sent once per solve). */
export type FgsBase = Pick<MultiGame, 'payouts' | 'field'>;
/** `base` comes once per solve, without a game; the requests of the same `solve` then carry only their game. */
export interface FgsHelperRequest { solve: number; base?: FgsBase; game?: MultiGame }
export type FgsHelperReply = Float64Array | null;

let setup: { solve: number; base: FgsBase } | null = null;

self.onmessage = async (e: MessageEvent<FgsHelperRequest & { id: number }>) => {
  const { id, solve, base, game } = e.data;
  try {
    if (base) setup = { solve, base };
    if (!game) { postMessage({ id, result: null } satisfies WorkerReply<FgsHelperReply>); return; }
    if (setup?.solve !== solve) throw new Error('FGS helper: thiếu dữ liệu của lời giải');
    const full = { ...game, ...setup.base };
    const { m } = await getTieMatrix();
    postMessage({ id, result: futureValue(matrixTables(m), full) } satisfies WorkerReply<FgsHelperReply>);
  } catch (err) {
    postMessage({ id, error: (err as Error).message } satisfies WorkerReply<FgsHelperReply>);
  }
};
