// Tiny benchmark harness shared by bench/*.bench.ts (run with vite-node, see `npm run bench`).
// Each benchmark records one headline metric; bench/check.mjs compares it with bench/budgets.json.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createRecorder, median } from './common.mjs';

export type Unit = 'ms' | 'ops/s' | 'MB' | 'KB' | 'load';
export interface BenchResult {
  id: string;
  value: number;
  unit: Unit;
  /** 'lower' = smaller is better (time, size); 'higher' = throughput. */
  better: 'lower' | 'higher';
  note?: string;
}

const { results, record } = createRecorder();
export { record };

/** Median wall time (ms) of `runs` calls after `warmup` calls. */
export function timeMs(fn: () => unknown, runs = 5, warmup = 1): number {
  for (let i = 0; i < warmup; i++) fn();
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const s = performance.now();
    fn();
    t.push(performance.now() - s);
  }
  return median(t);
}

/** Heap growth (MB) retained by the value returned from `fn` (needs node --expose-gc for accuracy). */
export function retainedMB(fn: () => unknown): number {
  const gc = (globalThis as { gc?: () => void }).gc;
  gc?.();
  const mem = () => { const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers; }; // typed arrays live in arrayBuffers
  const before = mem();
  const keep = fn();
  gc?.();
  const after = mem();
  void keep;
  return Math.max(0, (after - before) / 2 ** 20);
}

export function flush(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(results, null, 2));
}
