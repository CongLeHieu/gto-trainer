// DRILL-1 perf review probe: interleaved A/B of origin/main icm.ts (/tmp/icmmain) vs this branch's icm.ts (copy with
// `layers` exported, /tmp/icmcopy) on the ICM-tab bench inputs, plus the DP layers the branch keeps after each.
// Usage: node node_modules/vite-node/vite-node.mjs qa/scripts/drill1-perf-icm-ab.mts
import { generatePayouts, PAYOUT_CURVES } from '../../src/lib/tournament';
// @ts-expect-error probe-only copies outside the project
import * as A from '/tmp/icmmain/src/lib/icm.ts';
// @ts-expect-error probe-only copies outside the project
import * as B from '/tmp/icmcopy/src/lib/icm.ts';

const ft = generatePayouts(1000, PAYOUT_CURVES.top15);
const p10k = generatePayouts(10_000, PAYOUT_CURVES.top15);
const p100k = generatePayouts(100_000, PAYOUT_CURVES.top15);
const p256 = generatePayouts(2000, PAYOUT_CURVES.top15).slice(0, 256);
const stacks = [40, 35, 30, 25, 20, 18, 15, 12, 5];
const s10 = Array.from({ length: 10 }, (_, i) => 10 + 7 * i);
const cases: [string, (m: typeof B) => unknown][] = [
  ['icm.exact.N16', (m) => m.icmEquity(Array.from({ length: 16 }, (_, i) => 5 + i), ft)],
  ['icm.tableField.N9.left5000', (m) => m.icm(stacks, p10k, { count: 4991, stack: 25 })],
  ['icm.tableField.N9.left50000', (m) => m.icm(stacks, p100k, { count: 49_991, stack: 25 })],
  ['icm.report.N9.bubble1501', (m) => m.icmReport({ stacks, payouts: p10k, others: { count: 1492, stack: 25 } })],
  ['icm.report.N9.left50000', (m) => m.icmReport({ stacks, payouts: p100k, others: { count: 49_991, stack: 25 } })],
  ['icm.report.N10.matrixBoundary256', (m) => m.icmReport({ stacks: s10, payouts: p256, others: { count: 255, stack: 40 } })],
];
const t = (f: () => unknown) => { const t0 = performance.now(); f(); return performance.now() - t0; };
for (const [id, f] of cases) {
  const a: number[] = [], b: number[] = [];
  f(A); f(B);
  for (let i = 0; i < 5; i++) { a.push(t(() => f(A))); b.push(t(() => f(B))); }
  const med = (x: number[]) => [...x].sort((p, q) => p - q)[2];
  // Same result?
  const ra = JSON.stringify(f(A)), rb = JSON.stringify(f(B));
  console.log(`${id}: main ${med(a).toFixed(2)} ms, branch ${med(b).toFixed(2)} ms (${((med(b) / med(a) - 1) * 100).toFixed(1)}%), identical ${ra === rb}, kept layers ${(((B.layers[0].length + B.layers[1].length) * 8) / 2 ** 20).toFixed(2)} MB`);
}
