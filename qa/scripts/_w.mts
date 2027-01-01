import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), w = HAND_CLASSES.map((c) => c.combos.length), pc = (r: ArrayLike<number>) => (Array.from(r).reduce((a, x, i) => a + x * w[i], 0) / 13.26).toFixed(0);
for (const stacks of [Array(8).fill(12), Array(8).fill(3), [12,3,12,12,12,12,12,12], [3,12,12,12,12,12,12,12], [12,12,12,12,12,3,12,12],[12,12,12,12,12,12,12,3],[12,12,12,12,12,12,3,12],[10,10.5,9.5,11,10,9,10,10.2]]) {
  const s = solveMultiPushFold(m, { stacks, ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, { evs: false }) as any;
  console.log(stacks.join('/'), 'push', s.push.map((r: any) => r && pc(r)).join(' '), '| call0', s.call[0].map((r: any) => r ? pc(r) : '-').join(' '), '| expl', JSON.stringify(s.exploitability ?? s.gaps ?? Object.keys(s)));
}
