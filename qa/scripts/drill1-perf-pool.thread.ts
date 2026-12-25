// Helper thread of drill1-perf-pool.mts (bundled with Vite at run time).
import { parentPort } from 'node:worker_threads';
import { icmPartEquity } from '../../src/lib/icm';

parentPort!.on('message', (m) => {
  if (m === 'mem') { globalThis.gc?.(); parentPort!.postMessage({ mem: process.memoryUsage().arrayBuffers }); return; }
  parentPort!.postMessage({ id: m.id, r: icmPartEquity(m.req) });
});
