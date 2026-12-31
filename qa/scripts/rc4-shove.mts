// Round 4: first-in shares, soft all-ins and the answers behind a short stack. npx vite-node qa/scripts/rc4-shove.mts
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const share = (nd: any, a: string) => { const i = nd?.actions.indexOf(a) ?? -1; return i < 0 ? '-' : (HAND_CLASSES.reduce((s, c, h) => s + nd.freq[i][h] * c.combos.length, 0) / 13.26).toFixed(0); };
const ev = (nd: any, l: string) => { const h = HAND_CLASSES.findIndex((c) => c.label === l); return `${l} ${nd.actions.map((a: string, i: number) => `${a}:${(nd.ev[i][h] - nd.ev[0][h]).toFixed(2)}`).join(' ')}`; };
const run = (name: string, st: number[], k: number, extra: any = {}) => {
  const t = Date.now(), n = st.length;
  const r: any = solvePreflopOpener(m, { n, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true, ...extra } as never, k);
  console.log(`\n${name} [${st}] seat ${k} | raise ${share(r.open, 'raise')} allin ${share(r.open, 'allin')} fold ${share(r.open, 'fold')} | ${Date.now() - t} ms`);
  console.log('  open:', ['AA', 'AJs', '72o', '92o', 'J4o', '65s'].map((l) => ev(r.open, l)).join(' | '));
  for (const [nm, nd] of [['vsRaise', r.vsRaise], ['vsJam', r.vsJam]] as const) nd?.forEach((d: any, p: number) => d && console.log(`  ${nm} seat ${p}: ${d.actions.map((a: string) => `${a} ${share(d, a)}`).join(', ')}`));
  return r;
};
run('30bb BTN, SB 2', [30, 30, 30, 30, 2, 30], 3);
run('30bb BTN, SB 6', [30, 30, 30, 30, 6, 30], 3);
run('30bb CO, BTN 2', [30, 30, 30, 2, 30, 30], 2);
run('50bb BTN, SB 3', [50, 50, 50, 50, 3, 50], 3);
run('4-handed 3bb SB', [30, 30, 3, 30], 1);
run('3-handed BB 2', [30, 30, 2], 0);
run('3-handed SB 4', [40, 4, 25], 0);
const r = run('UTG 2bb all-in', [2, 30, 30, 30, 30, 30], 0);
console.log(ev(r.vsJam[1], '72o'), '|', ev(r.vsJam[1], 'QJs'), '|', ev(r.vsJam[5], '72o'), '|', ev(r.vsJam[1], 'AA'));
