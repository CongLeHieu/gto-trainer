// Loader of the shipped preflop grid (src/lib/preflop-charts/*.json, B-43): one lazy chunk per (table, ante, open,
// stack), ≈ 10 KB gz, fetched the first time a Study view needs it. Runs in the worker: the strategies of one opener
// are decoded, then their EVs and exploitability are recomputed against the requested game (solvePreflopOpener with
// `fixed`: no iteration, ≈ 5–40 ms). A failed fetch is not cached (lazy): the next request tries again.
import { lazy } from './lru';
import { PreflopFreqs, PreflopGame, PreflopOpenerResult, solvePreflopOpener } from './preflop';
import { checkGridFile, decodeOpener, GridFile, gridSource, shiftFreqs } from './preflopGrid';
import type { TieEquityMatrix } from './chips';

const files = import.meta.glob<GridFile>('./preflop-charts/*.json', { import: 'default' });
const grid = new Map(Object.entries(files).map(([path, load]) => [path, lazy(() => load().then((f) => { checkGridFile(f); return f; }))]));

/** Opener k of game g as shipped (fetch + decode, no matrix needed), null when it is not shipped. */
export interface ShippedOpener { fixed: PreflopFreqs; target: number; iterations: number }
export async function fetchShippedPreflop(g: PreflopGame, k: number): Promise<ShippedOpener | null> {
  const src = gridSource(g, k);
  if (!src) return null;
  const load = grid.get(`./preflop-charts/${src.file}.json`);
  if (!load) return null;
  const file = await load();
  const op = file.openers.find((o) => o.k === src.k);
  if (!op) return null;
  return { fixed: shiftFreqs(decodeOpener({ ...g, n: file.game.n }, src.k, op.s), src.shift, g.n), target: file.target, iterations: op.it };
}

/**
 * The solution of a shipped opener in game g: EVs, exploitability and convergence of the shipped (quantized)
 * strategies; `iterations` is the offline solve's.
 */
export function evaluateShipped(m: TieEquityMatrix, g: PreflopGame, k: number, s: ShippedOpener): PreflopOpenerResult {
  return { ...solvePreflopOpener(m, g, k, { fixed: s.fixed, target: s.target }), iterations: s.iterations };
}

/** fetchShippedPreflop + evaluateShipped (null when not shipped). */
export async function loadShippedPreflop(m: TieEquityMatrix, g: PreflopGame, k: number): Promise<PreflopOpenerResult | null> {
  const s = await fetchShippedPreflop(g, k);
  return s && evaluateShipped(m, g, k, s);
}
