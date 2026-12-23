// usage: WASMS=a.wasm,b.wasm SPOTS=wide_s1_st30,wide_s2_st60 ITERS=10 vite-node wab.ts
import { readFileSync } from 'node:fs';
const wasms = process.env.WASMS!.split(',');
const spots = (process.env.SPOTS ?? 'wide_s1_st30').split(',');
const iters = Number(process.env.ITERS ?? 10);
const mods = wasms.map((w) => new WebAssembly.Module(readFileSync(w)));
type X = { memory: WebAssembly.Memory; pf_alloc(n: number): number; pf_free(p: number, n: number): void; pf_new(p: number, n: number): number; pf_run(h: number, n: number): void; pf_exploitability(h: number): number; pf_destroy(h: number): void };
const best: Record<string, { cfr: number; br: number; e: number }> = {};
for (let r = 0; r < Number(process.env.ROUNDS ?? 3); r++) for (const sp of spots) for (let i = 0; i < mods.length; i++) {
  const x = new WebAssembly.Instance(mods[i], {}).exports as unknown as X;
  const input = new Float64Array(readFileSync(`/tmp/pfscripts/${sp}.bin`).buffer.slice(0));
  const p = x.pf_alloc(input.length); new Float64Array(x.memory.buffer, p, input.length).set(input);
  const h = x.pf_new(p, input.length); x.pf_free(p, input.length);
  x.pf_run(h, 2); // tier-up
  let t = performance.now(); x.pf_run(h, iters); const cfr = (performance.now() - t) / iters;
  t = performance.now(); const e = x.pf_exploitability(h); const br = performance.now() - t;
  x.pf_destroy(h);
  const k = `${sp} ${wasms[i]}`;
  const b = best[k];
  best[k] = { cfr: Math.min(cfr, b?.cfr ?? Infinity), br: Math.min(br, b?.br ?? Infinity), e };
}
for (const [k, v] of Object.entries(best)) console.log(`${k}: cfr ${v.cfr.toFixed(2)} ms/it, BR ${v.br.toFixed(1)} ms, expl@${iters + 2} ${v.e.toFixed(6)}%`);
