// B-44a perf: solve / equities / live memory / grid decode of one tree. ROOT=<checkout> ONLY=solve|mem|grid [CASES=a,b] node --expose-gc node_modules/vite-node/vite-node.mjs qa/scripts/b44a-perf-compare.ts
// Usage: ROOT=<repo> node --expose-gc node_modules/vite-node/vite-node.mjs /tmp/perfcmp/cmp.ts
import { readFileSync } from 'node:fs';
const ROOT = process.env.ROOT!;
const { solvePreflopOpener, evaluatePreflopProfile } = await import(`${ROOT}/src/lib/preflop.ts`);
const { decodeOpener, remapOpenerResult } = await import(`${ROOT}/src/lib/preflopGrid.ts`);
const { PREFLOP_GRID_ID } = await import(`${ROOT}/src/lib/preflopGridId.ts`);
const { preflopEquities } = await import(`${ROOT}/src/lib/preflopStudy.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const m = shippedTieMatrix();
const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const time = (fn: () => unknown, runs: number, warm = 1) => { for (let i = 0; i < warm; i++) fn(); const t: number[] = []; for (let i = 0; i < runs; i++) { const s = performance.now(); fn(); t.push(performance.now() - s); } return med(t); };
const g = (n: number, stackBb: number, ante: any = { type: 'bb', amount: 1 }) => ({ n, stackBb, ante, openBb: 2 });
const out: Record<string, any> = {};
const ONLY = process.env.ONLY;
const cases: [string, any, number][] = [
  ['8max.25bb.utg', g(8, 25), 0], ['9max.60bb.utg', g(9, 60), 0], ['8max.25bb.btn', g(8, 25), 5], ['hu.40bb', g(2, 40), 0],
  ['9max.40bb.utg', g(9, 40), 0], ['hu.50bb', g(2, 50), 0], ['9max.19bb.classic.utg', g(9, 19, { type: 'classic', amount: 0.5 }), 0],
  ['9max.60bb.hj', g(9, 60), 4], ['6max.60bb.co', g(6, 60), 3], ['9max.15bb.utg', g(9, 15), 0],
];
if (!ONLY || ONLY === 'solve') for (const [id, game, k] of cases.filter(([id]) => !process.env.CASES || process.env.CASES.split(',').includes(id))) {
  const r = solvePreflopOpener(m, game, k);
  out[id] = { ms: Math.round(time(() => solvePreflopOpener(m, game, k), 3, 0)), it: r.iterations, expl: +r.exploitability.toFixed(4), msPerIt: 0 };
  out[id].msPerIt = +(out[id].ms / r.iterations).toFixed(2);
  const eq = time(() => preflopEquities(m, r), 7, 1);
  out[id].eqMs = +eq.toFixed(2);
  out[id].eqBytes = JSON.stringify(preflopEquities(m, r)).length;
}
const gc = (globalThis as any).gc;
if (!ONLY || ONLY === 'mem') {
  const mem = () => { const u = process.memoryUsage(); return u.heapUsed + u.arrayBuffers; };
  for (const [id, game, k] of [['9max.60bb.utg', g(9, 60), 0], ['9max.19bb.classic.utg', g(9, 19, { type: 'classic', amount: 0.5 }), 0]] as [string, any, number][]) {
    gc(); gc(); const base = mem(); let live = 0; let samples = 0;
    solvePreflopOpener(m, game, k, { onProgress: (it: number) => { if (it % 50 === 0) { gc(); samples++; live = Math.max(live, mem() - base); } } });
    out['live.' + id] = { MB: +(live / 2 ** 20).toFixed(2), samples };
  }
}
if (!ONLY || ONLY === 'grid') {
  for (const [name, k, n] of [['pf-bb1-ring-o2-s40.json', 0, 9], ['pf-bb1-ring-o2-s60.json', 0, 9], ['pf-bb1-ring-o2-s25.json', 5, 9]] as [string, number, number][]) {
    const f = JSON.parse(readFileSync(`${ROOT}/public/preflop/${PREFLOP_GRID_ID}/${name}`, 'utf8'));
    let res: any;
    const dec = () => { const d = decodeOpener(f, k); res = remapOpenerResult(evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, { iterations: d.iterations, target: d.target }), n); return res; };
    const tDec = time(dec, 9, 2);
    const tEq = time(() => preflopEquities(m, res), 9, 2);
    out[`grid.${name}.k${k}`] = { decodeEvalMs: +tDec.toFixed(2), equitiesMs: +tEq.toFixed(2), totalMs: +(tDec + tEq).toFixed(2) };
  }
}
console.log(JSON.stringify(out));
