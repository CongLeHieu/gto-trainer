// The rest of the table with one very short stack against the same table without him (default convergence). npx vite-node qa/scripts/rc3-short.mts
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const g = (stacks: number[], more = {}) => ({ n: stacks.length, stackBb: tableDepth(stacks), stacks, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true, ...more }) as never;
const share = (nd: any, a: number) => HAND_CLASSES.reduce((s, c, h) => s + nd.freq[a][h] * c.combos.length, 0) / 13.26;
const show = (d: any) => d ? d.actions.map((a: string, i: number) => `${a} ${share(d, i).toFixed(1)}%`).join(' ') : '-';
const ids = ['AA', 'AKs', 'KQs', '87s', '72o'].map((l) => HAND_CLASSES.findIndex((c) => c.label === l));
const hands = (d: any) => d ? ids.map((h) => `${HAND_CLASSES[h].label}[${d.actions.map((a: string, i: number) => `${a} ${(d.ev[i][h] - d.ev[0][h]).toFixed(2)}`).join(' ')}]`).join(' ') : '-';
for (const [st, k, js] of [[[30,30,30,30,30,30], 3, [4,5]], [[30,30,30,30,2,30], 3, [4,5]], [[30,30,30,30,5,30], 3, [4,5]], [[30,30,30,30,8,30], 3, [4,5]], [[30,30,30,30,30,30], 2, [3,4,5]], [[30,30,30,30,30,2], 2, [3,4,5]], [[30,30,30,30,30,4], 2, [3,4,5]], [[30,30,30,5,30,30], 2, [3,4,5]]] as [number[], number, number[]][]) {
  const r: any = solvePreflopOpener(m, g(st), k);
  console.log(`\n# ${st.join(' ')} opener seat ${k}: ${show(r.open)}  conv ${r.converged} expl ${r.exploitability.toFixed(4)} it ${r.iterations}`);
  for (const j of js) for (const key of ['vsRaise', 'vs3bet', 'vsResponderJam', 'vsJam']) if (r[key][j]) console.log(`  ${key}[${j}] ${show(r[key][j])}\n       ${hands(r[key][j])}`);
  for (const key of Object.keys(r.calls)) r.calls[key].forEach((l: any, c: number) => l.forEach((d: any, i: number) => { if (d && (st[i] < 9 || st[c] < 9) && ['coldJam','vsColdCall','cold3bet','vsCold4bet','threeBetVsBoth','vsSqueezeJam','vsCall'].includes(key)) console.log(`  calls.${key}[${c}][${i}] ${show(d)}`); }));
}
