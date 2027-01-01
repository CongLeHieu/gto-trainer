// Push/fold with the bounty value of realism-8: value of a 1x bounty and ranges with / without it. npx vite-node qa/scripts/uneven-pfcheck.mts <mid|bubble|finalTable|hu|early>
import { bountyBb, bountyPayoff, gameFromSettings, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { HAND_CLASSES } from '../../src/lib/hands';
import { gameUtility } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withFieldSize, withStage, defaultBountyUnits } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const stage = process.argv[2] ?? 'mid', hu = stage === 'hu', m = shippedTieMatrix();
let s: any = withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), (hu ? 'finalTable' : stage) as any);
if (hu) s = { ...s, playersLeft: 2, tableSize: 2 };
const n = hu ? 2 : s.tableSize, st = [12, 25, 8, 16, 11, 20, 14, 9, 18].slice(0, n);
s = { ...s, avgStackBb: hu || stage === 'finalTable' ? st.reduce((a, b) => a + b, 0) / n : s.avgStackBb, seats: st.map((x) => ({ stackBb: x })), stacks: st };
console.log(stage, 'left', s.playersLeft, 'avg', s.avgStackBb, 'paid', s.payouts.length, 'mean bounty', defaultBountyUnits(s).toFixed(2), 'chip 1x bb', bountyBb(s)?.toFixed(2));
const W = HAND_CLASSES.map((h) => h.combos.length), pct = (f: ArrayLike<number>) => (W.reduce((a, w, i) => a + w * f[i], 0) / 13.26).toFixed(0);
for (const mode of ['chipEV', 'icm'] as const) for (const pko of [false, true]) {
  const sg = gameFromSettings(s, { mode, stackSource: 'settings', uniformBb: 12, pko, fgs: 0 } as any);
  if (sg.errors?.length) { console.log(sg.errors); continue; }
  const r: any = solveMultiPushFold(m as any, sg.game), g = sg.game;
  const cv = mode === 'icm' ? (gameUtility(g) as any).chipValue : 1;
  console.log(mode, pko ? `PKO 1x=${(bountyPayoff(g, 1) / cv).toFixed(2)}bb` : 'no bounty', 'stacks', g.stacks.join('/'), 'push%', r.push.map(pct).join(' '), '| BB call% vs each', r.call.map((c: any) => (c?.[n - 1]?.length === 169 ? pct(c[n - 1]) : '-')).join(' '));
}
