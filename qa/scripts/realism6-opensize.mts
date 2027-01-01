// What the app charges for an own open size (tableHand.ts ownOpen: EV of the usual raise minus EV of the raise in a game where that size is the open size).
// npx vite-node qa/scripts/realism6-opensize.mts
import { HAND_CLASSES } from '../../src/lib/hands';
import { preflopOf } from '../../tests/playHelpers';
for (const [name, k, bb] of [['UTG', 0, 30], ['CO', 4, 30], ['BTN', 5, 30], ['CO', 4, 50]] as const) {
  const g = (openBb: number) => ({ n: 8, stackBb: bb, stacks: Array(8).fill(bb) as number[], ante: { type: 'bb' as const, amount: 1 }, openBb, sbLimp: true });
  const ev = async (x: number) => { const o = (await preflopOf(g(x), k)).open, r = o.actions.indexOf('raise'), f = o.actions.indexOf('fold'); return { o, r, v: HAND_CLASSES.map((_, h) => o.ev[r][h] - o.ev[f][h]) }; };
  const two = await ev(2);
  for (const x of [2.5, 3.5, 5]) {
    const big = await ev(x); let sum = 0, all = 0, zero = 0; const show: string[] = [];
    HAND_CLASSES.forEach((c, h) => { const w = two.o.freq[two.r][h] * c.combos.length; if (w < 0.01) return; const less = Math.max(0, two.v[h] - big.v[h]); all += w; sum += w * less; if (less < 0.05) zero += w; if (['AA', 'KTs', 'A5s', '77', 'QJo', 'ATo'].includes(c.label)) show.push(`${c.label} ${less.toFixed(2)}`); });
    console.log(`${name} ${bb}bb open ${x}bb instead of 2bb: average cost over the 2bb raising range ${(sum / all).toFixed(2)}bb, under 0.05bb for ${(100 * zero / all).toFixed(0)}% of it; ${show.join(', ')}; best size says raise freq ${(100 * HAND_CLASSES.reduce((a, c, h) => a + big.o.freq[big.r][h] * c.combos.length, 0) / 1326).toFixed(0)}% (2bb: ${(100 * HAND_CLASSES.reduce((a, c, h) => a + two.o.freq[two.r][h] * c.combos.length, 0) / 1326).toFixed(0)}%)`);
  }
}
