// B-58 QA tester probe: lib edge cases (satellite draw at every table size, plan edge settings, rotation cycle).
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, pushFoldSkip } from '../../src/lib/drill';
import { satelliteDraw, satPlayersLeft, drawFieldStacks } from '../../src/lib/drillSatellite';
import { tablePlan, turnSettings } from '../../src/lib/drillTable';
import { sitePreset, withEventType, withFieldSize, withStage, TournamentSettings } from '../../src/lib/tournament';

const r = rng(7);
for (let n = 2; n <= 9; n++) for (const t of [['open'], ['call'], ['open', 'call']] as const) {
  let err = 0, minHero = Infinity;
  for (let i = 0; i < 2000; i++) {
    try { const d = satelliteDraw(n, 28, t as any, r); minHero = Math.min(minHero, d.stacks[d.node.hero]); if (pushFoldSkip(d.stacks, d.node)) err++; } catch (e) { err++; }
  }
  if (err) console.log('satelliteDraw n', n, t, 'errors', err);
}
console.log('satelliteDraw ok n=2..9');
// players left: field = seats + 1
const s1 = { ...withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 11), seats: 10 } as TournamentSettings;
const pl = new Set<number>(); for (let i = 0; i < 500; i++) pl.add(satPlayersLeft(s1, r));
console.log('field 11 / 10 seats: players left', [...pl]);
const f = drawFieldStacks(5000, 28, r); console.log('drawFieldStacks mean', f.reduce((a, b) => a + b) / f.length, 'min', Math.min(...f), 'max', Math.max(...f));
// plan edge cases
const u1: TournamentSettings = { ...withStage(sitePreset('gg'), 'finalTable'), stacks: [45, 12, 28, 8, 60, 19, 33, 15], bounties: [3, 1, 2, 1, 5, 1.5, 2, 1], heroSeat: 4, buttonSeat: 2 };
const c = defaultDrillConfig(u1);
console.log('hero seat 9 on 8 stacks:', tablePlan({ ...u1, heroSeat: 9 }, c).errors);
console.log('button seat 9 on 8 stacks:', tablePlan({ ...u1, buttonSeat: 9 }, c).errors);
console.log('hero == button? ', tablePlan({ ...u1, heroSeat: 2 }, c).nodes.length);
console.log('turn -1:', turnSettings(u1, true, -1).buttonSeat, 'turn 8:', turnSettings(u1, true, 8).buttonSeat, 'turn 17:', turnSettings(u1, true, 17).buttonSeat);
console.log('only open, hero BB:', tablePlan(u1, { ...c, nodes: ['open'] }).errors);
console.log('stack 0.5:', tablePlan({ ...u1, stacks: [45, 12, 28, 0.5, 60, 19, 33, 15] }, c).errors);
console.log('stack 0:', tablePlan({ ...u1, stacks: [45, 12, 28, 0, 60, 19, 33, 15] }, c).errors);
console.log('9 seats stacks on tableSize 8:', tablePlan({ ...u1, stacks: [45, 12, 28, 8, 60, 19, 33, 15, 10], bounties: undefined }, c).errors);
console.log('bounties length mismatch:', tablePlan({ ...u1, bounties: [1, 2] }, c).errors, tablePlan({ ...u1, bounties: [1, 2] }, c).game?.bounty?.units);
console.log('playersLeft < stacks:', tablePlan({ ...u1, playersLeft: 5 }, c).errors);
console.log('HU table:', JSON.stringify(tablePlan({ ...u1, stacks: [30, 9], bounties: [1, 1], heroSeat: 1, buttonSeat: 1, playersLeft: 2 }, c).nodes));
console.log('HU table hero BB deep:', JSON.stringify(tablePlan({ ...u1, stacks: [30, 9], bounties: [1, 1], heroSeat: 2, buttonSeat: 1, playersLeft: 2 }, c)), );
console.log('non-bounty event, pko cfg:', !!tablePlan({ ...withEventType(u1, 'freezeout'), stacks: u1.stacks, heroSeat: 4, buttonSeat: 2 }, c).game?.bounty);
console.log('KO no bounties default units:', tablePlan({ ...withEventType(u1, 'ko'), stacks: u1.stacks, heroSeat: 4, buttonSeat: 2, bounties: undefined }, c).game?.bounty?.units);
