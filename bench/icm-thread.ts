// Helper thread of the DRILL-2 F-2 pull-schedule bench (core.bench.ts bundles it with Vite into bench/results/).
import { parentPort } from 'node:worker_threads';
import { icmPartEquity } from '../src/lib/icm';

let base: Omit<Parameters<typeof icmPartEquity>[0], 'lists'>;
parentPort!.on('message', (m) => {
  if (m.base) base = m.base;
  parentPort!.postMessage({ id: m.id, r: icmPartEquity({ ...base, lists: m.lists }) });
});
