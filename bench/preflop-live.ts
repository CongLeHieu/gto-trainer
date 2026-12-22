// Perf B-44a F-5: preflop.solve.liveMemory in a FRESH process (spawned by core.bench.ts). Measured inside core.bench.ts
// after the earlier cases it read 0.000 MB in every run (B-43 .. B-44a): the post-GC baseline still held memory freed
// later, so every sample was below it and the 16 MB budget guarded nothing. Here the baseline is the matrix only.
// Prints the live heap + array buffers after a full GC every 50 iterations of the 9-max 60bb UTG solve, in MB.
import { solvePreflopOpener } from '../src/lib/preflop';
import { shippedTieMatrix } from '../tests/helpers';

const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) throw new Error('run with node --expose-gc');
const m = shippedTieMatrix();
const mem = () => { const u = process.memoryUsage(); return u.heapUsed + u.arrayBuffers; };
gc(); gc();
const base = mem();
let live = 0;
solvePreflopOpener(m, { n: 9, stackBb: 60, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0, {
  onProgress: (it) => { if (it % 50 === 0) { gc(); live = Math.max(live, mem() - base); } },
});
console.log(`LIVE_MB ${(live / 2 ** 20).toFixed(3)}`);
