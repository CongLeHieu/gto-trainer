const ROOT = process.env.ROOT!;
const { solvePreflopOpener } = await import(`${ROOT}/src/lib/preflop.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const fs = await import('node:fs');
const m = shippedTieMatrix();
const out: any = {};
for (const [n, s, k] of [[9, 60, 0], [8, 25, 0], [9, 40, 0]] as const) {
  const res = solvePreflopOpener(m, { n, stackBb: s, ante: { type: 'bb', amount: 1 }, openBb: 2 }, k);
  out[`${n}-${s}-${k}`] = JSON.parse(JSON.stringify(res, (_k, v) => (ArrayBuffer.isView(v) ? Array.from(v as any) : v)));
}
fs.writeFileSync(process.env.OUT!, JSON.stringify(out));
