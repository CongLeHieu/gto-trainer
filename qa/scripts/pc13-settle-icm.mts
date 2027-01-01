// Damped best responses with the branch's own manyCallers, from the one-caller solution (no width tables): where do the ranges settle?
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { manyCallers } from '../../src/lib/manyCallers';
import { A, f, ix, lab, real, solve, w } from './pc13-lib.mts';
const [stacks, bb, iters, ante] = [process.argv[2].split(',').map(Number), +process.argv[3], +(process.argv[4] ?? 14), (process.argv[5] ?? 'bb') as 'bb'];
const g: any = { stacks, ante: A[ante], mode: 'icm', payouts: Array.from({ length: 30 }, (_, i) => (30 - i) / 465), field: [{ count: 30, stack: 20 }] }, n = stacks.length;
if (bb) { const b = { units: Array(n).fill(1), share: .5, progressive: .5, buyIn: 1 } as any; b.buyIn = bb / bountyPayoff({ bounty: b }, 1); g.bounty = b; }
const r = solve(g), c = real(g, r), s: any = { push: r.push.map((x: any) => [...x]), call: r.call.map((a: any) => a.map((x: any) => [...(x ?? [])])), forced: r.forced };
const blind = stacks.map((_, p) => p === n - 1 ? 1 : p === n - 2 ? .5 : 0);
const vf = stacks.map((x, p) => (ante === "bb" && p === n - 1 ? x - 1 : x) - blind[p]); function foldOf(p: number) { return vf[p]; }
for (let t = 1; t <= iters; t++) { const step = Math.max(2 / (t + 2), 0.12);
  for (let k = n - 2; k >= 0; k--) {
    for (let j = k + 1; j < n; j++) if (!r.forced[k][j]) { const e = manyCallers(g, s, { action: 'call', hero: j, opener: k }, 2500, t); if (e) s.call[k][j] = s.call[k][j].map((x: number, h: number) => x + step * ((e.ev[h] > e.fold! ? 1 : 0) - x)); }
    const e = manyCallers(g, s, { action: 'open', hero: k, opener: k }, 2500, t)!; s.push[k] = s.push[k].map((x: number, h: number) => x + step * ((e.ev[h] > e.fold! ? 1 : 0) - x));
  } }
console.log(`[${stacks}] bounty ${bb} ${ante}: one-caller / cut / settled`);
for (let k = 0; k < n - 1; k++) console.log(` ${lab(n)[k]} shove ${f(w(r.push[k]))}/${f(w(c.push[k]))}/${f(w(s.push[k]))}  calls ${[...Array(n - 1 - k).keys()].map((i) => `${lab(n)[k + 1 + i]} ${f(w(r.call[k][k + 1 + i]))}/${f(w(c.call[k][k + 1 + i]))}/${f(w(s.call[k][k + 1 + i]))}`).join(' | ')}`);
if (process.argv[6]) { const [k, j] = process.argv[6].split('-').map(Number), nd = { action: k === j ? 'open' : 'call', hero: j, opener: k } as any;
  const a = manyCallers(g, c, nd, 100000, 99)!, b = manyCallers(g, s, nd, 100000, 99)!, one = k === j ? r.evs!.push[k] : r.evs!.call[k][j];
  console.log(` ${lab(n)[j]} EV - fold, hand: one-caller / vs cut ranges / vs settled ranges`);
  for (const l of process.argv[7].split(',')) console.log(`  ${l} ${[one[ix(l)], a.ev[ix(l)], b.ev[ix(l)]].map((x) => f(x - vf[j], 2)).join(' / ')}`); }
