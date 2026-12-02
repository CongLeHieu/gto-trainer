// QA round B-2 (reviewer): merged-field approximation error and exact-matrix worst-case time. Run: npx vite-node qa/scripts/reviewer-B2-merged.ts
import { icm, bubbleFactorMatrix, icmReport } from '../../src/lib/icm';
import { presetPayouts } from '../../src/lib/tournament';
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);
{
  const field = 30000, pay = presetPayouts('top15' as any, field)!; const k = pay.length;
  const stacks = [60, 4, 30, 2.5, 25, 40, 8, 35, 30, 12];
  const others = { count: k + 1 - stacks.length, stack: 30 };
  const t0 = performance.now(); const ex = icm(stacks, pay, others, { stateBudget: 1 << 30 }); const t1 = performance.now();
  const mg = icm(stacks, pay, others); // default budget → merged
  console.log('equity, t=10, bubble, k=', k, 'default method', mg.method, 'exact took', (t1 - t0).toFixed(0) + 'ms');
  stacks.forEach((s, i) => console.log(` stack ${s}: exact ${ex.equity[i].toExponential(4)} merged ${mg.equity[i].toExponential(4)} rel err ${(rel(mg.equity[i], ex.equity[i]) * 100).toFixed(2)}%`));
}
{
  // Largest exact matrix the tab will run: t=10, rows = 256 (2^18 / 2^10).
  const pay = presetPayouts('top15' as any, 2000)!;
  const stacks = Array.from({ length: 10 }, (_, i) => 5 + i * 7);
  const t0 = performance.now();
  const r = icmReport({ stacks, payouts: pay, others: { count: 255, stack: 30 } });
  console.log('t=10 left=265 paid', pay.length, r.method, r.matrix.method, (performance.now() - t0).toFixed(0) + 'ms');
}
