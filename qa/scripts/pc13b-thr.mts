// Nodes where the one-caller solution stands: how far is it from settled ranges?
import { settledRows, shortStrategy } from '../../src/lib/manyCallers';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { secondCaller } from '../../src/lib/shortRanges';
import { A, f, lab, real, solve, w } from './pc13-lib.mts';
const U = (n: number, s: number) => Array(n).fill(s), ft = [.3,.2,.14,.1,.08,.065,.05,.04,.025], far = { mode: 'icm', payouts: Array.from({ length: 30 }, (_, i) => (30 - i) / 465), field: [{ count: 30, stack: 20 }] };
const B = (n: number, bb: number) => { const b = { units: U(n, 1), share: .5, progressive: .5, buyIn: 1 } as any; b.buyIn = bb / bountyPayoff({ bounty: b }, 1); return { bounty: b }; };
const sets: any = { a: [[U(9,3), { mode: 'icm', payouts: ft }, 0, 'FT9'], ...[3.5,4,5,6].map((s) => [U(6,s), far, 0, 'ITM']), ...[7.5,9].map((s) => [U(8,s), {}, 0, 'chip'])],
  b: [...[9,11,13].map((s) => [U(8,s), B(8,2), 0, 'PKO2']), ...[8,10].map((s) => [U(8,s), B(8,1), 0, 'PKO1']), [[10,10,10,3,10,10], B(6,2), 2, 'PKO2']] };
for (const [stacks, more, k, nm] of sets[process.argv[2]]) { const g = { stacks, ante: A.bb, mode: 'chipEV', ...more } as any, n = stacks.length, r = solve(g, { evs: false }), c = real(g, r), used = !!shortStrategy(g, r, k), s = settledRows(g, c, k, 60, 400), row = (x: any) => `${f(w(x.push))} | ${x.call.slice(k + 1).map((y: any) => f(w(y))).join(' ')}`;
  console.log(`${nm} [${stacks}] ${lab(n)[k]} second caller ${f(secondCaller(r, k, n), 2)} ${used ? 'SETTLED' : 'ONE-CALLER'} used: one ${row({ push: r.push[k], call: r.call[k] })}  settled ${row(s)}`); }
