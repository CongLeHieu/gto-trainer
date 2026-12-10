// poker-critic dogfood 2026-12-10, B-61: default GG PKO push/fold at several stacks, chipEV / ICM, bounty on / off.
import { shippedMatrix } from '../../tests/helpers';
import { defaultSettings } from '../../src/lib/tournament';
import { gameFromSettings, solveMultiPushFold, bountyBb } from '../../src/lib/pushfoldMulti';
import { rangePercent } from '../../src/lib/hands';
const m = shippedMatrix();
const s = defaultSettings();
console.log({ field: s.fieldSize, left: s.playersLeft, avg: s.avgStackBb, start: s.startingStackBb, bounty: s.bounty, bountyBb: bountyBb(s) });
const stacks = (process.argv[2] ?? '10,15,20').split(',').map(Number);
for (const bb of stacks) for (const mode of ['chipEV', 'icm'] as const) for (const pko of [false, true]) {
  const t = Date.now();
  const sg = gameFromSettings(s, { mode, stackSource: 'uniform', uniformBb: bb, pko });
  const r = solveMultiPushFold(m, sg.game);
  const calls = r.call.map((row, k) => row[r.n - 1] ? rangePercent(row[r.n - 1]).toFixed(1) : '-');
  console.log(`${bb}bb ${mode} pko=${pko}: push ${r.push.map((x) => rangePercent(x).toFixed(1)).join(' ')} | BB call vs each ${calls.join(' ')} (${Date.now() - t}ms)`);
}
// a realistic mixed table: hero-ish short stacks plus bigger stacks, 1x bounties, and bounty units ~1.4 (progressive average at half field)
for (const units of [1, 1.41]) {
  const st = { ...s, stacks: [12, 35, 22, 60, 9, 40, 18, 28], bounties: Array(8).fill(units), buttonSeat: 1 };
  for (const mode of ['chipEV', 'icm'] as const) {
    const sg = gameFromSettings(st, { mode, stackSource: 'settings', uniformBb: 10, pko: true });
    const r = solveMultiPushFold(m, sg.game);
    console.log(`mixed units=${units} ${mode}: stacks ${sg.game.stacks.join(',')} push ${r.push.map((x) => rangePercent(x).toFixed(1)).join(' ')}`);
  }
}
