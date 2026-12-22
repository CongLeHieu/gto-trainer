// DRILL-1 perf review probe (performance-engineer): real parallel scaling of the ICM payoff table with the pool's pull
// schedule on worker_threads (1 / 3 / 4 threads = 2 / 4 / 8 cores: icmPoolSize 0 / 2 / 3 helpers + the solving worker),
// payload per helper message, and the DP layers retained per thread.
// Usage: node node_modules/vite-node/vite-node.mjs qa/scripts/drill1-perf-pool.mts   (bundles icm.ts for the threads)
import { buildSync } from 'esbuild';
import { Worker } from 'node:worker_threads';
import { serialize } from 'node:v8';
import { loadavg } from 'node:os';
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, generateSpot } from '../../src/lib/drill';
import { icmPartEquity } from '../../src/lib/icm';
import { icmBudget, icmOutcomes, poolOrder, listScheduleMakespan, MultiGame } from '../../src/lib/pushfoldMulti';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';

const out = '/tmp/drill1-icm-thread.mjs';
buildSync({
  stdin: { contents: `import { parentPort } from 'node:worker_threads'; import { icmPartEquity } from './src/lib/icm.ts';
parentPort.on('message', (m) => { if (m === 'mem') { globalThis.gc?.(); parentPort.postMessage({ mem: process.memoryUsage().arrayBuffers }); return; } parentPort.postMessage({ id: m.id, r: icmPartEquity(m.req) }); });`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error',
});

type T = { w: Worker; call: (req: unknown) => Promise<unknown>; mem: () => Promise<number> };
const mk = (): T => {
  const w = new Worker(out);
  let id = 0; const pend = new Map<number, (v: unknown) => void>(); let memRes: ((v: number) => void) | null = null;
  w.on('message', (m) => { if ('mem' in m) memRes?.(m.mem); else { pend.get(m.id)!(m.r); pend.delete(m.id); } });
  return { w, call: (req) => new Promise((res) => { const i = id++; pend.set(i, res); w.postMessage({ id: i, req }); }), mem: () => new Promise((res) => { memRes = res; w.postMessage('mem'); }) };
};

const games: [string, MultiGame][] = [];
const base1k = withFieldSize(sitePreset('gg'), 1000);
const bubble9 = { ...defaultDrillConfig(base1k), stage: 'bubble' as const, model: 'icm' as const, tableSize: 9, pko: true, stacks: 'random' as const, minBb: 5, maxBb: 15, nodes: ['open', 'call'] as ('open' | 'call')[] };
for (const s of [100, 103, 106]) games.push([`9max PKO bubble 1k seed ${s}`, generateSpot(base1k, bubble9, rng(s)).game]);
const base100k = withFieldSize(sitePreset('gg'), 100000);
games.push(['9max bubble 100k field seed 1', generateSpot(base100k, { ...bubble9, pko: false }, rng(1)).game]);

const threads: T[] = [mk(), mk(), mk()];
console.log(`loadavg ${loadavg().map((x) => x.toFixed(2)).join(' ')}`);
for (const [name, g] of games) {
  const lists = poolOrder(g, icmOutcomes(g));
  const budget = icmBudget(g);
  const req = { payouts: g.payouts!, field: g.field, budget };
  const msgBytes = serialize({ ...req, lists: [lists[0]] }).length;
  const times = lists.map((f) => { const t = performance.now(); icmPartEquity({ ...req, lists: [f] }); return performance.now() - t; });
  const serial = times.reduce((a, b) => a + b, 0);
  const row = [`${name}: ${lists.length} lists, payouts ${g.payouts!.length}, field groups ${g.field?.length ?? 0}, msg ${(msgBytes / 1024).toFixed(1)} KB, serial ${serial.toFixed(0)} ms, model makespan 3/4 thr ${listScheduleMakespan(times, 3).toFixed(0)}/${listScheduleMakespan(times, 4).toFixed(0)} ms`];
  for (const nHelp of [2, 3]) {
    const t0 = performance.now();
    let next = 0;
    const helperLoop = async (h: T) => { while (next < lists.length) await h.call({ ...req, lists: [lists[next++]] }); };
    const own = async () => { while (next < lists.length) { await new Promise((r) => setImmediate(r)); if (next >= lists.length) break; icmPartEquity({ ...req, lists: [lists[next++]] }); } };
    await Promise.all([...threads.slice(0, nHelp).flatMap((h) => [helperLoop(h), helperLoop(h)]), own()]);
    const dt = performance.now() - t0;
    row.push(`real ${nHelp + 1} thr ${dt.toFixed(0)} ms (speed-up ${(serial / dt).toFixed(2)}x)`);
  }
  console.log(row.join('; '));
}
(globalThis as { gc?: () => void }).gc?.();
const mems = await Promise.all(threads.map((t) => t.mem()));
console.log(`arrayBuffers retained after GC: main ${(process.memoryUsage().arrayBuffers / 2 ** 20).toFixed(1)} MB, threads ${mems.map((m) => (m / 2 ** 20).toFixed(1)).join(' / ')} MB`);
console.log(`loadavg ${loadavg().map((x) => x.toFixed(2)).join(' ')}`);
threads.forEach((t) => t.w.terminate());
