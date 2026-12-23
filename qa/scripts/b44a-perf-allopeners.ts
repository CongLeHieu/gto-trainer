// B-44a perf: every opener of a table solved in sequence (the B-44b backward ICM solve needs all of them). ROOT=<checkout> node node_modules/vite-node/vite-node.mjs qa/scripts/b44a-perf-allopeners.ts
const ROOT = process.env.ROOT!;
const { solvePreflopOpener } = await import(`${ROOT}/src/lib/preflop.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const m = shippedTieMatrix();
for (const [n, s] of [[9, 60], [9, 40], [8, 25]]) {
  const g = { n, stackBb: s, ante: { type: 'bb', amount: 1 }, openBb: 2 };
  solvePreflopOpener(m, g, n - 2);
  const t0 = performance.now(); const per: number[] = [];
  for (let k = 0; k <= n - 2; k++) { const t = performance.now(); solvePreflopOpener(m, g, k); per.push(Math.round(performance.now() - t)); }
  console.log(`${n}max ${s}bb all ${n - 1} openers: ${Math.round(performance.now() - t0)} ms [${per.join(', ')}]`);
}
