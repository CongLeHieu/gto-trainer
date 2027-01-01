// Options and sizes at every node of uneven-stack preflop games: impossible folds, a call for all the chips beside an all-in, call price above the stack.
// npx vite-node qa/scripts/rc3-tree.mts
import { solvePreflopOpener, tableDepth, preflopSizes, PREFLOP_SEAT_NODES } from '../../src/lib/preflop';
import { posts, positionLabels } from '../../src/lib/chips';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const g = (stacks: number[], more = {}) => ({ n: stacks.length, stackBb: tableDepth(stacks), stacks, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true, ...more }) as never;
const share = (nd: any, a: number) => (HAND_CLASSES.reduce((s, c, h) => s + nd.freq[a][h] * c.combos.length, 0) / 13.26).toFixed(0);
for (const st of [[22, 8, 50, 35, 12, 3], [30, 30, 30, 30, 2, 30], [30, 30, 30, 30, 30, 2], [30, 30, 30, 2, 30, 30], [30, 5, 30, 30, 30, 2.5], [40, 12, 6, 25], [40, 7, 30, 3.5]]) {
  const G: any = g(st), n = st.length, L = positionLabels(n), pg = posts({ stacks: st, ante: G.ante });
  console.log('\n#', st.map((s, p) => `${L[p]} ${s}(live ${pg.live[p]})`).join(' '));
  for (let k = 0; k < n - 1; k++) {
    const r: any = solvePreflopOpener(m, G, k, { target: 0.01, maxIterations: 300 } as never);
    const sz = preflopSizes(G, k, pg);
    console.log(`${L[k]} opens (to ${sz.open}):`, r.open.actions.map((a: string, i: number) => `${a} ${share(r.open, i)}%`).join(' '));
    for (const key of PREFLOP_SEAT_NODES) r[key].forEach((d: any, j: number) => { if (d) console.log(`   ${key} vs/at ${L[j]}: ${d.actions.map((a: string, i: number) => `${a} ${share(d, i)}%`).join(' ')}`); });
  }
}
