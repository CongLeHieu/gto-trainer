// The rule of thumb against opens of every size (tableRules.ts preRule as tableHand.ts byRule calls it): 30bb stacks, LJ opens, nobody else in.
import { HAND_CLASSES } from '../../src/lib/hands';
import { preRule } from '../../src/lib/play/tableRules';
const W = (f: (h: number) => boolean) => 100 * HAND_CLASSES.reduce((a, c, h) => a + (f(h) ? c.combos.length : 0), 0) / 1326;
for (const stack of [30, 15]) for (const to of [6.1, 7, 8, 8.9, 9.1, 10, 12, 15, 20]) {
  if (to >= stack) continue;
  for (const [who, put, closes] of [['BTN', 0, false], ['BB', 1, true]] as const) {
    const call = to - put, pot = 2.5 + to, behind = stack - put - (closes ? 1 : 0), f = preRule({ raises: 1, callers: 0, price: call / (pot + call), commits: call > 0.3 * behind, jammed: false, short: stack < 10, closes });
    console.log(`${stack}bb, open ${to}bb, ${who}: calls ${W((h) => f(h) === 'call').toFixed(1)}%, raises ${W((h) => f(h) === 'raise').toFixed(1)}%, all-in ${W((h) => f(h) === 'allin').toFixed(1)}%; AA: ${f(HAND_CLASSES.findIndex((c) => c.label === 'AA'))}`);
  }
}
