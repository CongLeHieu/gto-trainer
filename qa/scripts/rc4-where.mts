// Round 4: how far the all-in over an open goes for other short seats and sizes. npx vite-node qa/scripts/rc4-where.mts
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const share = (nd: any, a: string) => { const i = nd?.actions.indexOf(a) ?? -1; return i < 0 ? '-' : (HAND_CLASSES.reduce((s, c, h) => s + nd.freq[i][h] * c.combos.length, 0) / 13.26).toFixed(1); };
for (const [name, seat, k, j] of [['SB short, CO opens, BTN', 4, 2, 3], ['BTN short, HJ opens, CO', 3, 1, 2], ['BB short, BTN opens, SB', 5, 3, 4], ['CO short, UTG opens, HJ', 2, 0, 1]] as const) for (const D of [40]) console.log(name, `${D}bb: small 3-bet % / all-in %`, [2, 3, 4, 5, 6, 8, D].map((x) => {
  const st = Array(6).fill(D); st[seat] = x; const r: any = solvePreflopOpener(m, { n: 6, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, k); return `${x}bb ${share(r.vsRaise[j], 'raise')}/${share(r.vsRaise[j], 'allin')}`; }).join(' | '));
