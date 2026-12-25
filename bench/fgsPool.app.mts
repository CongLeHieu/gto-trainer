// B-68: pooled 9-max FGS solve and its cancel latency in the browser, against an already served production build.
// Usage: npx vite preview --bypass-lock --port 4176, then: node node_modules/vite-node/dist/cli.mjs bench/fgsPool.app.mts [baseUrl]
// (not in npm run bench). Writes bench/results/fgsPool.json. The worker is driven directly (its own 'pushfoldMulti' request).
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import { generatePayouts, PAYOUT_CURVES } from '../src/lib/tournament';
import { flush, record } from './harness';
import { median } from './common.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] ?? 'http://localhost:4176/';
const assets = new URL('../dist/assets/', import.meta.url).pathname;
const worker = readdirSync(assets).find((f) => /^worker-.*\.js$/.test(f));
const game = {
  stacks: [12, 8, 15, 6, 10, 20, 5, 9, 14], ante: { type: 'bb', amount: 1 }, mode: 'icm',
  payouts: generatePayouts(1000, PAYOUT_CURVES.top15), field: { count: 151, stack: 12 }, fgs: 1,
};

const browser = await chromium.launch();
/** Fresh page, matrix and solver chunk warm; time to the reply (cancelAt 0), or from the cancel to the reply. */
const run = async (cores: number, cancelAt: number): Promise<number> => {
  const page = await browser.newPage();
  await page.goto(base);
  const ms = await page.evaluate(async ({ url, game, cores, cancelAt }: { url: string; game: { fgs: number }; cores: number; cancelAt: number }) => {
    const w = new Worker(url, { type: 'module' });
    const ask = (id: number, g: object, onSent = () => {}) => new Promise<{ error?: string; cancelled?: true }>((resolve) => {
      w.onmessage = (e) => { if (e.data.id === id && !e.data.progress && !e.data.started) resolve(e.data); };
      w.postMessage({ id, kind: 'pushfoldMulti', game: g, cores });
      onSent();
    });
    await ask(1, { ...game, fgs: 0 });
    let t0 = performance.now();
    const r = await ask(2, game, () => {
      if (cancelAt) setTimeout(() => { t0 = performance.now(); w.postMessage({ kind: 'cancel', target: 2 }); }, cancelAt);
    });
    const t = performance.now() - t0;
    w.terminate();
    if (r.error || !!r.cancelled !== cancelAt > 0) throw new Error(`unexpected reply: ${r.error ?? JSON.stringify(Object.keys(r))}`);
    return t;
  }, { url: `/assets/${worker}`, game, cores, cancelAt });
  await page.close();
  return ms;
};
const solve = [], cancel = [];
for (let i = 0; i < 3; i++) solve.push(await run(4, 0));
for (let i = 0; i < 5; i++) cancel.push(await run(4, 1500));
record({ id: 'app.fgs.9max.pooled', value: median(solve), unit: 'ms', better: 'lower', note: `4 cores (2 helpers, cold); runs ${solve.map((x) => x.toFixed(0)).join(', ')}` });
record({ id: 'app.fgs.9max.cancel.max', value: Math.max(...cancel), unit: 'ms', better: 'lower', note: 'cancel after 1.5 s -> reply, worst of 5' });
await browser.close();
flush(new URL('./results/fgsPool.json', import.meta.url).pathname);
