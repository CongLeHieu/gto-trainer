// Round 5: ranges and EVs of one node. npx vite-node qa/scripts/rc5-detail.mts <stacks,..> <k> <node path e.g. vsRaise.3 | calls.coldJam.4.5 | extra.key> ...
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { besideShort } from '../../src/lib/preflopStudy';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), st = process.argv[2].split(',').map(Number), k = +process.argv[3], ix = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
const r: any = besideShort(solvePreflopOpener(m, { n: st.length, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, k) as any);
console.log(`[${st}] opener ${k}, ${r.iterations} it, expl ${r.exploitability?.toFixed(4)}, beside ${JSON.stringify(r.beside)}`);
for (const path of process.argv.slice(4)) {
  const d = path.startsWith('extra.') ? r.extra[path.slice(6)] : path.split('.').reduce((o: any, x) => o?.[x], r);
  if (!d) { console.log(path, 'none', path.startsWith('extra') ? Object.keys(r.extra).join(' ') : ''); continue; }
  console.log(`\n${path} sizes ${d.sizes.map((x: number) => x.toFixed(1))}`);
  d.actions.forEach((a: string, i: number) => { const L = HAND_CLASSES.map((c, h) => [c, d.freq[i][h]] as const).filter((x) => x[1] > 0.02);
    console.log(`  ${a} ${(L.reduce((s, [c, f]) => s + f * c.combos.length, 0) / 13.26).toFixed(1)}%: ${a === 'fold' ? '' : L.map(([c, f]) => c.label + (f < 0.98 ? `(${(100 * f).toFixed(0)})` : '')).join(' ')}`); });
  console.log('  EV vs first:', ['AA', 'KK', 'QQ', 'JJ', 'AKs', 'AKo', 'AQs', 'KJs', 'ATo', 'A5s', '55', '87s', 'J7o', '72o', '32o'].map((l) => `${l} ${d.actions.map((a: string, i: number) => `${a[0]}${(d.ev[i][ix(l)] - d.ev[0][ix(l)]).toFixed(2)}`).slice(1).join('/')}`).join(' | '));
}
