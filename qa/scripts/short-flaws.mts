// Push/fold flaws of the bots (T-11e): how wide each plays, and what the best answer to it gains over the solver's, by stack.
import { shippedTieMatrix } from '../../tests/helpers';
import { nodeDeps } from '../../tests/playHelpers';
import { BOTS, exploitPreflop, preflopPlay } from '../../src/lib/play/bots';
import { huSpot, playGame } from '../../src/lib/play/spots';
import { HAND_CLASSES, rangeWeight } from '../../src/lib/hands';
const m = shippedTieMatrix(), d = nodeDeps(() => 0), pct = (x: ArrayLike<number>) => (100 * rangeWeight(Array.from(x))).toFixed(1) + '%';
for (const bb of [4, 7, 10, 12]) {
  const g = playGame(huSpot(bb)), r = await d.preflop(g, 0), call = r.vsJam[1]!;
  console.log(`${bb}bb solver: jams ${pct(r.open.freq[r.open.actions.indexOf('allin')])}, calls ${pct(call.freq[call.actions.indexOf('call')])}`);
  for (const b of BOTS.filter((x) => x.short)) {
    const plays = (kind: 'rfi' | 'vsJam', i: number) => { const rows = HAND_CLASSES.map((_, h) => preflopPlay(r, kind, b, h, true)); return rows[0] ? pct(rows.map((x) => x![i])) : 'as the solver'; };
    const o = exploitPreflop(m, g, r, b, false), c = exploitPreflop(m, g, r, b, true);
    console.log(`  ${b.id}: jams ${plays('rfi', r.open.actions.indexOf('allin'))}, calls ${plays('vsJam', call.actions.indexOf('call'))}; best answer: SB jams ${pct(o.open.freq[o.open.actions.indexOf('allin')])}, BB calls ${pct(c.vsJam[1]!.freq[call.actions.indexOf('call')])}`);
  }
}
