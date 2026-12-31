// Round 4: BTN opens 30bb, SB 2bb or 6bb all-in, BB answers; and the BB after BTN shove + SB call. npx vite-node qa/scripts/rc4-price.mts
import { solvePreflopOpener } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), ix = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
const show = (n: string, d: any) => console.log(n, d ? d.actions.map((a: string, i: number) => `${a} ${(HAND_CLASSES.reduce((s, c, h) => s + d.freq[i][h] * c.combos.length, 0) / 13.26).toFixed(1)}`).join(', ') + ' | ' + ['87s', 'K7o', '72o'].map((l) => `${l} ${d.actions.map((_: any, i: number) => (d.ev[i][ix(l)] - d.ev[0][ix(l)]).toFixed(2)).join('/')}`).join(' ') : 'none');
for (const x of [2, 6]) { const st = [30, 30, 30, 30, x, 30], r: any = solvePreflopOpener(m, { n: 6, stackBb: 30, stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, 3);
  show(`SB ${x} all-in over the open, BB`, r.calls.coldJam[4][5]); show('  BTN after BB call', r.calls.vsColdCall[4][5]); show('  BB after BTN shove + SB call', r.extra['vsJamCall:4:5']); }
