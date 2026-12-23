// chipEV output parity branch vs main: full default solve, prints iterations, time, and a hash of the result.
const ROOT = process.env.ROOT!;
const { solvePreflopOpener } = await import(`${ROOT}/src/lib/preflop.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const { createHash } = await import('node:crypto');
const m = shippedTieMatrix();
const cases: [number, number, any, number][] = [
  [9, 60, { type: 'bb', amount: 1 }, 0], [9, 40, { type: 'bb', amount: 1 }, 0], [8, 25, { type: 'bb', amount: 1 }, 0],
  [8, 25, { type: 'bb', amount: 1 }, 5], [2, 40, { type: 'bb', amount: 1 }, 0], [9, 19, { type: 'classic', amount: 0.5 }, 0],
];
for (const [n, s, ante, k] of cases) {
  const g = { n, stackBb: s, ante, openBb: 2 };
  let best = Infinity, res: any;
  for (let r = 0; r < Number(process.env.RUNS ?? 2); r++) { const t = performance.now(); res = solvePreflopOpener(m, g, k); best = Math.min(best, performance.now() - t); }
  const h = createHash('sha1').update(JSON.stringify(res, (_k, v) => (v instanceof Float64Array || v instanceof Float32Array || v instanceof Uint8Array ? Array.from(v) : v))).digest('hex').slice(0, 12);
  console.log(`${n}max ${s}bb ${ante.type}${ante.amount} k${k}: it=${res.iterations} expl=${res.exploitability?.toExponential?.(4)} ${best.toFixed(0)} ms hash=${h}`);
}
