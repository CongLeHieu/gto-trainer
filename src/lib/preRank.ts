// Order of the starting hands before the flop: rule-of-thumb villains (play/tableRules.ts) and short push/fold ranges (shortRanges.ts).
import { HAND_CLASSES } from './hands';

/** Share of the 1326 hands that are stronger before the flop, by class: Chen's points, a little more for suits and pairs in big pots. */
export const PRE_RANK: readonly number[] = (() => {
  const high = (r: number) => [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 10][r];
  const points = HAND_CLASSES.map((c) => {
    if (c.type === 'pair') return Math.max(5, 2 * high(c.hi)) + (c.hi < 9 ? 1 : 0);
    const gap = c.hi - c.lo - 1;
    return high(c.hi) + (c.type === 'suited' ? 2.5 : 0) - [0, 1, 2, 4][Math.min(3, gap)] - (gap > 3 ? 1 : 0) + (gap < 2 && c.hi < 10 && c.hi > 2 ? 1 : 0) + (c.label.startsWith('AK') ? 1.5 : 0) + c.lo / 100;
  });
  const order = HAND_CLASSES.map((_, h) => h).sort((a, b) => points[b] - points[a]), out = new Array<number>(169).fill(0);
  let before = 0;
  for (const h of order) { out[h] = before / 1326; before += HAND_CLASSES[h].combos.length; }
  return out;
})();
