// Review realism-9: cost of preflopShape on the page's thread; firstBets against the options of the solver; a 16bb jam read from the grid.
import { rng } from '../../src/lib/cards';
import { preflopShape, tableDepth } from '../../src/lib/preflop';
import { firstBets, liveFlop, gridGame, rangeOn } from '../../src/lib/play/tableHand';
import { postflopLabel } from '../../src/lib/play/playHand';
import { round1, ownSize } from '../../src/lib/play/sizes';
import { classesToCombos } from '../../src/lib/postflop/postflop';
import { atKey } from '../../src/lib/play/tableNodes';
import { HAND_CLASSES } from '../../src/lib/hands';
import { newEngine, preflopOf } from '../../tests/playHelpers';
const ante = { type: 'bb' as const, amount: 1 };
for (const n of [6, 9]) for (const k of [0, n - 3]) {
  const stacks = Array.from({ length: n }, (_, i) => 20 + 7 * i), g = { n, stackBb: tableDepth(stacks), stacks, ante, openBb: 2, sbLimp: true };
  const ts = Array.from({ length: 5 }, () => { const t = performance.now(); preflopShape(g, k); return Math.round(performance.now() - t); });
  console.log('shape ms', n, k, ts.join(' '));
}
const r = rng(3), one = new Float64Array(169); one[0] = one[1] = one[14] = 1;
let bad = 0; const N = 250;
for (let i = 0; i < N; i++) {
  const pot = 4 + Math.floor(r() * 300) / 10, stack = pot * (0.15 + r() * (i % 2 ? 1 : 5)), lead = i % 3 === 0, board = [0, 21, 42];
  const c = liveFlop({ board, pot, stack, ranges: [0, 1].map(() => rangeOn(classesToCombos(one), board, [51, 50], 0.04)) as never }, lead);
  const s = newEngine().create(c), sol = s.result(); let id = 0, n: any = sol.nodes[0];
  if (!lead) { if (n.actions.length !== 1) { bad++; console.log('donk', n.actions); } id = n.children ? n.children[0] : 1; n = sol.nodes[id]; }
  const want = n.actions.map((a: any) => { const x = a.kind === 'check' ? 0 : a.kind === 'allin' ? stack : round1(a.to); return postflopLabel(a.kind, x); }).join();
  const got = firstBets(c).options.map((o) => o.label).join();
  if (want !== got) { bad++; if (bad < 8) console.log({ pot, stack, lead, want, got }); }
}
console.log('firstBets mismatches', bad, '/', N);
// HJ 60 opens, CO 16 jams, BTN 60 to act, hero (UTG) has folded
const stacks = [30, 60, 16, 60, 40, 40], own = { n: 6, stackBb: 60, stacks, ante, openBb: 2, sbLimp: true };
const show = (x: any, s: string) => { const w = x.actions.map((a: string, i: number) => `${a} ${(100 * HAND_CLASSES.reduce((t, h, c) => t + x.freq[i][c] * h.combos.length, 0) / 1326).toFixed(1)}%`); console.log(s, w.join(', '), ['AQs', 'TT', '99', 'AJs', 'AKo'].map((l) => { const c = HAND_CLASSES.findIndex((h) => h.label === l); return `${l} call ${x.freq[x.actions.indexOf('call')]?.[c]?.toFixed(2)}`; }).join(' ')); };
const near = gridGame(own, 6, 1, 60); show(atKey(await preflopOf(near.game, near.opener), 'coldJam:2:3'), 'BTN from grid at 60bb:');
const t = Date.now(); show(atKey(await preflopOf(own, 1), 'coldJam:2:3'), 'BTN at the table:'); console.log('solve s', (Date.now() - t) / 1000);
