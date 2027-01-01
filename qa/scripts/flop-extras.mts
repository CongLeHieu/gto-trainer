// Hands a player brings to a flop although the preflop solution never does (R-11, nearHands): which ones, per pot, and the size of the solves.
import { preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
import { flopRanges, nearHands } from '../../src/lib/play/bots';
import { FLOP_SPOTS, bbSeat, playGame } from '../../src/lib/play/spots';
import { preflopSpot } from '../../src/lib/postflop/preflopSpot';
import { HAND_CLASSES } from '../../src/lib/hands';
const combos = (w: number[]) => w.reduce((s, x, h) => s + (x > 0 ? HAND_CLASSES[h].combos.length : 0), 0), m = shippedTieMatrix();
for (const s of FLOP_SPOTS) for (const pot of s.pots) {
  const g = playGame(s), r = await preflopOf(g, s.opener), own = preflopSpot(g, r, bbSeat(s), pot, true)!, near = nearHands(g, r, own, pot);
  const covers = []; for (const stackBb of s.covers ?? []) covers.push(await preflopOf({ ...g, stackBb }, s.opener));
  const all = flopRanges(m, s, r, pot, covers)!.spot;
  for (const p of [0, 1]) console.log(`${s.id} ${pot} ${own.seats[p] === s.opener ? 'opener' : 'BB'}: ${combos(own.ranges[p])} -> ${combos(all.ranges[p])} combos; ${near[p].map((h) => HAND_CLASSES[h].label).join(' ')}`);
}
