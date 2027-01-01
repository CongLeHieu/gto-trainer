// Bubble factors and worth of results behind "ICM after the flop". npx vite-node qa/scripts/r10-critic-worth.mts
import { stageGame, stageWorth } from '../../src/lib/play/flopLookup';
import { PLAY_SPOTS, playGame } from '../../src/lib/play/spots';
import { defaultSettings, paidCount } from '../../src/lib/tournament';
const s0 = defaultSettings();
console.log('settings', s0.fieldSize, 'avg', s0.avgStackBb, 'paid', paidCount(s0), 'table', s0.tableSize, s0.eventType);
for (const s of PLAY_SPOTS) for (const stage of ['bubble', 'finalTable'] as const) {
  const r = stageGame(s0, s, stage); if ('reason' in r) { console.log(s.id, stage, r.reason); continue; }
  const field = (r.game.field ?? []).reduce((a, g) => a + g.count, 0);
  for (const [pot, stack] of [[5.9, s.stackBb - 3.2], [13, s.stackBb - 6.7]]) {
    if (stack <= 0) continue;
    const [o, i] = stageWorth(r.game, s)(pot, stack)!;
    // call-off for the whole stack at the start of the street: equity needed on chips and for prizes
    const need = (w: typeof o) => -w.ends[0] / (w.ends[1] - w.ends[0]);
    const half = (w: typeof o) => { const g = (r: number) => w.table[Math.round(((r + stack) / (pot + 2 * stack)) * 48)]; return [g(-pot / 3).toFixed(2), g(pot).toFixed(2), g(pot * 4 / 3).toFixed(2)]; };
    console.log(s.id, stage, 'field', field, 'pot', pot, 'stack', stack.toFixed(1), 'ends OOP', o.ends.map((x) => x.toFixed(2)), 'IP', i.ends.map((x) => x.toFixed(2)), 'need chips', (stack / (pot + 2 * stack)).toFixed(3), 'icm', need(o).toFixed(3), need(i).toFixed(3), 'small results (-pot/3,+pot,+4/3)', half(o));
  }
}
