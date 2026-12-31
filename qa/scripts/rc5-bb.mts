// Round 5: the short big blind facing a 2bb BTN open, by his stack: folds, and the value of calling with the worst hands. npx vite-node qa/scripts/rc5-bb.mts [deep]
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), D = +(process.argv[2] ?? 40), ix = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
for (const x of [5, 6, 7, 8, 9, 10, 11, 12, 15, 20]) { const st = [D, D, D, D, D, x], r: any = solvePreflopOpener(m, { n: 6, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, 3), d = r.vsRaise[5];
  const s = (n: any, i: number) => (HAND_CLASSES.reduce((q, c, h) => q + n.freq[i][h] * c.combos.length, 0) / 13.26).toFixed(1);
  console.log(`BB ${x}: BTN ${r.open.actions.map((a: string, i: number) => `${a} ${s(r.open, i)}`).join(' ')} | BB ${d.actions.map((a: string, i: number) => `${a} ${s(d, i)}`).join(' ')} | ${['72o', '82o', '32o', 'T2o', 'J5o'].map((l) => `${l} ${d.actions.map((a: string, i: number) => `${a[0]}${(d.ev[i][ix(l)] - d.ev[0][ix(l)]).toFixed(2)}`).slice(1).join('/')}`).join(' ')}`); }
