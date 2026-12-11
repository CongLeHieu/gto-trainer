// poker-critic B-58 (adapted from pc-dog-pko.mts): B-61 PKO defaults on the branch. Uniform PKO off via effectiveChoice,
// default per-seat units (bountyMean) at mid / FT / KO, the ratio line, and the mixed-table solve with default units.
import { shippedMatrix } from '../../tests/helpers';
import { defaultSettings, withStage, withEventType, defaultBountyUnits } from '../../src/lib/tournament';
import { gameFromSettings, solveMultiPushFold, effectiveChoice, bountyBb } from '../../src/lib/pushfoldMulti';
import { bountyRatio, bountyRatioText } from '../../src/lib/pkoRatio';
import { rangePercent } from '../../src/lib/hands';
const m = shippedMatrix();
const s = defaultSettings();
const ch = effectiveChoice(s, { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: true } as any);
console.log('uniform choice pko after effectiveChoice:', (ch as any).pko, 'game.bounty:', gameFromSettings(s, ch as any).game.bounty);
for (const [lbl, st] of [['mid', s], ['bubble', withStage(s, 'bubble')], ['itm', withStage(s, 'itm')], ['FT', withStage(s, 'finalTable')], ['KO mid', withEventType(s, 'ko')]] as const) {
  console.log(`${lbl}: left ${st.playersLeft}/${st.fieldSize} progressive ${st.bounty?.progressive} → default units ${defaultBountyUnits(st).toFixed(3)}, 1× = ${bountyBb(st)?.toFixed(1)}bb, avg ${st.avgStackBb}bb`);
}
const mixed = [12, 35, 22, 60, 9, 40, 18, 28];
for (const [lbl, base] of [['mid', s], ['FT', withStage(s, 'finalTable')]] as const) {
  const st = { ...base, stacks: mixed, buttonSeat: 1, bounties: undefined };
  for (const mode of ['chipEV', 'icm'] as const) {
    const sg = gameFromSettings(st, { mode, stackSource: 'settings', uniformBb: 10, pko: true });
    const u = sg.game.bounty!.units;
    const ratio = bountyRatio(st, u, mixed.reduce((a, b) => a + b, 0) / mixed.length)!;
    const r = solveMultiPushFold(m, sg.game);
    console.log(`mixed ${lbl} ${mode}: units ${u[0].toFixed(2)} | ${bountyRatioText(ratio, 'stack TB ở bàn')} | push ${r.push.map((x) => rangePercent(x).toFixed(0)).join(' ')} (stacks ${sg.game.stacks.join(',')})`);
  }
}
// all 20bb per-seat, no bounties, mid: the spec's ratio example
const st20 = { ...s, stacks: Array(8).fill(20), buttonSeat: 1, bounties: undefined };
const g20 = gameFromSettings(st20, { mode: 'chipEV', stackSource: 'settings', uniformBb: 20, pko: true }).game;
console.log('all-20bb mid:', bountyRatioText(bountyRatio(st20, g20.bounty!.units, 20)!, 'stack TB ở bàn'));
