// Round 4: what a deep seat answers to an open with a short stack behind him, against equal stacks. npx vite-node qa/scripts/rc4-3bet.mts
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), idx = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
const share = (nd: any, a: string) => { const i = nd?.actions.indexOf(a) ?? -1; return i < 0 ? '-' : (HAND_CLASSES.reduce((s, c, h) => s + nd.freq[i][h] * c.combos.length, 0) / 13.26).toFixed(1); };
const all = (d: any) => d ? d.actions.map((a: string) => `${a} ${share(d, a)}`).join(', ') : 'none';
const hs = ['AA', 'KK', 'AKs', 'QQ', 'AQo', '99', 'A5s', 'KJs'];
for (const D of [30, 40, 60]) for (const x of [D, 2, 4, 6]) {
  const st = [D, D, D, D, D, x];
  const r: any = solvePreflopOpener(m, { n: 6, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, 2);
  const d = r.vsRaise[3];
  console.log(`${D}bb, BB ${x}: CO open ${all(r.open)} || BTN vs open ${all(d)} || ${hs.map((l) => `${l} ${d.actions.map((a: string, i: number) => `${a[0]}${(d.ev[i][idx(l)] - d.ev[0][idx(l)]).toFixed(2)}/${(100 * d.freq[i][idx(l)]).toFixed(0)}`).slice(1).join(' ')}`).join(' | ')}`);
}
