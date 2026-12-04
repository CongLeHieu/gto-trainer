// Lazily loaded equity data shared by the Web Workers (worker.ts, chartWorker.ts): each worker loads its own copy on
// its first request that needs it. The ~85 KB matrix JSON is its own chunk; the multiway solver adds the tie
// probabilities (a tie splits the pot, ~20 KB gz; withTies from the shared chips.ts chunk, so the preflop path does not
// load the push/fold solver's chunk). One object per worker, so the solvers' per-matrix tables are built once.
import { loadEquityMatrix } from './pushfold';
import { lazy } from './lru';

export const getMatrix = lazy(() =>
  import('./equity-matrix.json').then(({ default: d }) => ({ m: loadEquityMatrix(d), samplesPerPair: d.samplesPerPair })));

export const getTieMatrix = lazy(() =>
  Promise.all([getMatrix(), import('./equity-ties.json'), import('./chips')])
    .then(([{ m, samplesPerPair }, ties, { withTies }]) => ({ m: withTies(m, ties.default), samplesPerPair })));
