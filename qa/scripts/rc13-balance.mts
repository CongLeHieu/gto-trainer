// Realism 13: EV of single hands against the cut ranges (what the drill grades) and against ranges that answer each other (the loop of short-balance.mts). npx vite-node qa/scripts/rc13-balance.mts <bb>
import { HAND_CLASSES } from '../../src/lib/hands';
import { manyCallers } from '../../src/lib/manyCallers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const S = +(process.argv[2] ?? 7), g = { stacks: Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, x = realStrategy(g, solveMultiPushFold(shippedTieMatrix(), g, { evs: true })), out = (j: number) => S - (j === 7 ? 2 : j === 6 ? 0.5 : 0);
const H = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
const show = (t: string) => { for (const [o, j, hands] of [[0, 0, ['A7o', 'A5o', 'A8o', 'KTo', '22', '44', 'K9s']], [1, 1, ['A3o', 'A5o', 'K9s']], [0, 1, ['A4s', 'A6s', 'KQo', 'A9s', '55']]] as [number, number, string[]][]) {
  const e = manyCallers(g, x, { action: o === j ? 'open' : 'call', hero: j, opener: o } as never, 100000, 99)!.ev;
  console.log(`${S}bb ${t} ${o}>${j} good ${rangeWidth(e.map((v) => +(v > out(j)))).toFixed(1)}%`, hands.map((l) => `${l} ${(e[H(l)] - out(j)).toFixed(2)}`).join(' '));
} };
show('cut     ');
x.push = x.push.map((r) => [...(r ?? [])]); x.call = x.call.map((c) => (c ?? []).map((r) => [...(r ?? [])]));
for (let t = 1; t <= 14; t++) {
  const a = 1 / (t / 2 + 1.5), to = (ev: number[], fold: number, old: number[]) => old.map((f, h) => f + a * (Math.min(1, Math.max(0, 0.5 + (ev[h] - fold) / 0.1)) - f));
  const push = x.push.map((r, o) => (o < 7 ? to(manyCallers(g, x, { action: 'open', hero: o, opener: o }, 5000, t)!.ev, out(o), r) : r));
  const call = x.call.map((c, o) => c.map((r, j) => (j > o && o < 2 ? to(manyCallers(g, x, { action: 'call', hero: j, opener: o }, 5000, t)!.ev, out(j), r) : r)));
  x.push = push; x.call = call;
}
show('balanced');
