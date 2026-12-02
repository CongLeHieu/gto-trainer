// QA round B-2 (tester): denormal / overflow stacks in icmReport. Run: npx tsx qa/scripts/b2-denormal.mts
import { icmReport } from '../../src/lib/icm';
import { sitePreset } from '../../src/lib/tournament';
const pay = sitePreset('gg').payouts;
for (const [stacks, others] of [
  [[1e-320, 10], { count: 8, stack: 25 }], [[1e-320, 30], { count: 8, stack: 25 }], [[1e-320, 10], undefined], [[1e308, 1e308], undefined], [[1e308, 1e308], { count: 8, stack: 25 }],
] as const) {
  const r = icmReport({ stacks: [...stacks], payouts: pay, others: others as any });
  console.log(JSON.stringify(stacks), JSON.stringify(others), 'eq', r.equity, 'othersEach', r.groupEach[0], 'chipShare', r.chipShare, 'bf01', r.matrix.bf[0][1]);
}
