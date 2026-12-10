// Loader of the shipped preflop grid (src/lib/preflop-charts/*.json, B-43): one lazy chunk per (table, ante, open,
// stack), ≈ 10 KB gz, fetched the first time a Study view needs it. Runs in the worker: the strategies of one opener
// are decoded, then their EVs and exploitability are recomputed against the requested game (solvePreflopOpener with
// `fixed`: no iteration, ≈ 5–40 ms). A failed fetch is not cached (lazy): the next request tries again.
import { lazy } from './lru';
import { PreflopGame, PreflopOpenerResult, solvePreflopOpener } from './preflop';
import { checkGridFile, decodeOpener, GridFile, gridSource, shiftFreqs } from './preflopGrid';
import type { TieEquityMatrix } from './chips';

const files = import.meta.glob<GridFile>('./preflop-charts/*.json', { import: 'default' });
const grid = new Map(Object.entries(files).map(([path, load]) => [path, lazy(() => load().then((f) => { checkGridFile(f); return f; }))]));

/** Whether opener k of game g is shipped (no fetch). */
export const isShippedPreflop = (g: PreflopGame, k: number): boolean => {
  const src = gridSource(g, k);
  return !!src && grid.has(`./preflop-charts/${src.file}.json`);
};

/**
 * The shipped solution of opener k of game g, null when it is not shipped. `iterations` and the convergence are those
 * of the offline solve; `exploitability` is that of the shipped (quantized) strategies in this game.
 */
export async function loadShippedPreflop(m: TieEquityMatrix, g: PreflopGame, k: number): Promise<PreflopOpenerResult | null> {
  const src = gridSource(g, k);
  const load = src && grid.get(`./preflop-charts/${src.file}.json`);
  if (!src || !load) return null;
  const file = await load();
  const op = file.openers.find((o) => o.k === src.k);
  if (!op) return null;
  const fixed = shiftFreqs(decodeOpener({ ...g, n: file.game.n }, src.k, op.s), src.shift, g.n);
  const res = solvePreflopOpener(m, g, k, { fixed, target: file.target });
  return { ...res, iterations: op.it };
}
