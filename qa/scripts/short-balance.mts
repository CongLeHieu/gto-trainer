// Balance test of the played-out push/fold nodes (B-136): every seat answers the others' ranges again and again; the widths should stay near
// the tables of shortRanges.ts. npx vite-node qa/scripts/short-balance.mts [stack] [rounds] [bb | none]
import { manyCallers } from '../../src/lib/manyCallers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const S = +(process.argv[2] ?? 5), T = +(process.argv[3] ?? 12), A = process.argv[4] ?? 'bb', BB = A === 'bb' ? 2 : 1, g = { stacks: Array(8).fill(S), ante: { type: A, amount: A === 'bb' ? 1 : 0 }, mode: 'chipEV' } as never;
const x = realStrategy(g, solveMultiPushFold(shippedTieMatrix(), g, { evs: true })), out = (j: number) => S - (j === 7 ? BB : j === 6 ? 0.5 : 0);
const show = (t: number) => console.log(`${S}bb round ${t} shove`, x.push.slice(0, 7).map((r) => rangeWidth(r).toFixed(0)).join(' '), '|', [0, 3, 5].map((o) => `call vs ${o} ${x.call[o].slice(o + 1).map((r) => rangeWidth(r).toFixed(0)).join(' ')}`).join(' | '));
x.push = x.push.map((r) => [...(r ?? [])]); x.call = x.call.map((c) => (c ?? []).map((r) => [...(r ?? [])])); show(0);
for (let t = 1; t <= T; t++) {
  const a = 1 / (t / 2 + 1.5), to = (ev: number[], fold: number, old: number[]) => old.map((f, h) => f + a * (Math.min(1, Math.max(0, 0.5 + (ev[h] - fold) / 0.1)) - f));
  const push = x.push.map((r, o) => (o < 7 ? to(manyCallers(g, x, { action: 'open', hero: o, opener: o }, 4000, t)!.ev, out(o), r) : r));
  const call = x.call.map((c, o) => c.map((r, j) => (j > o && o < 7 ? to(manyCallers(g, x, { action: 'call', hero: j, opener: o }, 4000, t)!.ev, out(j), r) : r)));
  x.push = push; x.call = call; if (t % 4 === 0) show(t);
}
