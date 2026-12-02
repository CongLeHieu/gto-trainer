// QA round B-2 (reviewer): repros for src/lib/icm.ts. Run: npx vite-node qa/scripts/reviewer-B2-repro.ts
import { icm, icmReport, bubbleFactor, bubbleFactorMatrix } from '../../src/lib/icm';
import { generatePayouts, PAYOUT_CURVES, presetPayouts } from '../../src/lib/tournament';

// Brute-force MH where zero-chip players finish last and split the leftover places equally.
function brute(stacks: number[], payouts: number[]): number[] {
  const n = stacks.length, eq = Array(n).fill(0);
  const rec = (left: number[], place: number, prob: number) => {
    if (!left.length) return;
    const tot = left.reduce((a, i) => a + stacks[i], 0);
    if (tot === 0) { let s = 0; for (let d = place; d < n; d++) s += payouts[d] ?? 0; for (const i of left) eq[i] += prob * s / left.length; return; }
    for (const i of left) { if (!stacks[i]) continue; const p = prob * stacks[i] / tot; eq[i] += p * (payouts[place] ?? 0); rec(left.filter((x) => x !== i), place + 1, p); }
  };
  rec([...Array(n).keys()], 0, 1);
  return eq;
}
const maxDiff = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));

console.log('--- 1. exact DP with field vs brute force (field expanded), incl. 0-chip table players');
{
  let worst = 0;
  for (const [stacks, m, so, pay] of [
    [[10, 0, 5], 2, 7, [0.4, 0.25, 0.15, 0.1, 0.1]],
    [[0, 0, 5], 2, 7, [0.4, 0.25, 0.15, 0.1, 0.1]],
    [[3, 9], 3, 4, [0.5, 0.3, 0.2]],
    [[3, 0], 1, 4, [0.5, 0.3, 0.2]],
  ] as [number[], number, number, number[]][]) {
    // icm() validation rejects zero stacks, so go through bubbleFactor-equivalent: reach dpEquity via a module-internal path is not exported;
    // compare only stacks > 0 through icm(), zeros are covered by the BF check below.
    if (stacks.some((s) => s === 0)) continue;
    const r = icm(stacks, pay, { count: m, stack: so });
    const b = brute([...stacks, ...Array(m).fill(so)], pay);
    worst = Math.max(worst, maxDiff(r.equity, b.slice(0, stacks.length)), Math.abs(r.groupEach[0] - b[stacks.length]));
  }
  console.log('max |dp - brute| =', worst);
}

console.log('--- 2. bubble factor with a bust (equal stacks) vs brute force');
{
  const stacks = [10, 10, 5, 20], pay = [0.5, 0.3, 0.2];
  const base = brute(stacks, pay)[0], win = brute([20, 0, 5, 20], pay)[0], lose = brute([0, 20, 5, 20], pay)[0];
  console.log('brute BF', (base - lose) / (win - base), 'lib BF', bubbleFactor(stacks, pay, 0, 1));
  const st2 = [10, 10, 5], pay2 = [0.5, 0.3, 0.2];
  const b0 = brute(st2, pay2)[0], w2 = brute([20, 0, 5], pay2)[0], l2 = brute([0, 20, 5], pay2)[0];
  console.log('field version: brute BF', (b0 - l2) / (w2 - b0), 'lib BF (others count 0)', bubbleFactor(st2, pay2, 0, 1));
  const st3 = [10, 10], o = { count: 1, stack: 5 };
  console.log('field version with others={1,5}: lib BF', bubbleFactor(st3, pay2, 0, 1, o));
}

console.log('--- 3. merged vs exact bubble factors (matrix budget 2^18) for a 9-handed table with short stacks');
{
  const field = 5000;
  const pay = presetPayouts('top15' as any, field)!;
  const k = pay.length;
  const stacks = [60, 4, 30, 2.5, 25, 40, 8, 35, 30];
  const others = { count: k + 1 - stacks.length, stack: 30 };
  for (const [label, budget] of [['merged(2^18)', 1 << 18], ['exact', 1 << 30]] as const) {
    const t0 = performance.now();
    const m = bubbleFactorMatrix(stacks, pay, others, { stateBudget: budget });
    console.log(label, m.method, 'k=', k, 'BF[0][1] (60 vs 4)=', m.bf[0][1].toFixed(4), 'BF[1][0]=', m.bf[1][0].toFixed(4), 'BF[2][4]=', m.bf[2][4].toFixed(4), 'BF[6][3]=', m.bf[6][3].toFixed(4), (performance.now() - t0).toFixed(0) + 'ms');
  }
  const ex = icm(stacks, pay, others, { stateBudget: 1 << 30 }), mg = icm(stacks, pay, others, { stateBudget: 1 });
  console.log('equity exact vs merged max diff (pool frac):', maxDiff(ex.equity, mg.equity).toExponential(3), 'rel to eq', (maxDiff(ex.equity, mg.equity) / Math.min(...ex.equity)).toExponential(2));
}

console.log('--- 4. worst-case timings of icmReport (what the tab posts)');
for (const [t, left, field] of [[9, 400, 3000], [10, 400, 3000], [10, 4000, 30000], [10, 20000, 100000], [10, 100000, 100000]] as const) {
  const pay = presetPayouts('top15' as any, field)!;
  const t0 = performance.now();
  const r = icmReport({ stacks: Array.from({ length: t }, (_, i) => 5 + i * 7), payouts: pay, others: { count: left - t, stack: 30 } });
  console.log(`t=${t} left=${left} paid=${pay.length}`, r.method, r.matrix.method, (performance.now() - t0).toFixed(0) + 'ms');
}

console.log('--- 5. Monte Carlo (n > 18) bubble factor with a bust and more paid places than live players');
{
  const stacks = Array.from({ length: 20 }, (_, i) => 10 + i);
  const pay = Array(20).fill(1 / 20); // flat 20 places (satellite-like)
  try { console.log('BF MC flat', bubbleFactor(stacks, pay, 0, 1)); } catch (e) { console.log('throw', (e as Error).message); }
}

console.log('--- 6. overflow');
console.log(JSON.stringify(icm([1e308, 1e308], [0.6, 0.4]).equity));
