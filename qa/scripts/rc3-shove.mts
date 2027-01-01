// How far one short stack behind moves the first-in all-in share of a 30bb opener (6-max, BB ante). npx vite-node qa/scripts/rc3-shove.mts
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), L = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const share = (nd: any, a: string) => { const i = nd.actions.indexOf(a); return i < 0 ? 0 : HAND_CLASSES.reduce((s, c, h) => s + nd.freq[i][h] * c.combos.length, 0) / 13.26; };
for (const D of [20, 30, 50]) for (const [short, k] of [[4, 3], [3, 2], [5, 3], [1, 0]]) {
  const row: string[] = [];
  for (const x of [2, 3, 4, 6, 8, 10, 12, 15, D]) {
    const st = Array(6).fill(D); st[short] = x;
    const r: any = solvePreflopOpener(m, { n: 6, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, k);
    const bb = r.vsRaise[5];
    row.push(`${x}bb: ${share(r.open, 'raise').toFixed(0)}/${share(r.open, 'allin').toFixed(0)}${short !== 5 ? ` (BB folds ${share(bb, 'fold').toFixed(0)})` : ''}`);
  }
  console.log(`${D}bb, ${L[k]} first in, short ${L[short]} | small raise % / all-in % | ${row.join(' | ')}`);
}
