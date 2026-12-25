// B-46 poker-critic: the ICM code path (linear: false) with identity utility must reproduce chipEV; a concave utility must tighten stack-offs.
import { withTies } from '../../src/lib/chips';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import a from '../../src/lib/equity-matrix.json';
import b from '../../src/lib/equity-ties.json';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { HAND_CLASSES as T } from '../../src/lib/hands';
const m: any = withTies(loadEquityMatrix(a as any), b as any);
const mix = (s: any, w?: any) => { let t = 0; const o = s.actions.map(() => 0); T.forEach((c, h) => { const q = c.combos.length * (w ? w[h] : 1); t += q; s.freq.forEach((f: any, i: number) => (o[i] += q * f[h])); }); return s.actions.map((x: string, i: number) => `${x} ${(100 * o[i] / t).toFixed(1)}`).join(' '); };
for (const n of [8, 2]) for (const S of [12, 15, 25]) {
  const g: any = { n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true }, j = n - 1;
  const run = (payoff?: any) => solvePreflopOpener(m, g, n - 2, { target: 0.001, maxIterations: 3000, ...(payoff ? { payoff } : {}) } as any) as any;
  const base = run(), id = run({ util: (s: readonly number[]) => Float64Array.from(s), linear: false }), cc = run({ util: (s: readonly number[]) => Float64Array.from(s, (v) => S * Math.sqrt(Math.max(0, v) / S) * 2), linear: false });
  let d = 0; for (let h = 0; h < 169; h++) { const q = (r: any) => Math.max(...r.open.ev.map((e: any) => e[h])); d = Math.max(d, Math.abs(q(base) - q(id))); }
  for (const [l, r] of [['chipEV', base], ['identity', id], ['concave', cc]] as const) console.log(`n${n} ${S}bb ${l}: ${mix(r.open)} | BB vs limp ${mix(r.vsLimp[j])} | SB vs limp-jam ${mix(r.vsLimpJam[j], r.open.freq[1])} ex ${r.exploitability.toFixed(4)} ${r.converged}`);
  console.log(`   max |best EV diff| identity vs chipEV ${d.toFixed(4)}`);
}
