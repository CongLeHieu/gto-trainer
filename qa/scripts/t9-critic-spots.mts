// T-9 poker-critic: typical spots a tournament player builds; dealt or refused?
import { withEventType, withFieldSize, sitePreset } from '../../src/lib/tournament';
import { newSpot } from '../../src/lib/customDrill';
import { form, run } from './t9-critic-lib.mts';
const pko = sitePreset('gg'), fz = withEventType(pko, 'freezeout'), sat = withEventType(pko, 'satellite'), sng = withFieldSize(withEventType({ ...pko, tableSize: 9 }, 'sng'), 9);
const which = process.argv[2];
const T8 = [30, 25, 22, 35, 18, 8, 14, 12];
if (which === 'a') {
  await run('default new spot PKO', pko, newSpot(pko));
  await run('default new spot freezeout', fz, newSpot(fz));
  for (const [n, b] of [['pko', pko], ['fz', fz]] as const) {
    await run(`bubble BB12 vs BTN8 ${n}`, b, form(b, 'bubble', T8, 'BB', 'BTN'));
    await run(`bubble BB12 vs BTN8 early ${n}`, b, form(b, 'early', T8, 'BB', 'BTN'));
    await run(`SB10 v BB10 ${n}`, b, form(b, 'mid', [20, 20, 20, 20, 20, 20, 10, 10], 'SB', null));
    await run(`BB10 v SB10 ${n}`, b, form(b, 'mid', [20, 20, 20, 20, 20, 20, 10, 10], 'BB', 'SB'));
    await run(`UTG10 ${n}`, b, form(b, 'mid', [10, 20, 20, 20, 20, 20, 20, 20], 'UTG', null));
    await run(`UTG10 bubble ${n}`, b, form(b, 'bubble', [10, 20, 20, 20, 20, 20, 20, 20], 'UTG', null));
  }
} else if (which === 'b') {
  for (const [n, b] of [['pko', pko], ['fz', fz]] as const) {
    await run(`FT 6 BB12 v BTN8 ${n}`, b, form(b, 'finalTable', [30, 25, 22, 8, 14, 12], 'BB', 'BTN'));
    await run(`FT 6 BTN 10 open ${n}`, b, form(b, 'finalTable', [30, 25, 22, 10, 14, 12], 'BTN', null));
    await run(`FT 3 SB open 10 ${n}`, b, form(b, 'finalTable', [20, 10, 12], 'SB', null));
    await run(`HU SB10 ${n}`, b, form(b, 'finalTable', [10, 10], 'SB', null));
    await run(`HU BB10 v SB ${n}`, b, form(b, 'finalTable', [10, 10], 'BB', 'SB'));
    await run(`BB 3bb vs BTN 15 mid ${n}`, b, form(b, 'mid', [30, 25, 22, 15, 14, 3], 'BB', 'BTN'));
    await run(`BB 2bb vs BTN 15 mid ${n}`, b, form(b, 'mid', [30, 25, 22, 15, 14, 2], 'BB', 'BTN'));
    await run(`BB 40 vs SB 3 mid ${n}`, b, form(b, 'mid', [30, 25, 22, 15, 3, 40], 'BB', 'SB'));
    await run(`SB 3 open mid ${n}`, b, form(b, 'mid', [30, 25, 22, 15, 3, 15], 'SB', null));
    await run(`BTN 4 open mid ${n}`, b, form(b, 'mid', [30, 25, 22, 4, 15, 15], 'BTN', null));
  }
} else if (which === 'c') {
  const k = sat.seats!;
  await run(`sat stone bubble: BB 25 vs BTN 20, short 3 (${k} seats)`, sat, form(sat, 'bubble', [30, 3, 25, 15, 28, 20, 18, 25], 'BB', 'BTN'));
  await run('sat stone bubble: BB 40 vs SB 35', sat, form(sat, 'bubble', [30, 3, 25, 15, 28, 20, 18, 40], 'BB', 'SB'));
  await run('sat stone bubble: BB 12 vs BTN 20 big', sat, form(sat, 'bubble', [30, 3, 25, 15, 28, 20, 18, 12], 'BB', 'BTN'));
  await run('sat stone bubble: BTN 15 open', sat, form(sat, 'bubble', [30, 3, 25, 25, 28, 15, 18, 25], 'BTN', null));
  await run('sat stone bubble: UTG 10 open', sat, form(sat, 'bubble', [10, 3, 25, 25, 28, 15, 18, 25], 'UTG', null));
  await run('sat stone bubble: BB vs UTG 10', sat, form(sat, 'bubble', [10, 3, 25, 25, 28, 15, 18, 25], 'BB', 'UTG'));
  await run('sat itm', sat, form(sat, 'itm', [10, 3, 25, 25, 28, 15, 18, 25], 'BB', 'UTG'));
  const s1 = withFieldSize(withEventType({ ...pko, tableSize: 6 }, 'satellite'), 50);
  await run(`sat 1 table 6 left 5 seats: BB 15 vs BTN 15`, s1, form(s1, 'finalTable', [15, 15, 2, 15, 15, 15], 'BB', 'BTN'));
  await run(`sat 6 left 5 seats: BB 15 vs SB 15`, s1, form(s1, 'finalTable', [15, 15, 2, 15, 15, 15], 'BB', 'SB'));
  await run('sng 9 bubble 4 left BB 10 v SB 10', sng, form(sng, 'bubble', [10, 10, 10, 10], 'BB', 'SB', { playersLeft: 4 }));
} else {
  // Early-stage PKO, where a bounty dwarfs a stack; deep stacks the form refuses.
  await run('early pko BTN 10 open', pko, form(pko, 'early', [80, 80, 80, 80, 80, 10, 80, 80], 'BTN', null));
  await run('early pko BB 80 v BTN 10', pko, form(pko, 'early', [80, 80, 80, 80, 80, 10, 80, 80], 'BB', 'BTN'));
  await run('early pko BB 10 v BTN 80', pko, form(pko, 'early', [80, 80, 80, 80, 80, 80, 80, 10], 'BB', 'BTN'));
  await run('mid pko BB 10 v BTN 40', pko, form(pko, 'mid', [40, 40, 40, 40, 40, 40, 40, 10], 'BB', 'BTN'));
  await run('mid pko BB 60 v SB 6', pko, form(pko, 'mid', [40, 40, 40, 40, 40, 40, 6, 60], 'BB', 'SB'));
  await run('bubble big stack SB 40 v BB 10 (fz)', fz, form(fz, 'bubble', [30, 30, 30, 30, 30, 30, 40, 10], 'SB', null));
  await run('bubble BB 10 v SB 40 (fz)', fz, form(fz, 'bubble', [30, 30, 30, 30, 30, 30, 40, 10], 'BB', 'SB'));
  await run('fz UTG 15', fz, form(fz, 'mid', [15, 20, 20, 20, 20, 20, 20, 20], 'UTG', null));
  await run('fz UTG1 20 v UTG 20 mid', fz, form(fz, 'mid', [20, 20, 20, 20, 20, 20, 20, 20], 'BB', 'UTG'));
  await run('fz bubble BB 20 v UTG 20', fz, form(fz, 'bubble', [20, 20, 20, 20, 20, 20, 20, 20], 'BB', 'UTG'));
}
