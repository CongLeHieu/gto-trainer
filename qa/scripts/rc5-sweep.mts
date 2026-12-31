// Round 5: sweep of short seats against equal stacks, after the played-on side pot. npx vite-node qa/scripts/rc5-sweep.mts <n> <deep> [k]
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { positionLabels } from '../../src/lib/pushfoldMulti';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), n = +process.argv[2], D = +process.argv[3], only = process.argv[4], L = positionLabels(n), ix = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
const share = (d: any, i: number) => (HAND_CLASSES.reduce((s, c, h) => s + d.freq[i][h] * c.combos.length, 0) / 13.26).toFixed(1);
const all = (d: any) => d ? d.actions.map((a: string, i: number) => `${a} ${share(d, i)}`).join(' ') : 'none';
const top = (d: any, a: string) => { const i = d.actions.indexOf(a); return i < 0 ? '' : HAND_CLASSES.filter((_, h) => d.freq[i][h] > 0.3).map((c) => c.label).slice(0, 40).join(' '); };
const e = (d: any, l: string) => `${l} ${d.actions.map((a: string, i: number) => `${a[0]}${(d.ev[i][ix(l)] - d.ev[0][ix(l)]).toFixed(2)}`).slice(1).join('/')}`;
const ks = only !== undefined ? [+only] : [n - 3];
for (const k of ks) for (const seat of [-1, ...Array.from({ length: n - k - 1 }, (_, i) => k + 1 + i)]) for (const x of seat < 0 ? [D] : [2, 4, 6, 8]) {
  const st = Array(n).fill(D); if (seat >= 0) st[seat] = x;
  const r: any = solvePreflopOpener(m, { n, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, k);
  console.log(`\n[${st}] ${L[k]} opens: ${all(r.open)} | ${['AA', '72o', '32o', 'K2o'].map((l) => e(r.open, l)).join(' ')} | jam: ${top(r.open, 'allin')}`);
  for (let j = k + 1; j < n; j++) { const d = r.vsRaise[j]; if (!d) { console.log(`  ${L[j]} -`); continue; } console.log(`  ${L[j]} ${st[j]}bb: ${all(d)} | ${['AA', 'KK', 'AKs', '72o'].map((l) => e(d, l)).join(' ')}${st[j] > 20 ? ` | jam: ${top(d, 'allin')}` : ''}`); }
}
